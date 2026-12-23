// Antigravity 托管的扩展。应用只把本机接口凭证交给它，所以由它读会话步骤、投递消息。
// 只监听本人可访问的本机套接字，不落盘、不记录正文和凭证。会话是否可发送、谁能审批由 antigravity.mjs 核对。
// 审批只按手机上的作答转交，每次只放行一步，不改会话的授权设置。
import {createServer} from 'node:http'
import {createHash} from 'node:crypto'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {mkdirSync,rmSync,chmodSync} from 'node:fs'
import {homedir} from 'node:os'
import {join} from 'node:path'

const run=promisify(execFile),env=process.env
const raw=env.ANTIGRAVITY_LS_ADDRESS||'',address=new URL(/^https?:/.test(raw)?raw:'http://'+raw)
if(!['localhost','127.0.0.1','[::1]'].includes(address.hostname)||!env.ANTIGRAVITY_CSRF_TOKEN)throw Error('缺少本机接口')
const modelId=/^[a-z0-9][a-z0-9.-]{0,79}$/
const uuid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/

async function ask(method,body){
 const r=await fetch(new URL('/exa.language_server_pb.LanguageServerService/'+method,address),{
  method:'POST',redirect:'error',signal:AbortSignal.timeout(4000),body:JSON.stringify(body),
  headers:{'Content-Type':'application/json','Connect-Protocol-Version':'1','x-antigravity-csrf-token':env.ANTIGRAVITY_CSRF_TOKEN}
 })
 if(!r.ok)throw Error('接口返回 '+r.status)
 return r.json()
}
// 只读查询，等同设置页的刷新按钮。应用自己有缓存，所以要求取最新值。
async function quota(){
 const {response}=await ask('RetrieveUserQuotaSummary',{forceRefresh:true})
 if(!Array.isArray(response?.groups))throw Error('接口格式已变化')
 return response.groups.flatMap(g=>(g.buckets||[]).map(b=>({id:b.bucketId,remaining:b.remainingFraction,reset:b.resetTime})))
}
async function rawSteps(id){
 const {steps=[]}=await ask('GetCascadeTrajectorySteps',{cascadeId:id})
 if(!Array.isArray(steps))throw Error('接口格式已变化')
 return steps
}
const steps=async id=>(await rawSteps(id)).map(slim)
// 只读查询可选模型。停用（需付费）的不交出。
async function models(){
 const {clientModelConfigs:list,groupedModels:groups,defaultOverrideModelConfig:base}=await ask('GetCascadeModelConfigData',{})
 if(!Array.isArray(list))throw Error('接口格式已变化')
 return {
  base:base?.modelOrAlias?.model,
  models:list.filter(m=>!m.disabled&&modelId.test(m.modelId)).map(m=>({id:m.modelId,name:m.label,ref:m.modelOrAlias?.model})),
  groups:Object.entries(groups||{}).map(([id,g])=>({id,name:g.displayName,levels:(g.supportedThinkingLevels||[]).map(l=>l.thinkingSuffix)}))
 }
}
const short=s=>String(s||'').replace(/^CORTEX_STEP_(TYPE|STATUS)_/,'')
// 只交出手机需要的公开文字、工具名称和待确认事项。思考过程、工具输出和配置留在应用内。
function slim(s,i){
 const m=s.metadata||{},p=s.plannerResponse
 return {
  index:m.sourceTrajectoryStepInfo?.stepIndex??i,type:short(s.type),status:short(s.status),at:m.createdAt,end:m.completedAt,turn:m.executionId,
  user:s.type==='CORTEX_STEP_TYPE_USER_INPUT'&&m.source==='CORTEX_STEP_SOURCE_USER_EXPLICIT'?s.userInput?.userResponse??'':undefined,
  text:p?p.response||'':undefined,calls:p?.toolCalls?.length||undefined,tool:m.toolCall?.name,model:p?m.generatorModel:undefined,
  ask:s.requestedInteraction?request(s):undefined
 }
}
// 待确认事项。key 对应这一步的全部内容，作答时须一致；内容太长或类型不认识时不给 key，只能在 Mac 上处理。
function request(s){
 const {permission:p,askQuestion:q}=s.requestedInteraction,at=s.metadata?.sourceTrajectoryStepInfo,args=s.metadata?.toolCall?.argumentsJson||''
 const out={permission:!!p,target:String(p?.resource?.target||'')}
 if(p){
  // 参数读不懂时不给 key，避免让人批准看不到的内容
  let detail=null
  try{detail=args?JSON.parse(args):{}}catch{}
  Object.assign(out,{action:String(p.resource?.action||''),reason:String(p.reason||p.actionDescription||''),
   // 目标之外的参数也要给人看，例如将写入的内容
   detail:detail&&Object.entries(detail).filter(([k,v])=>!['toolSummary','WaitMsBeforeAsync'].includes(k)&&v!==out.target&&v!==false).map(([k,v])=>[k,typeof v==='string'?v:JSON.stringify(v)])})
 }else if(q)out.questions=(q.questions||[]).map(x=>({question:String(x.question||''),multi:!!x.isMultiSelect,options:(x.options||[]).map(o=>({id:String(o.id),label:String(o.text||'')}))}))
 const known=p?out.target&&out.detail:out.questions?.length&&out.questions.every(x=>x.question&&x.options.length&&x.options.every(o=>o.label))
 if(known&&at?.trajectoryId&&Number.isInteger(at.stepIndex)&&JSON.stringify(out).length<48000)
  out.key=createHash('sha256').update(JSON.stringify([at.trajectoryId,at.stepIndex,s.requestedInteraction,args])).digest('hex').slice(0,32)
 else{out.target=out.target.slice(0,300);delete out.detail;delete out.questions}
 return out
}
// 作答前重新读取，步骤已处理或内容变了就不提交。
async function decide(id,key,{allow,picks}){
 const s=(await rawSteps(id)).find(s=>s.status==='CORTEX_STEP_STATUS_WAITING'&&s.requestedInteraction&&request(s).key===key)
 if(!s)throw Error('这一步已处理或内容已变化')
 const {trajectoryId,stepIndex}=s.metadata.sourceTrajectoryStepInfo,q=s.requestedInteraction.askQuestion
 const answer=!q?{permission:{allow:allow===true,scope:'PERMISSION_SCOPE_ONCE'}}:
  {askQuestion:picks?{responses:q.questions.map((x,i)=>({...x,selectedOptionIds:picks[i]}))}:{cancelled:true}}
 await ask('HandleCascadeUserInteraction',{cascadeId:id,interaction:{trajectoryId,stepIndex,...answer}})
}
// 走桌面端新建会话的接口，授权方式随用户在应用里的设置。自带的 new-conversation 命令会让会话不经询问直接执行，不能用。
async function create(project){
 const r=await ask('StartCascade',{source:'CORTEX_TRAJECTORY_SOURCE_CASCADE_CLIENT',trajectoryType:'CORTEX_TRAJECTORY_TYPE_CASCADE',
  projectEnvConfig:{projectId:project,defaultProjectEnvironment:{}}})
 if(!uuid.test(r.cascadeId)||!Array.isArray(r.workspaceUris))throw Error('接口格式已变化')
 return {id:r.cascadeId,uris:r.workspaceUris}
}
async function deliver(id,text,model){
 const exe=env.ANTIGRAVITY_AGENTAPI_EXE
 await run(exe||'agentapi',[...(exe?['agentapi']:[]),'send-message','--as-user',...(model?['--model='+model]:[]),id,text],{timeout:20000})
}
const dir=join(homedir(),'.agent-remote'),socket=join(dir,'antigravity.sock')
const server=createServer(async(req,res)=>{
 const reply=(code,body)=>res.writeHead(code,{'Content-Type':'application/json'}).end(JSON.stringify(body))
 try{
  if(req.url==='/health')return reply(200,{ok:true,version:2})
  let body=''
  for await(const part of req){body+=part;if(body.length>65536)return reply(413,{})}
  if(req.method==='POST'&&req.url==='/quota')return reply(200,{buckets:await quota()})
  if(req.method==='POST'&&req.url==='/models')return reply(200,await models())
  const {id,text,model,key,allow,picks}=JSON.parse(body)
  if(req.method!=='POST'||!uuid.test(id))return reply(400,{})
  if(req.url==='/create')return reply(200,await create(id))
  if(req.url==='/decide'&&/^[a-f0-9]{32}$/.test(key)){await decide(id,key,{allow,picks});return reply(200,{ok:true})}
  if(req.url==='/steps')return reply(200,{steps:await steps(id)})
  if(req.url==='/send'&&typeof text==='string'&&text.trim()&&!text.startsWith('-')&&(model===undefined||modelId.test(model))){await deliver(id,text,model);return reply(200,{ok:true})}
  reply(404,{})
 }catch(e){reply(502,{error:String(e.message).slice(0,80)})}
})
mkdirSync(dir,{recursive:true,mode:0o700})
rmSync(socket,{force:true})
process.umask(0o177)
server.listen(socket,()=>chmodSync(socket,0o600))
for(const s of ['SIGTERM','SIGINT'])process.on(s,()=>{server.close();rmSync(socket,{force:true});process.exit(0)})
