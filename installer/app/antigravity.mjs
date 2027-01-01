// 本机 Antigravity。列表和历史直接读本机记录；发送和实时进度经应用托管的扩展（antigravity-sidecar）。
// 应用未打开或扩展未启用时仅可查看历史。目录、项目、会话编号任一对不上都停止，不改投。
import {DatabaseSync} from 'node:sqlite'
import {request} from 'node:http'
import {createHash,randomBytes,randomUUID} from 'node:crypto'
import {readFileSync,readdirSync,statSync,lstatSync,openSync,readSync,closeSync,fstatSync,constants} from 'node:fs'
import {homedir} from 'node:os'
import {join,basename} from 'node:path'
import {fileURLToPath} from 'node:url'
import {trackingLimit} from './tasks.mjs'
import {quick} from './codex.mjs'
import {DOWN_CHUNK} from './outbox.mjs'

const hash=s=>createHash('sha256').update(s).digest('hex').slice(0,24)
const uuid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/
const mark=/^\[(AR-[0-9a-f]{8})\] 来自手机\n/
const offline='Antigravity 未打开或扩展未启用，请在 Mac 上打开后刷新'
const toolNames={run_command:'运行命令',read_file:'读取文件',view_file:'读取文件',list_dir:'查看目录',grep_search:'搜索内容',
 find_by_name:'查找文件',search_web:'搜索网页',read_url_content:'读取网页',write_to_file:'写入文件',replace_file_content:'修改文件',
 multi_replace_file_content:'修改文件',edit_file:'修改文件',write_file:'写入文件',generate_image:'生成图片',browser_subagent:'使用浏览器'}
const blocked=(reason,mode)=>({ok:false,reason,...(mode?{mode}:{})})
export const isAntigravity=key=>typeof key==='string'&&/^ag[a-f0-9]{24}$/.test(key)
// 新建会话时选的项目，与 Codex 的项目编号区分开
export const isAntigravityProject=token=>typeof token==='string'&&/^agp[a-f0-9]{24}$/.test(token)
const folderPath=uri=>fileURLToPath(uri).replace(/(.)\/$/,'$1')
const keyOf=t=>'ag'+hash(JSON.stringify([t.cwd,t.projectId,t.id]))

function socketCall(path,body){
 return new Promise((resolve,reject)=>{
  const req=request({socketPath:join(homedir(),'.agent-remote','antigravity.sock'),path,method:'POST',timeout:path==='/send'?22000:path==='/create'?10000:5000},res=>{
   let data=''
   res.setEncoding('utf8')
   res.on('data',s=>data+=s).on('error',reject).on('end',()=>{
    try{const r=JSON.parse(data);res.statusCode===200?resolve(r):reject(Error(r.error||'扩展返回 '+res.statusCode))}catch(e){reject(e)}
   })
  })
  req.on('timeout',()=>req.destroy(Error('扩展没有响应'))).on('error',reject)
  req.end(JSON.stringify(body||{}))
 })
}

// 最近一段属于同一条用户消息的步骤，整理成手机可显示的进度。
export function viewTurn(steps){
 const model=steps.filter(s=>s.user===undefined&&s.type!=='SYSTEM_MESSAGE')
 const last=model.at(-1),waiting=model.find(s=>s.status==='WAITING')
 const final=last?.type==='PLANNER_RESPONSE'&&last.status==='DONE'&&!last.calls
 const texts=model.filter(s=>s.type==='PLANNER_RESPONSE'&&s.text?.trim())
 return {
  steps:texts.filter(s=>s.calls).map(s=>s.text.slice(0,2000)).slice(-12),
  tools:model.filter(s=>s.tool).map(s=>({name:toolNames[s.tool]||'调用工具'})).slice(-64),
  draft:!final&&last?.type==='PLANNER_RESPONSE'&&!last.calls?last.text.slice(0,32000):'',
  answer:final?last.text:'',final,waiting,end:final?Date.parse(last.end):undefined,
  issue:model.some(s=>s.type==='ERROR_MESSAGE')?'failed':model.some(s=>/^(CANCEL|INTERRUPT)/.test(s.status))?'interrupted':'unverified'
 }
}
function askNote(w){
 if(w.ask?.key)return w.ask.permission?'有一项操作等待你授权':'有问题等待你回答'
 return w.ask?.permission?'等待你在 Mac 上授权'+(w.ask.target?'：'+w.ask.target:''):'等待你在 Mac 上回复'
}

// 应用把强度写在模型编号后缀里，这里拆成“模型＋强度”供手机选择。
function modelMenu({models=[],groups=[],base}){
 const list=[],refs=new Map()
 for(const m of models){
  const g=groups.find(g=>g.levels.some(l=>m.id===g.id+'-'+l)),effort=g?m.id.slice(g.id.length+1):undefined
  let row=list.find(r=>r.id===(g?g.id:m.id))
  if(!row)list.push(row={id:g?g.id:m.id,name:(g?g.name:m.name)||m.id,levels:[]})
  if(g)row.levels.push(effort)
  refs.set(m.ref,{model:row.id,effort})
 }
 // 应用返回的顺序不固定，按它给出的强度档位从低到高排
 for(const g of groups)list.find(r=>r.id===g.id)?.levels.sort((a,b)=>g.levels.indexOf(a)-g.levels.indexOf(b))
 return {list,refs,base:refs.get(base)||null}
}

export function createAntigravity({root=join(homedir(),'.gemini','antigravity'),call=socketCall}={}){
 const jobs=new Map(),sending=new Set(),seen=new Map(),challenges=new Map()
 const brainDir=id=>join(root,'brain',id)
 const transcript=id=>join(brainDir(id),'.system_generated','logs','transcript_full.jsonl')
 const artifactKind=(name,size)=>{
  if(size<=512*1024&&/\.(?:md|markdown)$/i.test(name))return 'markdown'
  if(size<=512*1024&&/\.(?:txt|json|csv|tsv|yml|yaml|xml|log|html|htm|css|js|mjs|ts|py|sh|sql)$/i.test(name))return 'text'
  if(size<=5*1024*1024&&/\.(?:png|jpe?g|webp|gif|svg)$/i.test(name))return 'image'
  return ''
 }
 // 会话产出文件：只列当前会话 brain 目录顶层的非隐藏普通文件，排除内部元数据和快照，不含符号链接。
 function artifacts(t){
  const dir=brainDir(t.id)
  let entries
  try{entries=readdirSync(dir,{withFileTypes:true})}catch{return []}
  const files=[]
  for(const e of entries){
   if(!e.isFile()||e.name.startsWith('.')||/\.metadata\.json$/i.test(e.name)||/\.resolved(?:\.\d+)?$/i.test(e.name))continue
   try{
    const s=lstatSync(join(dir,e.name))
    if(s.isFile()&&s.size>0)files.push({id:hash(JSON.stringify([t.id,e.name,s.size,s.mtimeMs])),name:e.name,size:s.size,time:s.mtimeMs,kind:artifactKind(e.name,s.size)})
   }catch{}
  }
  return files.sort((a,b)=>b.time-a.time||a.name.localeCompare(b.name,'zh')).slice(0,50)
 }
 function artifactChunk(t,id,offset){
  const f=typeof id==='string'&&artifacts(t).find(x=>x.id===id)
  if(!f||!Number.isSafeInteger(offset)||offset<0||offset>=f.size)return null
  let fd
  try{
   fd=openSync(join(brainDir(t.id),f.name),constants.O_RDONLY|constants.O_NOFOLLOW)
   const s=fstatSync(fd)
   if(!s.isFile()||s.size!==f.size)return null
   const buf=Buffer.alloc(Math.min(DOWN_CHUNK,f.size-offset))
   const n=readSync(fd,buf,0,buf.length,offset)
   return n===buf.length?buf:null
  }catch{return null}
  finally{if(fd!==undefined)closeSync(fd)}
 }
 const archived=id=>{
  // 标题可能含任意文字，先去掉引号内的内容再找归档标记。
  try{return /\barchived:\s*true\b/.test(readFileSync(join(root,'annotations',id+'.pbtxt'),'utf8').replace(/"(?:\\.|[^"\\])*"/g,''))}
  catch(e){if(e.code==='ENOENT')return false;throw e}
 }
 // 只列有唯一且仍存在的项目目录、有完整记录、未归档的顶层会话。
 function rows(only){
  const db=new DatabaseSync(join(root,'conversation_summaries.db'),{readOnly:true})
  let all
  try{
   db.exec('PRAGMA busy_timeout=1500')
   const sql='SELECT conversation_id id,title,preview,last_modified_time time,workspace_uris uris,status,project_id projectId,not_fully_idle busy FROM conversation_summaries WHERE parent_conversation_id=\'\' AND killed=0'
   all=only?db.prepare(sql+' AND conversation_id=?').all(only):db.prepare(sql).all()
  }finally{db.close()}
  const items=new Map()
  for(const r of all){
   try{
    if(!uuid.test(r.id))continue
    const uris=JSON.parse(r.uris||'[]')
    if(uris.length!==1||!uris[0].startsWith('file:///'))continue
    const cwd=folderPath(uris[0])
    if(!statSync(cwd).isDirectory()||!statSync(transcript(r.id)).isFile()||archived(r.id))continue
    const running=r.status!=='CASCADE_RUN_STATUS_IDLE'||!!r.busy
    const key=keyOf({cwd,projectId:r.projectId,id:r.id})
    items.set(key,{key,project:hash(cwd),name:basename(cwd)||cwd,cwd,id:r.id,projectId:r.projectId,running,
     title:(r.title||r.preview||'未命名会话').replace(/\s+/g,' ').slice(0,100),
     time:Date.parse(r.time.replace(' ','T'))||0})
   }catch{ /* 单条记录异常时跳过，不影响其他会话 */ }
  }
  return items
 }
 let known=new Map()
 function check(key){
  const old=known.get(key)
  if(!old){
   known=rows()
   return known.get(key)||null
  }
  return rows(old.id).get(key)||null
 }
 const steps=async t=>(await call('/steps',{id:t.id})).steps
 const version=async()=>{try{const r=await call('/health');return r.ok===true?r.version||1:0}catch{return 0}}
 // 可新建会话的项目：未归档、只有一个仍存在的文件夹。扩展自己登记的空项目不算。
 function destinations(){
  const dir=join(root,'..','config','projects'),out=[]
  let names=[]
  try{names=readdirSync(dir)}catch{}
  for(const f of names)try{
   const p=JSON.parse(readFileSync(join(dir,f),'utf8')),list=p.projectResources?.resources||[],uri=list[0]?.folderUri||list[0]?.gitFolder?.folderUri
   if(f!==p.id+'.json'||!uuid.test(p.id)||p.archived||p.sidecar||list.length!==1||!uri?.startsWith('file:///'))continue
   const cwd=folderPath(uri)
   if(statSync(cwd).isDirectory())out.push({id:p.id,cwd,project:hash(cwd),token:'agp'+hash(p.id+cwd),name:String(p.name||basename(cwd)).slice(0,80)})
  }catch{ /* 单个项目读不出时跳过 */ }
  return out
 }
 const destination=q=>{const m=destinations().filter(d=>d.project===q.project&&d.token===q.target);return m.length===1?m[0]:null}
 const pending=key=>{const j=jobs.get(key);return j&&!j.final?j:null}
 // 从最后一条用户消息起的步骤
 const lastTurn=all=>{const at=all.findLastIndex(s=>s.user!==undefined);return at<0?null:{input:all[at],rest:all.slice(at+1)}}

 async function list(){
  known=rows()
  const up=await version()
  const out=await Promise.all([...known.values()].map(async t=>{
   let status=up?'idle':'old'
   if(t.running&&up){
    status='run'
    try{const w=viewTurn(lastTurn(await steps(t))?.rest||[]).waiting;if(w)status=w.ask?.permission===false?'ask':'auth'}catch{status='unknown'}
   }
   const {key,project,name,title,time,id}=t
   return {key,project,name,title,time,exists:true,sid:id.slice(0,8),agent:'Antigravity',status}
  }))
  const targets=up<2?[]:destinations().map(({id,cwd,project,token,name})=>({project,token,name,suffix:id.slice(0,4),folder:basename(cwd),agent:'Antigravity'}))
  return {rows:out,online:up>0,targets}
 }

 function history(t,before){
  const fd=openSync(transcript(t.id),constants.O_RDONLY|constants.O_NOFOLLOW)
  let text
  try{
   const info=fstatSync(fd)
   if(!info.isFile()||info.size>64*1024*1024)throw Error('记录过大')
   const buf=Buffer.alloc(info.size)
   text=buf.toString('utf8',0,readSync(fd,buf,0,info.size,0))
  }finally{closeSync(fd)}
  const all=[]
  for(const line of text.split('\n')){
   if(!line.trim())continue
   let r
   try{r=JSON.parse(line)}catch{continue}
   if(typeof r.content!=='string')continue
   if(r.source==='USER_EXPLICIT'&&r.type==='USER_INPUT'){
    const m=r.content.match(/^<USER_REQUEST>\n([\s\S]*?)\n<\/USER_REQUEST>(?=\s*(?:<[A-Z_]+>|$))/)
    const said=(m?m[1]:r.content).trim()
    if(said)all.push({role:'user',phone:mark.test(said),text:said.replace(mark,'')})
   }else if(r.source==='MODEL'&&r.type==='PLANNER_RESPONSE'&&r.content.trim())all.push({role:'assistant',text:r.content.trim()})
  }
  const end=before===null?all.length:Number(before)
  if(!Number.isSafeInteger(end)||end<0||end>all.length)throw Error('分页无效')
  const start=Math.max(0,end-20)
  return {key:t.key,page:all.slice(start,end),next:start||null}
 }

 // 能否发送：应用在线、会话空闲、没有停在待确认的步骤
 async function classify(t){
  let all
  try{all=await steps(t)}catch{return {mode:'view',reason:offline}}
  const w=viewTurn(lastTurn(all)?.rest||[]).waiting
  if(w)return {mode:'busy',reason:askNote(w)}
  if(t.running)return {mode:'busy',reason:'正在执行'}
  return {mode:'direct'}
 }

 const sameTarget=(t,c)=>t?.key===c.key&&t.id===c.id&&t.cwd===c.cwd&&t.projectId===c.projectId
 async function inspect(job){
  const now=Date.now(),error=(note,phase)=>({state:'error',tools:[],note,...(phase?{phase}:{})})
  const wait=note=>now-job.time>trackingLimit?error('跟踪已超时，请查看原会话'):{state:'waiting',phase:'sync',tools:[],note}
  let t,all
  try{t=check(job.key)}catch{return wait('暂时无法读取会话记录，正在重新核对')}
  job.waiting=null
  if(!sameTarget(t,job))return now-job.time>=60000?error('会话已不可用'):job.created?{state:'working',phase:'sent',tools:[],note:'会话已创建，等待开始处理'}:wait('等待核对原会话')
  try{all=await steps(t)}catch{return wait('Antigravity 未打开或连接中断，恢复后会继续核对，请勿重发')}
  const at=all.findIndex(s=>s.user?.startsWith('['+job.tag+']'))
  if(at<0)return now-job.time<60000?{state:'working',phase:'sent',tools:[],note:'已送达，等待会话开始处理'}:
   error('没有找到这条消息的执行记录，请在 Mac 核对，勿重复发送')
  if(!job.turnId&&all[at].turn){job.turnId=all[at].turn;job.save?.()}
  const next=all.findIndex((s,i)=>i>at&&s.user!==undefined)
  const v=viewTurn(all.slice(at+1,next<0?undefined:next)),base={tools:v.tools,steps:v.steps}
  if(v.final&&v.answer.trim()){
   // 两次读取一致才算完成。应用的执行状态会晚一两秒，等它空闲再放行下一条
   if(job.last===v.answer&&(!t.running||now-(v.end||now)>10000))return {state:'done',...base,answer:v.answer}
   job.last=v.answer
   return {state:'working',...base,draft:v.answer.slice(0,32000),note:'正在整理回答'}
  }
  if(next>=0)return {...error('回答完成前出现其他消息，无法确认归属，请在 Mac 查看'),...base}
  if(v.waiting){job.waiting=v.waiting;return {state:'waiting',phase:v.waiting.ask?.permission===false?'ask':'auth',...base,note:askNote(v.waiting)}}
  if(!t.running){
   job.idle??=now
   if(now-job.idle>10000)return {...error(v.issue==='failed'?'Antigravity 报告本轮执行失败，请查看原会话':
    v.issue==='interrupted'?'本轮已在 Mac 上停止':'本轮没有最终文字，请在 Mac 查看',v.issue),...base}
  }else job.idle=undefined
  return {state:'working',phase:'working',...base,draft:v.draft,note:''}
 }
 // 手机轮询和后台共用同一次检查，避免把并发读取当作两次确认。
 function advance(job,store){
  if(job.final)return Promise.resolve(job.final)
  return job.checking??=(async()=>{
   const r=await inspect(job)
   store?.record(job.tag,r)
   if(r.state==='done'||r.state==='error'){job.final=r;if(jobs.get(job.key)===job)jobs.delete(job.key)}
   return r
  })().finally(()=>{job.checking=null})
 }

 // 读不到（应用未打开、扩展是旧版）时手机不显示选择。
 async function models(t){
  try{
   const [menu,all]=await Promise.all([call('/models').then(modelMenu),steps(t)])
   if(!menu.list.length)return {ok:false}
   return {ok:true,models:menu.list,current:menu.refs.get(all.findLast(s=>s.model)?.model)||null}
  }catch{return {ok:false}}
 }
 async function newModels(){
  try{const m=modelMenu(await call('/models'));return m.list.length?{ok:true,models:m.list,current:m.base}:{ok:false}}catch{return {ok:false}}
 }
 // 应用对无效的模型名不报错、直接换成默认模型，所以投递前必须按列表核对。
 async function chosen(q,created){
  if(q.model===undefined&&!created)return
  const menu=modelMenu(await call('/models'))
  // 新会话没有可沿用的模型，不指定就无法开始，用应用的默认值
  if(q.model===undefined){
   if(!menu.base)throw Error('读不到默认模型')
   q=menu.base
  }
  const m=menu.list.find(m=>m.id===q.model)
  if(!m||(m.levels.length?!m.levels.includes(q.effort):q.effort!==undefined))throw Error('所选模型已不可用')
  return m.levels.length?m.id+'-'+q.effort:m.id
 }

 async function send(t,q,allowed,auth){
  if(typeof q.text!=='string'||!q.text.trim()||q.text.length>1000)return blocked('无法发送这条消息')
  if(q.extra!==undefined&&!q.extra.includes(t.cwd))return blocked('附件不属于此项目')
  if(sending.has(t.key)||pending(t.key))return blocked('上一条消息还在处理','busy')
  sending.add(t.key)
  let job
  try{
   const ready=await classify(t)
   if(ready.mode!=='direct')return blocked(ready.reason,ready.mode)
   let model
   try{model=await chosen(q)}catch{return blocked('所选模型暂不可用，消息没有发送，请重新选择','view')}
   // 投递前再核对一次目标和权限
   const now=check(t.key)
   if(!sameTarget(now,t)||now.running||!allowed())return blocked('会话状态或设备权限已变化，请刷新后重试','view')
   job={key:t.key,id:t.id,cwd:t.cwd,projectId:t.projectId,tag:'AR-'+randomUUID().slice(0,8),deviceId:auth.id,time:Date.now()}
   job.save=()=>{try{watch(job,auth)}catch{}}
   watch(job,auth)
   jobs.set(t.key,job)
   await call('/send',{id:t.id,text:'['+job.tag+'] 来自手机\n'+q.text.trim()+(q.extra||''),...(model?{model}:{})})
   return {ok:true,tag:job.tag}
  }catch(e){
   if(job&&['ECONNREFUSED','ENOENT'].includes(e.code)){
    jobs.delete(t.key)
    auth.store?.record(job.tag,{state:'error',phase:'failed',note:offline})
    return blocked(offline,'view')
   }
   // 送达结果不明时保留跟踪，由后续核对给出结论，不重发
   return job&&jobs.has(t.key)?{ok:true,tag:job.tag}:blocked('未能确认投递结果，请在 Mac 查看后再试')
  }finally{sending.delete(t.key)}
 }

 const watch=(job,auth)=>auth.task?.watch(job.key,job.tag,{agent:'antigravity',id:job.id,cwd:job.cwd,projectId:job.projectId,...(job.created?{created:true}:{}),...(job.turnId?{turnId:job.turnId}:{})})
 // 新建后按返回的编号发送第一条消息。文件夹对不上就停止，不发送。
 async function create(q,allowed,auth){
  if(!allowed())return blocked('请先在 Mac 开启允许发送')
  if(typeof q.text!=='string'||!q.text.trim()||q.text.length>1000)return blocked('请输入 1 至 1000 字')
  const dest=destination(q)
  if(!dest)return blocked('项目已变化，请返回项目刷新')
  if(q.extra!==undefined&&!q.extra.includes(dest.cwd))return blocked('附件不属于此项目，请重新上传')
  if(await version()<2)return blocked(offline)
  let model,made
  try{model=await chosen(q,true)}catch{return blocked('所选模型暂不可用，会话没有创建，请返回项目重新新建')}
  try{
   made=await call('/create',{id:dest.id})
   if(made.uris.length!==1||folderPath(made.uris[0])!==dest.cwd)throw Error('文件夹不一致')
  }catch{return blocked('Antigravity 没有在这个项目里建好会话，消息没有发送')}
  if(!allowed())return blocked('设备权限已变化，消息没有发送')
  const job={id:made.id,cwd:dest.cwd,projectId:dest.id,tag:'AR-'+randomUUID().slice(0,8),deviceId:auth.id,time:Date.now(),created:true}
  job.key=keyOf(job)
  job.save=()=>{try{watch(job,auth)}catch{}}
  watch(job,auth)
  jobs.set(job.key,job)
  const done={ok:true,key:job.key,tag:job.tag,sid:job.id.slice(0,8)}
  try{await call('/send',{id:job.id,text:'['+job.tag+'] 来自手机\n'+q.text.trim()+(q.extra||''),model})}
  catch(e){
   // 确定没送到才算失败；结果不明时保留跟踪，由后续核对给出结论
   if(['ECONNREFUSED','ENOENT'].includes(e.code)){
    jobs.delete(job.key)
    auth.store?.record(job.tag,{state:'error',phase:'failed',note:offline})
    return blocked('会话已创建，但消息没有送到。'+offline)
   }
  }
  return done
 }

 // 审批卡片。放行操作须用这台设备的通行密钥验证，挑战只对这张卡有效；回答问题不需要。
 function card(w,auth){
  const a=w?.ask
  if(!a?.key||!auth?.id)return
  if(!a.permission)return {token:a.key,kind:'choice',questions:a.questions.map(q=>({question:q.question,multi:q.multi,options:q.options.map(o=>({label:o.label}))}))}
  if(!auth.credential)return
  const slot=auth.id+':'+a.key,now=Date.now()
  for(const [k,c] of challenges)if(c.until<now)challenges.delete(k)
  let c=challenges.get(slot)
  if(!c)challenges.set(slot,c={value:randomBytes(32),until:now+120000})
  return {token:a.key,kind:'permission',action:a.action,target:a.target,detail:a.detail,reason:a.reason,
   challenge:c.value.toString('base64'),credential:auth.credential,rpId:auth.rpId}
 }
 const noKey=w=>w.ask?.key&&w.ask.permission?'这台设备没有启用通行密钥，请在 Mac 上授权':askNote(w)
 async function decide(t,q,allowed,auth){
  const stale=blocked('这一步已处理或内容已变化，请核对最新状态')
  const job=pending(t.key)
  if(job&&(job.deviceId!==auth.id||job.tag!==q.tag))return blocked('这项任务由另一台设备发起，请在那台设备上处理')
  let w
  try{w=viewTurn(lastTurn(await steps(t))?.rest||[]).waiting}catch{return blocked(offline)}
  if(!w?.ask?.key||w.ask.key!==q.token)return stale
  const body={id:t.id,key:q.token}
  if(q.action==='accept'&&w.ask.permission){
   const slot=auth.id+':'+q.token,c=challenges.get(slot)
   challenges.delete(slot)
   if(!c||c.until<Date.now()||!auth.verify?.(c.value,q.proof))return blocked('身份验证没有通过，本次未授权')
   body.allow=true
  }else if(q.action==='answer'&&w.ask.questions){
   const qs=w.ask.questions
   if(!Array.isArray(q.picks)||q.picks.length!==qs.length||qs.some((x,i)=>{
    const p=q.picks[i]
    return !Array.isArray(p)||!p.length||!x.multi&&p.length>1||new Set(p).size!==p.length||p.some(n=>!Number.isInteger(n)||!x.options[n])
   }))return blocked('选择无效，请重新选择')
   body.picks=qs.map((x,i)=>q.picks[i].map(n=>x.options[n].id))
  }else if(q.action==='decline')body.allow=false
  else return stale
  if(!allowed())return blocked('设备权限已变化，请刷新后重试')
  try{await call('/decide',body);return {ok:true}}
  catch{return blocked('没有确认提交结果，请核对最新状态')}
 }

 // 目前只有 Gemini 模型的每周额度。读不到或字段变化时返回空，不沿用旧值。
 let usage
 async function readUsage(){
  try{
   const b=(await call('/quota')).buckets.find(b=>b.id==='gemini-weekly'),left=b?.remaining,reset=Date.parse(b?.reset)
   if(!(left>=0&&left<=1))return null
   // 还有剩余时不因取整显示成 100%
   const used=Math.round((1-left)*100)
   return {at:Date.now(),week:{used:left>0?Math.min(99,used):100,reset:Number.isFinite(reset)?reset:null}}
  }catch{return null}
 }

 return {
  list,
  // 多台设备或反复打开时，一分钟内共用一次查询
  usage:()=>{
   if(!usage||Date.now()-usage.time>60000){
    const u=usage={time:Date.now()}
    u.data=readUsage().then(d=>{if(!d&&usage===u)usage=null;return d})
   }
   return usage.data
  },
  sources:()=>[...known.values()],
  folder(q){try{return (typeof q.key==='string'?check(q.key):destination(q))?.cwd||null}catch{return null}},
  create,newModels,
  restore(c,store){jobs.set(c.key,{...c,store})},
  async poll(c,store){const job=pending(c.key);if(job?.tag===c.tag&&!sending.has(c.key))await advance(job,store)},
  // 手动核对只读原会话两次，不发送
  async recheck(c){
   const probe={...c,last:undefined}
   const first=await inspect(probe)
   if(first.state==='error')return null
   const r=await inspect(probe)
   return r.state==='done'?{answer:r.answer}:null
  },
  async request(path,q,allowed,auth){
   const url=new URL(path,'http://x'),reading=path.startsWith('/history?')
   const t=check(reading?url.searchParams.get('key'):q.key)
   // 刚新建的会话要等一会儿才进索引，先凭编号查进度
   const fresh=!t&&path==='/progress'&&allowed()?pending(q.key):null
   if(fresh?.created&&fresh.tag===q.tag&&fresh.deviceId===auth.id)return advance(fresh,auth.store)
   if(!t)return {unavailable:true,ok:false,state:'error',tools:[],note:'会话已不可用',reason:'会话已不可用'}
   if(reading){
    const before=url.searchParams.get('before'),out=history(t,before)
    if(before===null&&allowed()){
     const job=pending(t.key),menu=quick(models(t))
     out.send=job?job.deviceId===auth.id?{mode:'direct',job:job.tag}:{mode:'busy',reason:'另一台设备的任务正在处理'}:await classify(t)
     out.artifacts=artifacts(t).length
     if(!job&&auth.store)await this.observe(auth.store,t)
     if(out.send.mode==='direct')out.models=await menu
    }
    return out
   }
   if(path==='/artifacts'){
    return allowed()?{ok:true,files:artifacts(t)}:{ok:false,reason:'此设备未开放下载'}
   }
   if(path==='/artifacts/get'){
    const chunk=allowed()?artifactChunk(t,q.id,q.offset):null
    return chunk?{raw:chunk}:{ok:false,reason:allowed()?'文件已变化或不存在，请刷新':'此设备未开放下载'}
   }
   if(!allowed())return {state:'error',tools:[],note:'设备无发送权限',...blocked('设备无发送权限')}
   if(path==='/progress'){
    const job=pending(t.key)
    if(job&&job.tag===q.tag&&job.deviceId===auth.id){
     const r=await advance(job,auth.store),w=r.state==='waiting'&&job.waiting
     if(!w)return r
     const c=card(w,auth)
     return c?{...r,card:c}:{...r,note:noKey(w)}
    }
    return auth.store?.result(auth.id,t.key,q.tag,t.projectId)||{state:'error',tools:[],note:'请刷新原会话确认结果'}
   }
   if(path==='/models')return models(t)
   if(path==='/send')return send(t,q,allowed,auth)
   if(path==='/decision')return decide(t,q,allowed,auth)
   return blocked('Antigravity 会话暂不支持此操作')
  },
  // 在 Mac 上直接发起的任务：记录状态，供列表和会话页显示
  async observe(store,only){
   const now=Date.now()
   for(const t of only?[only]:known.values()){
    if(now-t.time>trackingLimit){store.desktop(t.key,null);continue}
    const stamp=t.time+':'+t.running,old=seen.get(t.key)
    if(old?.stamp===stamp&&!t.running)continue
    try{
     const turn=lastTurn(await steps(t))
     if(!turn||mark.test(turn.input.user)){store.desktop(t.key,null);seen.set(t.key,{stamp});continue}
     const v=viewTurn(turn.rest),started=Date.parse(turn.input.at)
     const phase=v.final?'done':v.waiting?(v.waiting.ask?.permission===false?'ask':'auth'):t.running?'working':v.issue==='unverified'?'interrupted':v.issue
     const state=phase==='done'?'done':['auth','ask'].includes(phase)?'waiting':phase==='working'?'working':'error'
     const end=['done','error'].includes(state)?v.end||t.time:null
     if(!Number.isFinite(started)||end!==null&&end<started)store.desktop(t.key,null)
     else store.desktop(t.key,{tag:turn.input.turn||t.id+':'+turn.input.index,started,end,state,phase})
     seen.set(t.key,{stamp})
    }catch{
     // 应用关闭后不能继续显示执行中
     store.desktop(t.key,null)
    }
   }
  },
  async desktopFeed(key,tag,auth){
   const t=check(key),turn=t&&lastTurn(await steps(t))
   if(!turn||(turn.input.turn||t.id+':'+turn.input.index)!==tag)return
   const {steps:s,tools,draft,waiting}=viewTurn(turn.rest)
   const c=card(waiting,auth)
   return {steps:s,tools,draft,...(c?{card:c}:waiting?{note:noKey(waiting)}:{})}
  }
 }
}
