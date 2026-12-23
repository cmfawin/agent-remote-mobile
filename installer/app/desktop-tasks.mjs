import {claudeBlock} from './live-progress.mjs'
// 只从已列入本机项目的原生会话读状态。手机没有提交目录或文件路径的入口。
import {open,realpath,stat} from 'node:fs/promises'
import {constants} from 'node:fs'
import {homedir} from 'node:os'
import {join,basename,sep} from 'node:path'
import {recordFile,recordScope} from './resume.mjs'
import {trackingLimit} from './tasks.mjs'

const maxRead=8*1024*1024
const recent=(time,now)=>Number.isFinite(time)&&time>=now-trackingLimit&&time<=now+30000
function phaseInfo(tag,started,phase,end){
 const state=phase==='done'?'done':['failed','interrupted'].includes(phase)?'error':
  ['ask','wait','auth'].includes(phase)?'waiting':'working'
 return {source:'desktop',tag,started,phase,state,end}
}

// Codex 记录里只有“申请额外权限”和“命令结束”，批准时不留记录。超过 10 秒没有结果，只能说可能在等批准。
const elevated=/sandbox_permissions["'\\]*\s*:\s*["'\\]*require_escalated/
export function askedAt(rows){
 const open=new Map()
 for(const {type,timestamp,payload:p} of rows){
  if(type==='event_msg'&&p.type==='task_started')open.clear()
  if(type!=='response_item')continue
  if(/^(function|custom_tool)_call$/.test(p.type)&&elevated.test(p.arguments||p.input||''))open.set(p.call_id,Date.parse(timestamp))
  else if(/_call_output$/.test(p.type))open.delete(p.call_id)
 }
 return open.size?Math.min(...open.values()):undefined
}
const overdue=(at,now)=>at!=null&&now-at>10000
function rollout(file,id){
 return !!file&&basename(file).endsWith('-'+id+'.jsonl')&&file.startsWith(join(homedir(),'.codex','sessions')+sep)
}
// 手机消息由桌面版执行时，核对这一轮是否停在授权上。
export async function maybeWaiting(t,turnId){
 try{
  if(!rollout(t.file,t.id)||await realpath(t.file)!==t.file)return false
  const rows=await tail(t.file,(await stat(t.file)).size,true)
  return rows[0]?.payload?.turn_id===turnId&&overdue(askedAt(rows),Date.now())
 }catch{return false}
}

// 独立读取端的 notLoaded 和临时 interrupted 不能证明桌面已结束。
export function codexEvent(t,rows,phoneTurn){
 let job
 for(const row of rows){
  if(row.type!=='event_msg')continue
  const e=row.payload
  if(e.type==='task_started'){
   const trigger=e.turn_attribution?.turn_trigger
   job=['composer','queue','remote_ios'].includes(trigger)&&e.turn_id?
    {id:e.turn_id,started:e.started_at*1000,phase:'working'}:null
   continue
  }
  if(!job||job.id!==e.turn_id)continue
  if(e.type==='item_completed'&&e.item?.type==='UserMessage'){
   if(e.thread_id!==t.id||e.item.content?.some(b=>b.type==='text'&&/^\[AR-Codex:[a-f0-9-]{36}\]/i.test(b.text))||
     phoneTurn(t.key,job.id,e.item.client_id)){job=null;continue}
   job.human=true
  }
  if(e.type==='turn_aborted'||e.type==='task_complete'){
   job.phase=e.type==='turn_aborted'?'interrupted':'done'
   job.end=e.completed_at*1000||Date.parse(row.timestamp)
  }
 }
 return job?.human?{...phaseInfo(job.id,job.started,job.phase,job.end),asked:askedAt(rows)}:null
}

export function claudeEvent(t,rows){
 const matches=recordScope(t)
 let job
 for(const r of rows){
  if(r.isSidechain||!r.uuid||!matches(r))continue
  const blocks=r.message?.content
  const input=r.type==='user'&&!r.turnCompanion&&!r.isCompactSummary&&!r.isVisibleInTranscriptOnly&&
   (typeof blocks==='string'||Array.isArray(blocks)&&blocks.some(b=>['text','image','document'].includes(b.type)))
  if(input){
   if(r.isMeta&&r.turnOrigin!=='peer'&&!String(blocks).includes('from-plugin="ar-remote"'))continue
   job=!r.isMeta&&r.entrypoint==='claude-desktop'&&r.turnOrigin==='human'&&
    (!r.clientPlatform||r.clientPlatform==='desktop_app')&&(!r.origin?.kind||r.origin.kind==='human')?
    {id:r.uuid,started:Date.parse(r.timestamp),chain:new Set([r.uuid]),phase:'working',feed:{steps:[],tools:[]}}:null
   continue
  }
  if(!job)continue
  const parent=r.type==='system'&&r.subtype==='compact_boundary'?r.logicalParentUuid:r.parentUuid
  if(!job.chain.has(parent))continue
  job.chain.add(r.uuid)
  if(r.type!=='assistant')continue
  const stop=r.message?.stop_reason
  job.phase=r.isApiErrorMessage===true||stop==='error'?'failed':stop==='interrupted'?'interrupted':stop==='end_turn'?'done':'working'
  if(job.phase==='working'&&!r.isMeta&&Array.isArray(blocks))for(const b of blocks)claudeBlock(job.feed,b)
  job.end=job.phase==='working'?undefined:Date.parse(r.timestamp)
 }
 return job?{...phaseInfo(job.id,job.started,job.phase,job.end),feed:job.end?undefined:job.feed}:null
}

// 从文件末尾按块回读到最近一轮，超出范围不猜测。只解析跟踪所需事件。
async function tail(file,size,codex){
 const fd=await open(file,constants.O_RDONLY|constants.O_NOFOLLOW)
 try{
  if(!(await fd.stat()).isFile())return []
  const result=[]
  let carry=Buffer.alloc(0)
  const limit=Math.max(0,size-maxRead)
  while(size>limit){
   const start=Math.max(limit,size-131072),buf=Buffer.alloc(size-start)
   if((await fd.read(buf,0,buf.length,start)).bytesRead!==buf.length)return []
   const data=Buffer.concat([buf,carry])
   let right=data.length
   for(let i=data.length-1;i>=-1;i--){
    if(i===-1&&start>0)break
    if(i>=0&&data[i]!==10)continue
    const line=data.toString('utf8',i+1,right)
    right=i
    if(!line||codex&&!line.includes('"event_msg"')&&!line.includes('_call_output"')&&!line.includes('require_escalated'))continue
    let r
    try{r=JSON.parse(line)}catch{continue}
    if(codex&&!['event_msg','response_item'].includes(r.type)||!codex&&!r.uuid)continue
    result.push(r)
    if(codex?r.payload?.type==='task_started':r.type==='user'&&r.turnOrigin==='human'&&!r.isMeta&&!r.turnCompanion&&!r.isCompactSummary&&!r.isVisibleInTranscriptOnly&&
     (typeof r.message?.content==='string'||r.message?.content?.some?.(b=>['text','image','document'].includes(b.type))))return result.reverse()
   }
   carry=data.subarray(0,right)
   size=start
  }
  return result.reverse()
 }finally{await fd.close()}
}

export function desktopMonitor(store){
 const cache=new Map()
 async function observe(t,now){
  const clear=()=>{cache.delete(t.key);store.desktop(t.key,null)}
  const cx=!!t.id
  if(cx&&!rollout(t.desktopFile,t.id))return clear()
  if(!cx&&(!t.exists||t.ambiguous||!t.sid))return clear()
  const file=cx?t.desktopFile:recordFile(t)
  try{
   const info=await stat(file)
   if(!info.isFile()||!recent(info.mtimeMs,now))return clear()
   const stamp=[info.ino,info.size,info.mtimeMs].join(':')
   let item=cache.get(t.key)
   if(item?.stamp!==stamp){
    if(await realpath(file)!==file)return clear()
    const rows=await tail(file,info.size,cx)
    const event=cx?codexEvent(t,rows,store.phoneTurn):claudeEvent(t,rows)
    item={stamp,event}
    cache.set(t.key,item)
   }
   const event=item.event
   if(!event||!recent(event.end??event.started,now)||!Number.isFinite(event.started)||event.started<=0||
      event.end!=null&&event.end<event.started){store.desktop(t.key,null);return}
   let phase=event.phase
   if(!event.end){
    if(['auth','ask','wait'].includes(t.status))phase=t.status
    else if(overdue(event.asked,now))phase='wait'
    else if(t.status!=='run'&&now-info.mtimeMs>90000)phase='sync'
   }
   store.desktop(t.key,phaseInfo(event.tag,event.started,phase,event.end))
  }catch{clear()}
 }
 let running
 scan.progress=(key,tag)=>{
  const event=cache.get(key)?.event
  if(event?.tag===tag)return event?.feed
 }
 return scan
 function scan(targets){
  if(running)return running
  running=(async()=>{
   const now=Date.now()
   const keys=new Set(targets.map(t=>t.key))
   for(const key of cache.keys())if(!keys.has(key))cache.delete(key)
   for(let i=0;i<targets.length;i+=6)await Promise.all(targets.slice(i,i+6).map(t=>observe(t,now)))
  })().finally(()=>{running=null})
  return running
 }
}
