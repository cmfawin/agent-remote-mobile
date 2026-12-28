import {DatabaseSync} from 'node:sqlite'
import {capture,liveView} from './live-progress.mjs'
// 本机 Codex。会话没有被 Mac 占用时由手机直接发起，审批在手机上处理；被占用时走桌面队列。
import {trackingLimit} from './tasks.mjs'
import {approvals} from './codex-approval.mjs'
import {maybeWaiting} from './desktop-tasks.mjs'
import {spawn,execFile} from 'node:child_process'
import {createInterface} from 'node:readline'
import {createHash,randomUUID} from 'node:crypto'
import {readFileSync,readdirSync,writeFileSync,mkdtempSync,rmSync,statSync,realpathSync,openSync,fstatSync,readSync,closeSync,constants} from 'node:fs'
import {homedir,tmpdir} from 'node:os'
import {join,isAbsolute,basename} from 'node:path'
import {promisify} from 'node:util'

const cli=process.env.AR_CODEX||'/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex'
const run=promisify(execFile)
export const codexInstalled=(()=>{try{return statSync(cli).isFile()}catch{return false}})()
const hash=s=>createHash('sha256').update(s).digest('hex').slice(0,24)
let connection
function connect(onEvent,onClose){
 const process=spawn(cli,['app-server','--listen','stdio://'],{stdio:['pipe','pipe','ignore']})
 const pending=new Map()
 let seq=0,idle,closed=false
 function stop(){
  if(closed)return
  closed=true
  onClose?.()
  if(connection?.stop===stop)connection=null
  clearTimeout(idle)
  for(const p of pending.values()){clearTimeout(p.timer);p.reject(Error('Codex 连接中断'))}
  pending.clear()
  process.kill()
 }
 process.once('error',stop);process.once('exit',stop);process.stdin.on('error',stop)
 const send=msg=>process.stdin.write(JSON.stringify(msg)+'\n')
 createInterface({input:process.stdout}).on('line',line=>{
  let r
  try{r=JSON.parse(line)}catch{return stop()}
  // 不代用户批准工具或权限请求。
  if(r.method){
   if(closed||onEvent?.(r,send))return
   if(r.id!=null)send({id:r.id,error:{code:-32601,message:'Unsupported request'}})
   return
  }
  const p=pending.get(r.id)
  if(!p)return
  clearTimeout(p.timer);pending.delete(r.id)
  if(r.error)p.reject(Object.assign(Error('Codex 数据暂不可用'),{occupied:r.error.message?.includes('already has an active writer')}))
  else p.resolve(r.result)
  if(!onEvent&&!pending.size)idle=setTimeout(stop,60000).unref()
 })
 function call(method,params){
  if(closed)throw Error('Codex 已断开')
  clearTimeout(idle)
  return new Promise((resolve,reject)=>{
   const id=++seq
   pending.set(id,{resolve,reject,timer:setTimeout(stop,9000)})
   send({method,id,params})
  })
 }
 const ready=call('initialize',{clientInfo:{name:'agent_remote',title:'Agent Remote',version:'1'},capabilities:{experimentalApi:true}})
  .then(()=>send({method:'initialized',params:{}}))
 return {stop,async request(method,params){await ready;return call(method,params)}}
}
const rpc=(method,params)=>(connection??=connect()).request(method,params)
async function pages(method,params){
 const seen=new Set(),all=[]
 let cursor=null
 do{
  if(seen.has(cursor))throw Error('Codex 分页异常')
  seen.add(cursor)
  const page=await rpc(method,{...params,limit:100,cursor})
  all.push(...page.data)
  cursor=page.nextCursor
 }while(cursor)
 return all
}
const available=dir=>{try{return isAbsolute(dir)&&statSync(dir).isDirectory()}catch{return false}}
const current=new Map(),jobs=new Map()
const keyOf=(dir,id)=>'cx'+hash(JSON.stringify([dir,id]))
function destinations(projects){
 const options=[]
 for(const p of projects)for(const r of p.roots){
  if(!p.id||!available(r.path))continue
  options.push({project:hash(r.path),token:hash(JSON.stringify([p.id,r.path])),name:p.name||basename(r.path),suffix:p.id.slice(-6),cwd:r.path,id:p.id})
 }
 return options
}
// Codex 多数会话不带项目编号。目标由目录和会话 ID 确定（key 已含两者），两边都有编号且不同才算换了项目。
const moved=(t,id)=>!!t.projectId&&!!id&&t.projectId!==id
// 投递前重新核对目录仍是有效项目；会话带编号时，编号也必须对上。
const placed=async t=>destinations(await pages('project/list',{})).some(x=>x.cwd===t.cwd&&(!t.projectId||x.id===t.projectId))
// 装了 ChatGPT 但没用过 Codex 时还没有这个文件，按没有会话处理。
function desktopState(){
 try{return JSON.parse(readFileSync(join(homedir(),'.codex','.codex-global-state.json'),'utf8'))}
 catch(e){if(e.code==='ENOENT')return {};throw e}
}
async function catalog(id){
 const [projects,threads]=await Promise.all([pages('project/list',{}),pages('thread/list',{
  currentAccountOnly:true,archived:false,useStateDbOnly:true,...(id?{includedThreadIds:[id]}:{})
 })])
 const excluded=new Set(desktopState()['projectless-thread-ids']||[])
 const roots=new Map()
 for(const p of projects)for(const r of p.roots){
  if(available(r.path)){
   if(!roots.has(r.path))roots.set(r.path,new Set())
   roots.get(r.path).add(p.id)
  }
 }
 const items=new Map()
 for(const t of threads){
  if(!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(t.id)||excluded.has(t.id)||t.parentThreadId||t.ephemeral)continue
  if(!roots.has(t.cwd)||t.projectId&&!roots.get(t.cwd).has(t.projectId))continue
  if(!['vscode','cli','appServer'].includes(t.source))continue
  const key=keyOf(t.cwd,t.id)
  if(items.has(t.id)&&items.get(t.id).key!==key)throw Error('Codex 会话归属冲突')
  items.set(t.id,{key,project:hash(t.cwd),name:basename(t.cwd)||t.cwd,cwd:t.cwd,id:t.id,projectId:t.projectId,projects:[...roots.get(t.cwd)],
   desktopFile:t.source==='vscode'&&t.originator==='Codex Desktop'?t.path:null,
   status:t.status?.activeFlags?.includes('waitingOnApproval')?'auth':t.status?.activeFlags?.includes('waitingOnUserInput')?'ask':t.status?.type==='active'?'run':null,
   title:(t.name||t.preview||'未命名会话').replace(/\s+/g,' ').slice(0,100),time:t.updatedAt*1000,
   file:t.path,model:t.model,effort:t.reasoningEffort})
 }
 return {items,projects}
}
export const codexSources=()=>[...current.values()].filter(t=>t.desktopFile)
export async function codexList(deviceId){
 const {items,projects}=await catalog()
 // 读取列表期间手机可能刚建好新会话，旧结果里没有它。先保留 1 分钟，使用前仍由 check 重新核对。
 const created=[...current].filter(([,t])=>Date.now()-t.created<60000)
 current.clear()
 for(const [key,t] of created)current.set(key,t)
 for(const t of items.values())current.set(t.key,t)
 const rows=[...items.values()].map(({key,project,name,title,time,id})=>({
  key,project,name,title,time,exists:true,sid:id.slice(-8),agent:'Codex',status:jobStatus(key,deviceId)
 }))
 const targets=destinations(projects).map(({project,token,name,suffix,cwd})=>({project,token,name,suffix,folder:basename(cwd)}))
 return {rows,targets}
}
async function check(key){
 const t=current.get(key)
 if(!t||!available(t.cwd))return null
 const actual=(await catalog(t.id)).items.get(t.id)
 return actual?.key===key&&actual.cwd===t.cwd?actual:null
}
// 手机附件的存放目录：已有会话按 key，新会话按项目选项，均从本机列表解析。
export async function codexFolder(q){
 try{
  if(typeof q.key==='string')return (await check(q.key))?.cwd||null
  return (await destination(q.project,q.target))?.cwd||null
 }catch{return null}
}
// summary 会省略阶段说明。仅查看进度时补读最新一轮，不拉取整页工具记录。
async function latest(t){
 const r=await rpc('thread/turns/list',{threadId:t.id,cursor:null,limit:1,sortDirection:'desc',itemsView:'full'})
 return r.data[0]
}
export async function desktopProgress(key,tag){
 const t=current.get(key)
 if(!t?.desktopFile)return
 const turn=await latest(t)
 if(turn?.id===tag)return liveView({},turn)
}
const history=(t,cursor=null)=>rpc('thread/turns/list',{threadId:t.id,cursor,limit:10,sortDirection:'desc',itemsView:'summary'})
const input=i=>i.content.filter(x=>x.type==='text').map(x=>x.text).join('\n')
const prefix=/^\[AR-Codex:[0-9a-f-]{36}\]\n/
// 仅解析本机返回的助手消息，手机不能传入要读取的文件名。
// 图片不随文字返回，只给编号；手机显示文字后再逐张取，避免大图拖住整个会话。
const images=new Map(),shrunk=new Map(),maxImage=20*1024*1024
const keep=(map,id,value,limit)=>{map.delete(id);map.set(id,value);if(map.size>limit)map.delete(map.keys().next().value)}
function attachPreviews(t,page){
 const root=join(homedir(),'.codex','visualizations')+'/'
 let slots=12
 for(const m of [...page].reverse()){
  if(m.role!=='assistant')continue
  for(const match of m.text.matchAll(/!\[([^\]\n]*)\]\((\/[^)\n]+)\)/g)){
   const [raw,label,path]=match
   if(!path.startsWith(root))continue
   const entry={start:match.index,end:match.index+raw.length,label:label||'图片预览'}
   m.previews??=[]
   m.previews.push(entry)
   const parts=path.slice(root.length).split('/')
   if(parts.length!==5||parts[3]!==t.id||!/^\d{4}\/\d{2}\/\d{2}$/.test(parts.slice(0,3).join('/'))||
      !/\.(png|jpe?g|webp)$/i.test(parts[4])||slots<=0)continue
   try{
    if(realpathSync(path)!==path)continue
    const info=statSync(path)
    if(!info.isFile()||info.nlink!==1||info.size<12||info.size>maxImage)continue
    // 编号含修改时间，图片更新后手机会重新取
    entry.id=hash(JSON.stringify([t.id,path,info.size,info.mtimeMs]))
    keep(images,entry.id,{thread:t.id,path},500)
    slots--
   }catch{}
  }
 }
}
function readImage(path){
 let fd
 try{
  if(realpathSync(path)!==path)return
  fd=openSync(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK)
  const info=fstatSync(fd)
  if(!info.isFile()||info.nlink!==1||info.size<12||info.size>maxImage)return
  const bytes=Buffer.alloc(info.size)
  if(readSync(fd,bytes,0,info.size,0)!==info.size)return
  const type=bytes.toString('hex',0,8)==='89504e470d0a1a0a'?'png':
   bytes.toString('hex',0,3)==='ffd8ff'?'jpeg':
   bytes.toString('ascii',0,4)==='RIFF'&&bytes.toString('ascii',8,12)==='WEBP'?'webp':null
  return type&&{type,bytes}
 }catch{}finally{if(fd!==undefined)closeSync(fd)}
}
// 用系统自带的 sips 压缩。只处理已核对过内容的临时副本，不改原图；压不小就用原图。
async function shrink(image){
 if(image.bytes.length<100*1024)return image
 const dir=mkdtempSync(join(tmpdir(),'ar-image-')),from=join(dir,'in.'+image.type),to=join(dir,'out.jpg')
 try{
  writeFileSync(from,image.bytes,{mode:0o600})
  const {stdout}=await run('/usr/bin/sips',['-g','pixelWidth','-g','pixelHeight',from],{timeout:8000})
  const size=Math.max(...[...stdout.matchAll(/pixel(?:Width|Height): (\d+)/g)].map(m=>Number(m[1])))
  await run('/usr/bin/sips',[...(size>1400?['-Z','1400']:[]),'-s','format','jpeg','-s','formatOptions','60',from,'--out',to],{timeout:15000})
  const bytes=readFileSync(to)
  return bytes.length&&bytes.length<image.bytes.length?{type:'jpeg',bytes}:image
 }catch{return image}
 finally{rmSync(dir,{recursive:true,force:true})}
}
async function previewImage(t,id){
 const known=images.get(id)
 if(!known||known.thread!==t.id)return {ok:false}
 let src=shrunk.get(id)
 if(!src){
  const image=readImage(known.path)
  if(!image)return {ok:false}
  const small=await shrink(image)
  // 压缩失败的超大图不硬传，提示回 Mac 查看
  if(small.bytes.length>2*1024*1024)return {ok:false,large:true}
  src='data:image/'+small.type+';base64,'+small.bytes.toString('base64')
 }
 keep(shrunk,id,src,24)
 return {ok:true,src}
}
function messages(data){
 const page=[]
 for(const turn of [...data].reverse())for(const item of turn.items){
  if(item.type==='userMessage'){
   const text=input(item)
   if(text)page.push({role:'user',phone:prefix.test(text),text:text.replace(prefix,'')})
  }else if(item.type==='agentMessage'&&item.text)page.push({role:'assistant',text:item.text})
 }
 return page
}
function jobStatus(key,deviceId){
 const job=pending(key)
 return job?(job.deviceId===deviceId&&job.approvals?.status()||'queued'):'codex'
}
export function revokeCodex(ids){
 for(const job of jobs.values())if(ids.includes(job.deviceId))job.approvals?.revoke()
}
function pending(key){
 const job=jobs.get(key)
 if(job&&Date.now()-job.time>trackingLimit){
  job.approvals?.revoke()
  job.store?.record(job.tag,{state:'error',note:'跟踪已超时，请查看原会话'})
  jobs.delete(key);return null
 }
 return job
}
const blocked=(reason,mode)=>({ok:false,reason,...(mode?{mode}:{})})
const occupiedNote='会话正在 Mac 的 Codex 中打开，手机暂时不能更换模型'
// 账号当前可用的模型和强度，以 Codex 返回的列表为准。
async function models(){
 return (await pages('model/list',{})).filter(m=>!m.hidden&&typeof m.model==='string').map(m=>({
  id:m.model,name:m.displayName||m.model,base:m.defaultReasoningEffort,levels:(m.supportedReasoningEfforts||[]).map(e=>e.reasoningEffort)
 }))
}
// 只用于显示。列表很少变化，五分钟内共用一次结果；发送前另取最新的核对。
let menu
function listed(){
 if(!menu||Date.now()-menu.time>300000){
  const m=menu={time:Date.now()}
  m.data=models().catch(e=>{if(menu===m)menu=null;throw e})
 }
 return menu.data
}
// 手机选中的组合必须仍在列表中，否则不发送。
async function chosen(q){
 if(q.model===undefined)return null
 const m=(await models()).find(m=>m.id===q.model)
 if(!m||(m.levels.length?!m.levels.includes(q.effort):q.effort!==undefined))throw Error('所选模型已不可用')
 return {model:m.id,effort:q.effort}
}
// 只看会话记录是否正被 Codex 打开，不争抢写入权。看不出时不拦，发送时 Codex 仍会核对。
async function occupied(t){
 if(!t.file)return false
 try{return (await run('/usr/sbin/lsof',['-Fc','--',t.file],{timeout:3000})).stdout.split('\n').some(x=>/^ccodex/i.test(x))}
 catch{return false}
}
async function choices(t){
 const [list,busy]=await Promise.all([listed(),pending(t.key)?false:occupied(t)])
 return {ok:true,models:list,current:t.model?{model:t.model,effort:t.effort??undefined}:null,...(busy?{locked:occupiedNote}:{})}
}
// 随会话内容一起返回，手机不用再问一次。慢或读不到时不带，不耽误显示内容。
export const quick=p=>new Promise(done=>{const timer=setTimeout(done,1200);p.then(done,()=>done()).finally(()=>clearTimeout(timer))})
// 手机的模型选择：不带会话时用于新建，当前值取本机默认设置。
export async function codexModels(key){
 try{
  if(key===undefined){
   const [list,{config}]=await Promise.all([listed(),rpc('config/read',{includeLayers:false})])
   return {ok:true,models:list,current:config?.model?{model:config.model,effort:config.model_reasoning_effort??undefined}:null}
  }
  const t=await check(key)
  return t?await choices(t):{ok:false}
 }catch{return {ok:false}}
}
// 只保存队列消息的摘要；直接发起的轮次必须使用 Codex 返回的 turnId。
function checkpoint(t,job,kind){
 job.kind=kind
 if(kind==='queue')job.id=t.id
 job.projectId=t.projectId
 job.task?.watch(keyOf(t.cwd,job.id||t.id),job.tag,{
  agent:'codex',kind,id:job.id||t.id,cwd:t.cwd,projectId:t.projectId,
  turnId:job.turnId,payloadHash:job.payloadHash,created:job.created
 })
 job.tracked=!!job.task
}
export function restoreCodex(c,store){
 if(keyOf(c.cwd,c.id)!==c.key||c.kind==='direct'&&!c.turnId){
  store.record(c.tag,{state:'error',note:'服务中断时没有收到轮次编号，请在原会话核对，未重新投递'})
  return
 }
 jobs.set(c.key,{...c,store})
}
export async function pollCodex(c){
 const job=pending(c.key)
 if(!job||job.tag!==c.tag||job.sending)return
 const t=(await catalog(c.id)).items.get(c.id)
 if(!t||t.key!==c.key||t.cwd!==c.cwd||moved(t,c.projectId)||pending(c.key)!==job)return
 const data=job.approvals?.status()?[]:await trackedTurns(t,job)
 await checkDesktop(t,job,data)
 if(pending(c.key)===job)return progress(t,job,data)
}
// Codex 的本地队列只读。看不到数据库、结构变化或编号冲突均不等于消息已离队。
function queueEntry(t,job){
 if(job.kind!=='queue'||job.id!==t.id||!job.payloadHash)return
 let db
 try{
  db=new DatabaseSync(join(homedir(),'.codex','queue_1.sqlite'),{readOnly:true})
  const entries=db.prepare('SELECT payload_json FROM queued_items WHERE thread_id=?').all(t.id)
  let found=false
  for(const row of entries){
   const text=JSON.parse(row.payload_json).UserInput?.content
   if(!Array.isArray(text)||!text.every(b=>b?.type==='text'&&typeof b.text==='string'))return
   if(!text.some(b=>b.text.includes(job.tag)))continue
   if(found||text.length!==1||text[0].type!=='text'||hash(text[0].text)!==job.payloadHash)return
   found=true
  }
  return found
 }catch{return}
 finally{db?.close()}
}
function queueStatus(t,job){
 const slow=Date.now()-job.time>90000
 const queued=queueEntry(t,job)
 if(queued===true)return slow?
  {state:'waiting',phase:'stalled',tools:[],queueAction:'open',note:'这条消息还在 Mac 的 Codex 队列中，尚未开始。打开原会话可能触发执行，请勿重发。'}:
  {state:'working',phase:'queued',tools:[],note:'消息还在桌面队列中，等待 Codex 接收。'}
 if(queued===false&&slow)return {state:'waiting',phase:'unmatched',tools:[],queueAction:'stop',note:'队列中已找不到这条消息，也没有对应的执行记录。请核对原会话，避免重复发送。'}
 return {state:slow?'waiting':'working',phase:'sync',tools:[],note:'正在核对队列和原会话，暂时无法确认执行，请勿重发。'}
}
function belongs(turn,job){
 return job.turnId?turn.id===job.turnId:turn.items.some(i=>i.type==='userMessage'&&hash(input(i))===job.payloadHash)
}
// 服务离线时原轮次可能已不在首页。沿原会话向前找，遇到投递之前的记录即停止。
async function trackedTurns(t,job){
 let cursor=null
 for(let page=0;page<10;page++){
  const r=await history(t,cursor)
  if(r.data.some(turn=>belongs(turn,job))||!r.nextCursor||r.data.some(turn=>turn.startedAt&&turn.startedAt*1000<job.time-60000))return r.data
  if(r.nextCursor===cursor)break
  cursor=r.nextCursor
 }
 return []
}
async function checkDesktop(t,job,data){
 const turn=job.kind==='queue'&&data.find(turn=>belongs(turn,job))
 job.asking=!!turn&&!turn.completedAt&&await maybeWaiting(t,turn.id)
}
function progress(t,job,data,auth){
 const result=inspectTurn(t,job,data,auth)
 job.store?.record(job.tag,result)
 if(result.state==='done'||result.state==='error'){
  if(jobs.get(t.key)===job)jobs.delete(t.key)
 }
 return result
}
function inspectTurn(t,job,data,auth){
 if(moved(t,job.projectId))return {state:'error',tools:[],note:'会话项目已变化，停止跟踪'}

 if(job.approvals?.status()){
  const card=!moved(t,job.projectId)?job.approvals.view(auth):null
  return {state:'waiting',phase:job.approvals.status(),tools:[],card,note:card?'等待你的确认':'请用发起任务的设备查看，或核对项目和设备权限'}
 }
 const finish=(state,note,answer='')=>{
  return {state,tools:[],note,answer}
 }
 if(job.terminal==='interrupted')return {state:'error',phase:'interrupted',tools:[],note:'Codex 已停止本轮任务'}
 if(job.terminal==='failed')return {state:'error',phase:'failed',tools:[],note:'Codex 报告本轮执行失败，请查看原会话'}
 const matches=data.filter(turn=>belongs(turn,job))
 if(matches.length>1)return finish('error','无法唯一确认回复，请查看原会话')
 const turn=matches[0]
 if(job.kind==='queue'&&turn&&!turn.completedAt&&!['completed','failed'].includes(turn.status)&&['auth','ask'].includes(t.status)){
  return {state:'waiting',phase:t.status,tools:[],note:t.status==='ask'?'请在 Mac 的原会话回复，手机无法代答':'本轮由桌面版接管，请在 Mac 原会话批准或拒绝'}
 }
 if(!turn){
  if(job.kind==='queue')return queueStatus(t,job)
  if(Date.now()-job.time>90000)return {state:'waiting',phase:'sync',tools:[],note:'尚未确认执行，仍在跟踪原会话。可在 Mac 打开原会话，请勿重发。'}
  return {state:'working',phase:'queued',tools:[],note:job.kind==='queue'?'已进入桌面队列，等待接收…':'正在同步 Codex 任务…'}
 }
 if(!job.turnId&&turn.items.filter(i=>i.type==='userMessage').length!==1)return finish('error','本轮有多条消息，请查看原会话')
 // 独立读取端看到的未落盘轮次可能暂时标为 interrupted。只认同一轮的最终文字。
 const answer=turn.items.filter(i=>i.type==='agentMessage'&&i.phase!=='commentary').map(i=>i.text).join('\n')
 if(job.unsupported&&turn.status!=='completed')return {state:'waiting',phase:'sync',tools:[],note:'此请求暂不支持手机确认，未授权'}
 if(turn.status==='completed'&&answer)return finish('done','',answer)
 if(turn.status==='failed')return {state:'error',phase:'failed',tools:[],note:'Codex 报告本轮执行失败，请查看原会话'}
 if(turn.completedAt&&Date.now()-turn.completedAt*1000>10000)return finish('error','本轮没有最终文字，请在 Mac 查看')
 if(job.asking)return {state:'waiting',phase:'wait',tools:[],note:'Codex 申请了额外权限，可能在等你批准。请到 Mac 的原会话查看。'}
 return {state:'working',tools:[],note:job.kind==='queue'?'本轮由 Mac 桌面版处理':job.approvals?'Codex 正在处理，支持的审批会在此显示':'正在核对原任务，重启前的审批无法恢复'}
}
export async function recheckCodex(c){
 if(c.kind==='direct'?!c.turnId:c.kind!=='queue'||!c.payloadHash)return null
 const t=await check(c.key)
 if(!t||t.id!==c.id||moved(t,c.projectId)||t.cwd!==c.cwd)return null
 const result=inspectTurn(t,c,await trackedTurns(t,c))
 if(result.state!=='done')return null
 const actual=await check(c.key)
 if(!actual||moved(actual,t.projectId)||actual.id!==t.id)return null
 const message={role:'assistant',text:result.answer}
 attachPreviews(t,[message])
 return {answer:result.answer,previews:message.previews}
}
export async function codexRequest(path,q,allowed,auth){
 const url=new URL(path,'http://localhost')
 const key=path.startsWith('/history?')?url.searchParams.get('key'):q.key
 const t=await check(key)
 const creating=pending(key)
 if(!t&&path==='/progress'&&creating?.turnId&&creating.tag===q.tag&&allowed()&&Date.now()-creating.time<60000){
  return {state:'working',tools:[],note:'正在同步新会话…'}
 }
 if(!t)return {unavailable:true,ok:false,state:'error',tools:[],note:'会话已不可用',reason:'会话已不可用'}
 if(path.startsWith('/history?')){
  const cursor=url.searchParams.get('before'),menu=!cursor&&allowed()?quick(choices(t)):null,r=await history(t,cursor)
  const out={key,page:messages(r.data),next:r.nextCursor}
  attachPreviews(t,out.page)
  if(!cursor&&allowed()){
   let mobile=false
   try{mobile=auth?.store?.mobileThread(t)}catch{
    out.send={mode:'busy',reason:'会话项目已变化，已停止发送'}
    return out
   }
   let job=pending(key)
   if(job&&!job.sending){
    const result=progress(t,job,r.data)
    if(result.state==='done'||result.state==='error'){
     if(result.state==='error')out.note=result.note
     job=null
    }
   }
   out.send=job&&job.deviceId!==auth?.id?{mode:'busy',reason:'另一台设备的任务正在处理'}:
    job?.sending?{mode:'busy',reason:'正在提交，请稍后刷新'}:{mode:'direct',job:job?.tag,mobile}
   if(out.send.mode==='direct')out.models=await menu
  }
  return out
 }
 if(path==='/preview')return previewImage(t,q.id)
 if(!allowed())return {state:'error',tools:[],note:'设备无发送权限',...blocked('设备无发送权限')}
 if(path==='/models')return codexModels(key)
 const job=pending(key)
 if(path==='/codex/queue-action'){
  const stale=blocked('任务状态已变化，请刷新原会话')
  if(!job||job.kind!=='queue'||job.sending||job.deviceId!==auth?.id||job.tag!==q.tag||
     job.id!==t.id||moved(t,job.projectId)||job.time>Date.now()-90000)return stale
  const data=await trackedTurns(t,job)
  const actual=await check(key)
  if(!allowed()||pending(key)!==job||!actual||moved(actual,t.projectId)||
     data.some(turn=>belongs(turn,job))||queueStatus(actual,job).queueAction!==q.action)return stale
  if(q.action==='open'){
   if(job.openedAt>Date.now()-30000)return blocked('已请求打开，请稍后再试')
   job.openedAt=Date.now()
   try{await openThread(t.id)}catch{return blocked('无法打开，请在 Mac 上查看原会话')}
   return {ok:true}
  }
  if(q.action!=='stop')return stale
  job.store.record(job.tag,{state:'error',phase:'unverified',note:'已停止跟踪。未取消或重发消息，仍可重新检查原会话。'})
  jobs.delete(key)
  return {ok:true}
 }
 if(path==='/progress'){
  const active=job&&job.tag===q.tag&&job.deviceId===auth?.id
  let data=[],recent
  if(active&&!job.approvals?.status()){
   recent=job.feed?.turn===job.turnId&&job.turnId?null:await latest(t).catch(()=>null)
   data=recent&&belongs(recent,job)?[recent]:await trackedTurns(t,job)
   await checkDesktop(t,job,data)
  }
  if(!allowed())return {state:'error',tools:[],note:'请重新打开会话'}
  const result=active&&pending(key)===job?progress(t,job,data,auth):auth?.store?.result(auth.id,key,q.tag,t.projectId)
  if(active&&result&&result.state!=='error'&&!moved(t,job.projectId)){
   const matches=data.filter(turn=>belongs(turn,job))
   const turn=matches.length===1?matches[0]:null
   if(job.turnId||turn?.items.filter(i=>i.type==='userMessage').length===1){
    Object.assign(result,liveView(job,turn))
    if(result.state==='done')delete result.draft
   }
  }
  if(!result)return {state:'error',tools:[],note:'请刷新原会话确认结果'}
  if(active&&job.kind==='queue'&&['queued','stalled','unmatched','sync'].includes(result.phase)){
   const other=auth.store?.overview?.(auth.id,key)?.other
   if(other){
    result.other={...other}
    if(other.state==='working'&&other.phase!=='sync'&&recent?.id===other.tag)result.other.step=liveView({},recent).steps.at(-1)
   }
  }
  if(result.state==='done'){
   const message={role:'assistant',text:result.answer}
   attachPreviews(t,[message])
   result.previews=message.previews
  }
  return result
 }
 if(path==='/codex/decision'){
  if(job&&job.tag===q.tag&&job.id===t.id&&!moved(t,job.projectId)&&job.approvals?.decide(q,auth))return {ok:true}
  return blocked('验证失败或请求已失效，请核对最新状态')
 }
 if(path!=='/send'||typeof q.text!=='string'||!q.text.trim()||q.text.length>1000)return blocked('无法发送这条消息')
 if(job)return blocked('上一条消息仍在处理，请刷新会话')
 if(q.extra!==undefined&&q.extra.indexOf(t.cwd)<0)return blocked('附件不属于此项目')
 let choice
 try{choice=await chosen(q)}catch{return blocked('所选模型暂不可用，消息没有发送，请重新选择','view')}
 if(pending(key))return blocked('上一条消息仍在处理，请刷新会话','busy')
 const text=q.text.trim()+(q.extra||''),tag=randomUUID(),payload='[AR-Codex:'+tag+']\n'+text
 const next={deviceId:auth?.id,tag,payloadHash:hash(payload),time:Date.now(),sending:true,task:auth?.task,store:auth?.store}
 jobs.set(key,next)
 try{
  // 会话换过项目时这里会报错并停下
  auth.store.mobileThread(t)
  next.rights=rightsOf(t)
  if(!next.rights&&choice){jobs.delete(key);return blocked('无法确认此会话原来的权限，不能更换模型，消息没有发送','busy')}
  if(next.rights){
   if(!await placed(t)||!allowed())throw Error()
   next.text=text
   next.choice=choice
   if(await startMobileTurn(t,next,allowed))return {ok:true,tag}
   // 桌面队列不能指定模型。选了模型又被占用时停下，不改用原模型发送。
   if(choice){jobs.delete(key);return blocked(occupiedNote+'，消息没有发送','busy')}
   // 只有明确被占用且尚未提交轮次才可排队，重新核对同一目标。
   const actual=await check(key)
   if(!actual||moved(actual,t.projectId)||!await placed(actual))throw Error()
  }
  if(!allowed())throw Error()
  checkpoint(t,next,'queue')
  await run(cli,['queue','--thread',t.id,'--message',payload],{cwd:t.cwd,timeout:15000})
  return {ok:true,tag}
 }catch{
  if(!next.tracked)jobs.delete(key)
  if(!next.asked&&next.kind!=='queue')return blocked((choice?'未能更换模型':'未能启动')+'，消息没有发送，请刷新后重试','view')
  return blocked('未确认是否排队，请在 Mac 查看后再试')
 }finally{next.sending=false}
}

// 创建请求按设备和一次性编号去重。项目路径只从本机列表解析。
const attempts=new Map()
async function destination(project,token){
 const matches=destinations(await pages('project/list',{})).filter(x=>x.project===project&&x.token===token)
 return matches.length===1?matches[0]:null
}
// 桌面侧栏在首次打开会话时同步项目分组。仅导航到刚创建的原会话，不附带消息。
async function showCreatedThread(id,target){
 const actual=(await catalog(id)).items.get(id)
 if(!actual||actual.cwd!==target.cwd||moved(actual,target.projectId))return
 await openThread(id)
}
async function openThread(id){
 await run('/usr/bin/open',['-g','-b','com.openai.codex','codex://threads/'+id],{timeout:5000})
}
function writer(job,target){
 let released=false
 const inbox=job.approvals=approvals(job)
 const client=connect((r,send)=>{
  if(timer&&!released)timer.refresh()
  capture(job,r)
  if(inbox.event(r,send))return true
  if(r.id!=null)job.unsupported=true
  if(r.method==='turn/completed'&&r.params?.threadId===job.id&&(!job.turnId||r.params.turn?.id===job.turnId)){
   job.terminal=r.params.turn?.status
   release(true)
  }
 },()=>inbox.close())
 const timer=setTimeout(release,30*60*1000).unref()
 function release(completed=false){
  if(released)return
  released=true
  inbox.close()
  clearTimeout(timer)
  if(!job.id)return client.stop()
  client.request('thread/unsubscribe',{threadId:job.id}).finally(client.stop).then(()=>{
   if(completed&&target)return showCreatedThread(job.id,target)
  }).catch(()=>{})
 }
 return {client,release}
}
// 恢复会话时 Codex 会丢掉原来的可写目录，并立刻改写本机记录，所以恢复前先读出、恢复后原样传回。
// 只认识常见的三种权限。读不到或有别的限制时返回空，不猜测，也不放宽。
const guarded=['.git','.agents','.codex','.aws']
export function sandboxOf(text,cwd){
 const s=JSON.parse(text),write=roots=>({type:'workspaceWrite',writableRoots:roots.filter(x=>x!==cwd),networkAccess:false,excludeTmpdirEnvVar:false,excludeSlashTmp:false})
 if(s.type==='disabled'||s.type==='danger-full-access')return {type:'dangerFullAccess'}
 if(s.type==='read-only')return {type:'readOnly',networkAccess:s.network_access===true}
 if(s.type==='workspace-write')return {...write(s.writable_roots??[]),networkAccess:s.network_access===true,
  excludeTmpdirEnvVar:s.exclude_tmpdir_env_var===true,excludeSlashTmp:s.exclude_slash_tmp===true}
 const files=s.file_system
 if(s.type!=='managed'||files?.type!=='restricted'||s.network!=='restricted'||Object.keys(files).length!==2)return null
 const special=[],roots=[],kept=[]
 for(const {path,access} of files.entries){
  if(path.type==='special')special.push(access+':'+path.value.kind)
  else if(path.type==='path'&&access==='write')roots.push(path.path)
  else if(path.type==='path'&&access==='read')kept.push(path.path)
  else return null
 }
 special.sort()
 if(special.join()==='read:root'&&!roots.length&&!kept.length)return {type:'readOnly',networkAccess:false}
 if(special.join()!=='read:root,write:slash_tmp,write:tmpdir'||!roots.includes(cwd)||
    !kept.every(p=>roots.some(r=>guarded.some(g=>p===join(r,g)))))return null
 return write([...new Set(roots)])
}
function rightsOf(t){
 let db
 try{
  const dir=join(homedir(),'.codex')
  const version=Math.max(...readdirSync(dir).map(x=>+(/^state_(\d+)\.sqlite$/.exec(x)?.[1]??-1)))
  db=new DatabaseSync(join(dir,'state_'+version+'.sqlite'),{readOnly:true})
  const row=db.prepare('SELECT cwd,approval_mode,sandbox_policy FROM threads WHERE id=?').get(t.id)
  if(row?.cwd!==t.cwd||!['untrusted','on-request','never'].includes(row.approval_mode))return null
  const sandboxPolicy=sandboxOf(row.sandbox_policy,t.cwd)
  return sandboxPolicy&&{approvalPolicy:row.approval_mode,sandboxPolicy}
 }catch{return null}
 finally{db?.close()}
}
async function startMobileTurn(t,job,allowed,first=false){
 const {client,release}=writer(job,first?t:null)
 try{
  const result=first?await client.request('thread/start',{cwd:t.cwd,projectId:t.projectId,ephemeral:false}):
   await client.request('thread/resume',{threadId:t.id,excludeTurns:true})
  // 先还原权限，后面核对不通过时会话也不会停在更严的设置上
  if(!first)await client.request('thread/settings/update',{threadId:t.id,...job.rights})
  const thread=result.thread
  job.projectId=t.projectId
  job.id=thread.id
  if(!/^[0-9a-f-]{36}$/i.test(thread.id)||thread.ephemeral||result.cwd!==t.cwd||thread.cwd!==t.cwd||
     (first?thread.projectId!==t.projectId:moved(thread,t.projectId))||(!first&&thread.id!==t.id)||thread.status.type!=='idle')throw Error('会话身份无法确认')
  if(!await placed(t)||!allowed())throw Error('授权或项目已变化')
  checkpoint(t,job,'direct')
  job.asked=true
  const {turn}=await client.request('turn/start',{threadId:thread.id,...job.rights,...job.choice,input:[{type:'text',text:job.text}],clientUserMessageId:job.tag})
  job.turnId=turn.id
  checkpoint(t,job,'direct')
  return true
 }catch(e){
  if(job.tracked&&!job.turnId){
   job.store.record(job.tag,{state:'error',note:'尚未确认启动，请刷新原会话核对，未重新投递'})
   job.tracked=false
  }
  release()
  if(!first&&!job.id&&e.occupied)return false
  throw e
 }
}
export async function createCodex(q,deviceId,allowed,task,store){
 if(!allowed())return blocked('请先在 Mac 开启允许发送')
 if(typeof q.text!=='string'||!q.text.trim()||q.text.length>1000||typeof q.requestId!=='string'||!/^[a-f0-9-]{36}$/.test(q.requestId))return blocked('请输入 1 至 1000 字')
 const request=deviceId+':'+q.requestId
 const fingerprint=hash(JSON.stringify([q.project,q.target,q.text,q.extra||'',q.model,q.effort]))
 const old=attempts.get(request)
 if(old)return old.fingerprint===fingerprint?old.result:blocked('请求内容已改变，请刷新核对')
 const result=(async()=>{
  const dest=await destination(q.project,q.target)
  if(!dest||!allowed())return blocked('项目或设备权限已变化，请返回项目刷新')
  const t={project:dest.project,cwd:dest.cwd,projectId:dest.id}
  if(q.extra!==undefined&&q.extra.indexOf(dest.cwd)<0)return blocked('附件不属于此项目，请重新上传')
  let choice
  try{choice=await chosen(q)}catch{return blocked('所选模型暂不可用，会话没有创建，请返回项目重新新建')}
  const job={deviceId,task,store,choice,created:true,sending:true,tag:randomUUID(),text:q.text.trim()+(q.extra||''),time:Date.now()}
  await startMobileTurn(t,job,allowed,true)
  const key=keyOf(t.cwd,job.id)
  job.sending=false
  jobs.set(key,job)
  current.set(key,{...t,id:job.id,key,created:Date.now()})
  return {ok:true,key,tag:job.tag,sid:job.id.slice(-8)}
 })().catch(()=>blocked('暂时无法确认创建结果。请先刷新项目查看，避免重复创建。'))
 attempts.set(request,{result,fingerprint})
 setTimeout(()=>attempts.delete(request),30*60*1000).unref()
 return result
}

// 设备页按需查询。与项目列表分开连接，额度接口超时不会中断会话读取。
let usageRequest,usageTime=0
export function codexUsage(){
 if(usageRequest&&Date.now()-usageTime<25000)return usageRequest
 usageTime=Date.now()
 usageRequest=(async()=>{
  const client=connect()
  try{
   const result=await client.request('account/rateLimits/read',{})
   const limits=result.rateLimitsByLimitId?.codex??result.rateLimits
   if(!limits||limits.limitId&&limits.limitId!=='codex')return null
   const at=Date.now()
   function windowFor(minutes){
    const w=[limits.primary,limits.secondary].find(x=>x?.windowDurationMins===minutes)
    if(!Number.isFinite(w?.usedPercent)||w.usedPercent<0||w.usedPercent>100)return null
    const reset=Number.isSafeInteger(w.resetsAt)&&w.resetsAt>0?w.resetsAt*1000:null
    if(reset&&reset<=at)return null
    return {used:w.usedPercent,reset}
   }
   return {at,five:windowFor(300),week:windowFor(10080)}
  }catch{return null}finally{client.stop()}
 })()
 return usageRequest
}
