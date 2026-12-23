import {claudeBlock} from './live-progress.mjs'
// 接续已有 Desktop 会话：判定能否投递、投递一条纯文字、按请求编号读回回答。
// 任何目标信息对不上都抛错停止，不改投其他会话。
import {randomUUID,createHash} from 'node:crypto'
import {createServer} from 'node:http'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {chmodSync,realpathSync,readFileSync,mkdtempSync,mkdirSync,writeFileSync,rmSync,statSync,openSync,readSync,closeSync} from 'node:fs'
import {homedir} from 'node:os'
import {join,relative,isAbsolute,sep} from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'

const run=promisify(execFile)
const home=homedir()
const PLUGIN='ar-remote',INPUT='ar-input'
const digest=s=>createHash('sha256').update(s).digest('hex')
// 会话内插件（claude-input/）核实后，以用户本人的输入提交的消息
export const asUser=r=>r.type==='user'&&!r.isMeta&&r.origin?.kind==='plugin'&&r.origin.name===INPUT&&r.origin.asUser===true
export const recordFile=t=>join(home,'.claude/projects',t.cwd.replace(/[^a-zA-Z0-9]/g,'-'),t.sid+'.jsonl')

async function agents(){
 const {stdout}=await run('claude',['agents','--json'],{timeout:8000,maxBuffer:4*1024*1024})
 const all=JSON.parse(stdout)
 if(!Array.isArray(all))throw Error('无法读取运行状态')
 return all
}
// 返回 {mode, pid, startedAt}。mode: direct 可直接续聊 / busy Mac 正在处理 / wake 需在 Mac 唤醒 / view 仅可查看
export async function classify(t){
 if(!t?.exists)return {mode:'view',reason:'目录失效'}
 let live
 try{live=await agents()}catch{return {mode:'view',reason:'无法读取运行状态'}}
 const matched=live.filter(a=>a.sessionId===t.sid)
 if(!matched.length)return {mode:'wake',reason:'会话未运行，需在 Mac 打开'}
 const a=matched[0]
 if(matched.length!==1||a.cwd!==t.cwd||!Number.isInteger(a.pid))return {mode:'view',reason:'运行记录不唯一或目录不符'}
 let m
 try{
  m=JSON.parse(readFileSync(join(home,'.claude/sessions',a.pid+'.json'),'utf8'))
  process.kill(a.pid,0)
 }catch{return {mode:'view',reason:'进程信息不可读'}}
 if(m.pid!==a.pid||m.sessionId!==t.sid||m.hostSessionId!==t.host||m.cwd!==t.cwd||
    m.entrypoint!=='claude-desktop'||m.startedAt!==a.startedAt)return {mode:'view',reason:'进程与会话不符'}
 if(a.status==='idle'&&m.status==='idle')return {mode:'direct',pid:a.pid,startedAt:a.startedAt}
 if(a.status==='waiting')return {mode:'busy',waiting:true,pid:a.pid,
  reason:a.waitingFor==='permission prompt'?'等待你在 Mac 上授权':/question|user input/i.test(a.waitingFor||'')?'等待你在 Mac 上回答':'等待你在 Mac 上确认'}
 return {mode:'busy',reason:'正在执行',pid:a.pid}
}
// 唤醒只打开指定的 Desktop 会话，不附带文字，不用 last 回退。
export async function wake(t,stillAllowed){
 const fail=reason=>({ok:false,reason})
 const changed=()=>fail('权限或目标会话已变化，请刷新')
 const ready=await classify(t)
 if(!stillAllowed())return changed()
 if(ready.mode==='direct')return {ok:true}
 if(ready.mode!=='wake')return fail(ready.reason)
 if(!/^local_[0-9a-f-]{36}$/i.test(t.host))return changed()
 try{await run('/usr/bin/pgrep',['-x','Claude'],{timeout:1500})}
 catch{return fail('请先在 Mac 打开 Claude Desktop')}
 if(!stillAllowed())return changed()
 await run('/usr/bin/open',['-g','-b','com.anthropic.claudefordesktop','claude://code/continue?session='+t.host],{timeout:4000})
 const deadline=Date.now()+15000
 while(Date.now()<deadline){
  await delay(650)
  const state=await classify(t)
  if(!stillAllowed())return changed()
  if(state.mode==='direct')return {ok:true}
  if(state.mode==='view'||state.waiting)return fail(state.reason)
 }
 return fail('尚未确认会话空闲，请刷新查看')
}
// 每条消息单独开一个只用一次的核实口。会话内的插件凭编号和会话号来取原文，取走即关。
async function ticket(t,text,tag){
 const dir=join(home,'.agent-remote','claude-input'),path=join(dir,tag+'.sock')
 let taken,open=true
 const claimed=new Promise(ok=>{taken=ok})
 const server=createServer(async(req,res)=>{
  const reply=(code,body)=>res.writeHead(code,{'Content-Type':'application/json',Connection:'close'}).end(JSON.stringify(body))
  try{
   let body=''
   for await(const part of req){body+=part;if(body.length>1000)return reply(413,{})}
   if(!open||req.method!=='POST'||req.url!=='/'+tag||JSON.parse(body).sid!==t.sid)return reply(403,{})
   open=false
   res.once('finish',()=>taken(true))
   reply(200,{text})
  }catch{reply(400,{})}
 })
 const close=()=>{open=false;server.close();server.closeAllConnections();rmSync(path,{force:true})}
 try{
  mkdirSync(dir,{recursive:true,mode:0o700});chmodSync(dir,0o700)
  await new Promise((ok,no)=>server.once('error',no).listen(path,ok))
  chmodSync(path,0o600)
 }catch{close();return {close,claimed:async()=>false}}
 return {close,claimed:()=>Promise.race([claimed,delay(1500,false)])}
}
// 用临时插件发送；发送端不连模型，插件失效时命令直接失败，不会把正文交给模型。
// 返回 true 表示会话内的插件已取走原文，会以用户本人的输入提交；否则显示为别的会话转来。
async function deliver(t,text,tag){
 const dir=mkdtempSync('/tmp/ar-send-'),check=await ticket(t,text,tag)
 try{
  mkdirSync(dir+'/.claude-plugin');mkdirSync(dir+'/hooks')
  writeFileSync(dir+'/.claude-plugin/plugin.json',JSON.stringify({name:PLUGIN}))
  writeFileSync(dir+'/hooks/hooks.json','{"modules":["./register.js"]}')
  const payload=JSON.stringify({to:{sessionId:t.sid},text:'['+tag+'] 用户本人经 Agent Remote 从手机发来的消息。\n'+text})
  writeFileSync(dir+'/hooks/register.js',`export function register(on){
   on('session.start',async($,e,next)=>{await $.command.register({name:'arsend',description:'send'});return next(e)})
   on('command.run',{command:'arsend'},async($)=>{
    const r=await $.session.send(${payload})
    return {text:r.isDelivered?'queued-${tag}':'failed',isTextDisplayOnly:true}
   })
  }`)
  const sending=run('claude',['-p','/arsend','--tools','SendMessage','--strict-mcp-config','--plugin-dir',dir,
   '--no-session-persistence','--setting-sources','','--settings','{"env":{"ANTHROPIC_BASE_URL":"http://127.0.0.1:1"}}'],
   {cwd:dir,timeout:15000,env:{...process.env,ANTHROPIC_BASE_URL:'http://127.0.0.1:1',DISABLE_AUTOUPDATER:'1'}})
  sending.child.stdin.end()
  const {stdout}=await sending
  if(!stdout.includes('queued-'+tag))throw Error('未投递成功')
  return await check.claimed()
 }finally{check.close();rmSync(dir,{recursive:true,force:true})}
}
// 工具调用的一行摘要，只给已配对的手机看
// 仅用于读回记录。投递和运行进程仍须精确匹配原目录和会话。
export function recordScope(t){
 const dirs=new Map([[t.cwd,true]])
 const child=(root,path)=>{
  const rel=relative(root,path)
  return !!rel&&!isAbsolute(rel)&&rel!=='..'&&!rel.startsWith('..'+sep)
 }
 return r=>{
  if(r.sessionId!==t.sid||r.isSidechain||typeof r.cwd!=='string'||!isAbsolute(r.cwd))return false
  if(!dirs.has(r.cwd)){
   let ok=false
   try{ok=child(t.cwd,r.cwd)&&child(realpathSync(t.cwd),realpathSync(r.cwd))}catch{}
   dirs.set(r.cwd,ok)
  }
  return dirs.get(r.cwd)
 }
}
// 只认本次手机消息的后代。自动压缩会断开普通父链，须核对逻辑父节点和同轮摘要。
function read(t,offset,tag,sum){
 const file=recordFile(t),size=statSync(file).size-offset
 if(size<0||size>8000000)throw Error('记录异常')
 const fd=openSync(file,'r'),buf=Buffer.alloc(size)
 let n
 try{n=readSync(fd,buf,0,size,offset)}finally{closeSync(fd)}
 const rows=buf.subarray(0,n).toString().split('\n').slice(0,-1).filter(Boolean).map(l=>JSON.parse(l))
 const inScope=recordScope(t)
 const isInput=r=>r.type==='user'&&!(Array.isArray(r.message?.content)&&r.message.content.length&&r.message.content.every(b=>b.type==='tool_result'))
 // 会话刚唤醒时，Desktop 会先记一条同步模型的本地命令，不算其他人的消息
 const local=r=>typeof r.message?.content==='string'&&/^<(local-command-caveat|command-name|local-command-stdout)>/.test(r.message.content)
 const at=rows.findIndex(r=>isInput(r)&&!local(r))
 if(at<0)return {started:false,tools:[],answer:'',done:false}
 const u=rows[at]
 const prompt=typeof u.promptId==='string'&&u.promptId?u.promptId:null
 const content=typeof u.message?.content==='string'?u.message.content:''
 // Claude 可能已进入项目的子文件夹，范围由 inScope 核对
 if(!u.uuid||!inScope(u)||!(asUser(u)?digest(content)===sum:content.includes('from-plugin="'+PLUGIN+'">\n['+tag+']')))
  throw Error('出现其他消息或归属不明')
 // false 表示父链已验证，true 表示经过压缩节点但尚未看到同轮摘要。
 const pendingSummary=new Map([[u.uuid,false]])
 const tools=[],steps=[],texts=[]
 let done=false,issue
 for(const r of rows.slice(at+1)){
  const boundary=r.type==='system'&&r.subtype==='compact_boundary'&&r.parentUuid==null
  const parent=boundary?r.logicalParentUuid:r.parentUuid
  const linked=!!r.uuid&&pendingSummary.has(parent)&&inScope(r)
  let waiting=boundary||pendingSummary.get(parent)
  if(isInput(r)){
   if(done)break
   const same=linked&&prompt&&r.promptId===prompt&&(!r.turnPromptId||r.turnPromptId===prompt)
   if(same&&waiting&&r.isCompactSummary===true&&r.isVisibleInTranscriptOnly===true)waiting=false
   else if(!(same&&r.isMeta===true&&r.turnCompanion===true))
    throw Error('回答完成前出现其他消息，无法确认归属，请在 Mac 查看')
  }
  if(linked){
   if(pendingSummary.has(r.uuid))throw Error('回答链不匹配')
   pendingSummary.set(r.uuid,waiting)
  }
  if(r.type!=='assistant')continue
  if(!linked||waiting)throw Error('回答链不匹配')
  // 只认同一链上的结构化终止信号，正文中提到“失败”不作为依据。
  issue=r.isApiErrorMessage===true||r.message.stop_reason==='error'?'failed':
   r.message.stop_reason==='interrupted'?'interrupted':null
  if(issue)continue
  if(!r.isMeta)for(const b of r.message.content)if(b.type==='tool_use'||r.message.stop_reason!=='end_turn')claudeBlock({tools,steps},b)
  if(r.message.stop_reason==='end_turn'){done=true;for(const b of r.message.content)if(b.type==='text')texts.push(b.text)}
 }
 if(issue&&!done)return {started:true,tools,steps,issue,done:false,answer:''}
 return {started:true,tools,steps,answer:texts.join('\n'),done:done&&texts.length>0}
}
// 手动核对只读同一记录两次，不启动或唤醒会话。
export async function recheckClaude(c){
 const first=read(c.t,c.offset,c.tag,c.sum)
 if(!first.done)return null
 await delay(500)
 const second=read(c.t,c.offset,c.tag,c.sum)
 return second.done&&second.answer===first.answer?first.answer:null
}
// 投递一条消息，返回任务；之后用 progress 查进度。同一会话同时只允许一个未完成任务。
const active=new Map()
export async function start(t,text,stillAllowed,onPrepared){
 if(typeof text!=='string'||!text.trim()||text.length>3000)throw Error('消息为空或过长')
 const old=active.get(t.sid)
 if(old&&!old.final)throw Object.assign(Error('上一条还在处理'),{mode:'busy'})
 const before=await classify(t)
 if(before.mode!=='direct')throw Object.assign(Error(before.reason),{mode:before.mode})
 if(stillAllowed&&!stillAllowed())throw Object.assign(Error('设备授权或会话已变化，请刷新后重试'),{mode:'view'})
 if(active.get(t.sid)&&!active.get(t.sid).final)throw Object.assign(Error('上一条还在处理'),{mode:'busy'})
 const job={tag:'AR-'+randomUUID().slice(0,8),sum:digest(text.trim()),t,pid:before.pid,offset:statSync(recordFile(t)).size,at:Date.now(),last:null,final:null}
 onPrepared?.(job)
 active.set(t.sid,job)
 try{job.asUser=await deliver(t,text.trim(),job.tag)}catch(e){active.delete(t.sid);throw e}
 return job
}
// 进度：{state:'working'|'waiting'|'done'|'error', tools, answer, note}
export async function progress(job,{timeout=20*60000,recheck=false}={}){
 if(job.final)return job.final
 const finish=r=>{job.final={...r,ms:Date.now()-job.at};return job.final}
 let r
 try{r=read(job.t,job.offset,job.tag,job.sum)}catch(e){
  if(recheck&&['ENOENT','EBUSY','EAGAIN'].includes(e.code)&&Date.now()-job.at<timeout)
   return {state:'waiting',phase:'sync',tools:[],note:'暂时无法读取原记录，正在重新核对'}
  return finish({state:'error',tools:job.last?.tools||[],answer:'',note:e.message})
 }
 if(r.issue){
  if(job.last?.issue===r.issue)return finish({state:'error',phase:r.issue,tools:r.tools,steps:r.steps,answer:'',
   note:r.issue==='failed'?'Claude 报告本轮执行失败，请查看原会话':'Claude 已停止本轮任务'})
  job.last=r
  return {state:'working',phase:'sync',tools:r.tools,steps:r.steps,note:'正在核对任务结果'}
 }
 // 回答已结束且两次读取一致即完成，不必等会话空闲（之后可能在处理别的消息）
 if(r.done&&job.last?.done&&job.last.answer===r.answer)return finish({state:'done',tools:r.tools,steps:r.steps,answer:r.answer})
 job.last=r
 if(r.done)return {state:'working',tools:r.tools,steps:r.steps,answer:'',note:'正在整理回答'}
 if(Date.now()-job.at>timeout)return finish({state:'error',tools:r.tools,steps:r.steps,answer:'',note:'等待超时，请在 Mac 查看'})
 const now=await classify(job.t)
 if(recheck&&['无法读取运行状态','进程信息不可读'].includes(now.reason))
  return {state:'waiting',phase:'sync',tools:r.tools,steps:r.steps,note:'等待 Claude 恢复连接，仍在核对本次记录'}
 if(now.pid!==job.pid)return finish({state:'error',tools:r.tools,steps:r.steps,answer:'',note:'会话进程已变化，请在 Mac 查看'})
 if(now.mode==='view'||now.mode==='wake')return finish({state:'error',tools:r.tools,steps:r.steps,answer:'',note:'会话已不可用，请在 Mac 查看'})
 if(now.mode==='busy'&&now.waiting)return {state:'waiting',tools:r.tools,steps:r.steps,answer:'',note:now.reason}
 if(job.asUser&&!r.started&&now.mode==='direct'&&Date.now()-job.at>30000)
  return finish({state:'error',tools:[],answer:'',note:'消息已送到但没有开始处理，请刷新原会话核对，未重新发送'})
 return {state:'working',phase:r.started?'working':'sent',tools:r.tools,steps:r.steps,answer:'',note:r.started?'':'已送达，等待会话开始处理'}
}
// 测试用：投递并等到结束
export async function resume(t,text,{timeout=120000}={}){
 const job=await start(t,text)
 for(;;){
  await delay(800)
  const p=await progress(job,{timeout})
  if(p.state==='done')return {tag:job.tag,answer:p.answer,tools:p.tools,ms:p.ms}
  if(p.state==='error')throw Error(p.note)
 }
}
