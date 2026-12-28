// 单机任务账本。先占用设备请求编号，再允许任何投递。重启只读回，不重放。
import {ngrokMeter} from './ngrok-usage.mjs'
import {DatabaseSync} from 'node:sqlite'
import {mkdirSync,chmodSync} from 'node:fs'
import {join} from 'node:path'
import {createHash} from 'node:crypto'

export const trackingLimit=24*3600000
const unknown={ok:false,reason:'未能确认投递结果，请刷新原会话核对，勿重复发送'}
const busy={ok:false,pending:true,reason:'正在确认发送结果，请稍候'}
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex')
// 旧记录没有结构化原因。不能从超时、连接变化或任意错误文案推断执行失败。
function issuePhase(result){
 if(result?.phase==='failed'||result?.phase==='interrupted')return result.phase
 if(!result?.phase&&result?.note==='Codex 执行失败，请在 Mac 查看')return 'failed'
 if(!result?.phase&&result?.note==='本轮已停止，未继续执行')return 'interrupted'
 return 'unverified'
}
export function taskStore(dir){
 mkdirSync(dir,{recursive:true,mode:0o700})
 chmodSync(dir,0o700)
 const file=join(dir,'tasks.sqlite')
 const db=new DatabaseSync(file)
 chmodSync(file,0o600)
 db.exec(`PRAGMA busy_timeout=3000;
 PRAGMA secure_delete=ON;
 CREATE TABLE IF NOT EXISTS tasks(
  device TEXT NOT NULL, request TEXT NOT NULL, fingerprint TEXT NOT NULL,
  started INTEGER NOT NULL, updated INTEGER NOT NULL, state TEXT NOT NULL,
  target TEXT, tag TEXT UNIQUE, context TEXT, receipt TEXT, result TEXT,
  PRIMARY KEY(device,request));
 CREATE UNIQUE INDEX IF NOT EXISTS active_target ON tasks(target) WHERE state IN ('working','waiting');
 CREATE INDEX IF NOT EXISTS recent_tasks ON tasks(target,started);
 CREATE TABLE IF NOT EXISTS mobile_threads(thread TEXT PRIMARY KEY, binding TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS desktop_tasks(
  target TEXT PRIMARY KEY, tag TEXT NOT NULL, started INTEGER NOT NULL, ended INTEGER,
  state TEXT NOT NULL, phase TEXT NOT NULL);
 `)
 // 只保留手机创建来源和原项目绑定的摘要，不能据此授予设备权限或恢复旧审批。
 const origin=db.prepare('SELECT binding FROM mobile_threads WHERE thread=?')
 const remember=db.prepare('INSERT OR IGNORE INTO mobile_threads VALUES(?,?)')
 function rememberThread(c){
  if(c.agent==='codex'&&c.kind==='direct'&&c.created===true&&c.turnId&&c.id&&c.cwd&&c.projectId)
   remember.run(digest(c.id),digest([c.cwd,c.projectId]))
 }
 // 首次升级时在清理旧任务前补登记已确认的手机新会话。
 for(const row of db.prepare("SELECT context FROM tasks WHERE json_extract(context,'$.created')=1").all())
  rememberThread(JSON.parse(row.context))
 const get=db.prepare('SELECT * FROM tasks WHERE device=? AND request=?')
 const byTag=db.prepare('SELECT * FROM tasks WHERE tag=? AND target=? AND device=?')
 // 只列当前设备每个会话的最后一项，不把正文、工作路径或审批凭据传给列表。
 const phases=new Map()
 const latest=db.prepare(`SELECT target,tag,state,started,updated,CASE WHEN state='error' THEN result END AS issue FROM tasks
  WHERE device=? AND target=? AND context IS NOT NULL AND updated>=?
  ORDER BY started DESC,rowid DESC LIMIT 1`)
 const findActive=db.prepare("SELECT * FROM tasks WHERE state IN ('working','waiting')")
 const settled=db.prepare("UPDATE tasks SET state=?,result=?,updated=? WHERE tag=? AND state IN ('working','waiting')")
 const insert=db.prepare("INSERT INTO tasks(device,request,fingerprint,started,updated,state) VALUES(?,?,?,?,?,'preparing')")
 const track=db.prepare("UPDATE tasks SET target=?,tag=?,context=?,state='working',updated=? WHERE device=? AND request=? AND state IN ('preparing','working')")
 const ack=db.prepare("UPDATE tasks SET receipt=?,updated=?,state=CASE WHEN state='preparing' THEN 'error' ELSE state END WHERE device=? AND request=?")
 const update=db.prepare("UPDATE tasks SET state=?,updated=? WHERE tag=? AND state IN ('working','waiting') AND state<>?")
 const prune=db.prepare("UPDATE tasks SET result=NULL,context=NULL WHERE updated<? AND state IN ('done','error') AND context IS NOT NULL")
 const readDesktop=db.prepare('SELECT * FROM desktop_tasks WHERE target=?')
 const saveDesktop=db.prepare(`INSERT INTO desktop_tasks VALUES(?,?,?,?,?,?)
  ON CONFLICT(target) DO UPDATE SET tag=excluded.tag,started=excluded.started,ended=excluded.ended,
  state=excluded.state,phase=excluded.phase WHERE desktop_tasks.tag<>excluded.tag OR
  desktop_tasks.phase<>excluded.phase OR desktop_tasks.ended IS NOT excluded.ended`)
 const forget=db.prepare('DELETE FROM desktop_tasks WHERE target=?')
 const phoneTurn=db.prepare("SELECT 1 FROM tasks WHERE target=? AND (tag=? OR json_extract(context,'$.turnId')=?) LIMIT 1")
 const cleanup=()=>{
  const cutoff=Date.now()-trackingLimit
  prune.run(cutoff)
  db.prepare('DELETE FROM desktop_tasks WHERE COALESCE(ended,started)<?').run(cutoff)
 }
 cleanup()
 const timer=setInterval(cleanup,3600000).unref()
 db.prepare("UPDATE tasks SET state='error',receipt=? WHERE state='preparing'").run(JSON.stringify(unknown))
 function receipt(row){
  if(!row)return null
  if(row.receipt){
   const original=JSON.parse(row.receipt)
   if(original.ok||row.state!=='done')return original
  }
  if(row.state==='error')return unknown
  if(row.state!=='done')return Date.now()-row.started<60000?busy:unknown
  const c=JSON.parse(row.context||'null')
  if(!c)return unknown
  return {ok:true,tag:row.tag,key:row.target,...(c.created?{sid:c.id.slice(-8)}:{})}
 }
 return {
  ngrok(origin){return ngrokMeter(db,origin)},
  mobileThread(t){
   const row=origin.get(digest(t.id))
   if(!row)return false
   // Codex 之后可能不再返回项目编号，此时核对原编号是否仍是该目录的项目
   if(!(t.projectId?[t.projectId]:t.projects||[]).some(p=>row.binding===digest([t.cwd,p])))throw Error('手机会话项目已变化')
   return true
  },
  begin(device,q){
   const id=q.requestId
   if(typeof id!=='string'||!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id))
    return {reply:{ok:false,reason:'请重新打开网页后发送'}}
   const fp=digest([q.path,q.key,q.project,q.target,q.text,q.files,...(q.model===undefined?[]:[q.model,q.effort])])
   const old=get.get(device,id)
   if(old)return {reply:old.fingerprint===fp?receipt(old):{ok:false,reason:'请求编号已用于不同内容，请核对原会话'}}
   const now=Date.now()
   insert.run(device,id,fp,now,now)
   return {
    watch(key,tag,context){
     if(!track.run(key,tag,JSON.stringify(context),Date.now(),device,id).changes)throw Error('任务状态已改变')
     rememberThread(context)
    },
    acknowledge(reply){
     ack.run(JSON.stringify(reply||unknown),Date.now(),device,id)
    }
   }
  },
  lookup(device,id){return typeof id==='string'?receipt(get.get(device,id)):null},
  active(){return findActive.all().map(r=>({...JSON.parse(r.context),deviceId:r.device,key:r.target,tag:r.tag,time:r.started}))},
  record(tag,p){
   if(p.state==='working'||p.state==='waiting'){
    update.run(p.state,Date.now(),tag,p.state)
    phases.set(tag,p.phase||p.state)
   }
   else if(p.state==='done'||p.state==='error'){
    phases.delete(tag)
    // 不保存输入、附件、工具详情、审批内容或验证凭据。终态正文仅短期用于补回丢失的回包。
    settled.run(p.state,JSON.stringify({state:p.state,phase:p.state==='error'?issuePhase(p):undefined,answer:p.answer||'',note:p.note||'',tools:[]}),Date.now(),tag)
   }
   return p
  },
  phoneTurn(key,turn,client){return !!phoneTurn.get(key,client||null,turn)},
  desktop(key,info){
   if(!info){forget.run(key);return}
   saveDesktop.run(key,info.tag,info.started,info.end??null,info.state,info.phase)
  },
  overview(device,key){
   if(typeof key!=='string')return
   const mobile=this.summary(device,key),desk=readDesktop.get(key),now=Date.now()
   if(!desk||(desk.ended??desk.started)<now-trackingLimit)return mobile
   // 其他入口的进度只能作为独立状态，不替换手机请求的身份或回执。
   if(mobile&&['working','waiting'].includes(mobile.state)){
    if(['queued','stalled','unmatched','sync'].includes(mobile.phase)&&
       (desk.started>=mobile.started||!desk.ended)&&desk.tag!==mobile.tag){
     mobile.other={tag:desk.tag,state:desk.state,phase:desk.phase}
    }
    return mobile
   }
   if(mobile&&mobile.started>=desk.started)return mobile
   return {source:'desktop',tag:desk.tag,phase:desk.phase,state:desk.state,started:desk.started,
    elapsed:Math.max(0,(desk.ended??now)-desk.started)}
  },
  summary(device,key){
   if(typeof key!=='string')return
   const now=Date.now(),r=latest.get(device,key,now-trackingLimit)
   if(!r)return
   const finished=r.state==='done'||r.state==='error'
   const phase=r.state==='error'?issuePhase(JSON.parse(r.issue)):r.state==='done'?'done':
    phases.get(r.tag)||(r.state==='waiting'?'waiting':'sent')
   return {tag:r.tag,state:r.state,phase,
    started:r.started,elapsed:Math.max(0,(finished?r.updated:now)-r.started)}
  },
  failed(device,key,tag){
   if(typeof key!=='string'||typeof tag!=='string')return
   const r=latest.get(device,key,Date.now()-trackingLimit)
   if(r?.state!=='error'||r.tag!==tag||issuePhase(JSON.parse(r.issue))!=='unverified')return
   const row=byTag.get(tag,key,device)
   return {...JSON.parse(row.context),deviceId:device,key,tag,time:r.started}
  },
  recover(device,key,tag,answer){
   if(!this.failed(device,key,tag)||typeof answer!=='string'||!answer.trim())return false
   const result=JSON.stringify({state:'done',answer,note:'',tools:[]})
   return db.prepare("UPDATE tasks SET state='done',result=?,updated=? WHERE device=? AND target=? AND tag=? AND state='error'")
    .run(result,Date.now(),device,key,tag).changes===1
  },
  lastError(device,key){
   const row=db.prepare('SELECT state,result FROM tasks WHERE device=? AND target=? AND updated>? ORDER BY started DESC LIMIT 1').get(device,key,Date.now()-trackingLimit)
   if(row?.state==='error'&&row.result)return JSON.parse(row.result).note
  },
  result(device,key,tag,projectId){
   if(typeof tag!=='string'||typeof key!=='string')return null
   const row=byTag.get(tag,key,device)
   if(!row?.result||Date.now()-row.updated>trackingLimit)return null
   const from=JSON.parse(row.context).projectId
   if(from&&projectId&&from!==projectId)return null
   return JSON.parse(row.result)
  },
  close(){clearInterval(timer);db.close()}
 }
}
