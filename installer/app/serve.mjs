// 常驻服务：一次配对、长期有效的手机访问。启动：node local.mjs --serve --origin=https://<固定域名>
// 手机端口 8765 只监听本机，由 Tailscale Funnel 转发；Mac 管理页 8766 只允许本机访问。
// 设备记录保存在 ~/.agent-remote/devices.json（仅本人可读写）。每次打开须 Face ID（通行密钥）解锁。
import {readingAsset} from './reading-assets.mjs'
import {createServer} from 'node:http'
import {createECDH,randomBytes,randomInt,webcrypto,createHash,verify as verifySig} from 'node:crypto'
import {readFileSync,writeFileSync,mkdirSync,renameSync,chmodSync} from 'node:fs'
import {homedir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {execFile,spawn} from 'node:child_process'
import {createInterface} from 'node:readline'
import {tunnelCheck,streamProgress} from './network.mjs'
import {desktopMonitor} from './desktop-tasks.mjs'
import {taskStore,trackingLimit} from './tasks.mjs'
import {desktopProgress,codexSources,codexInstalled,recheckCodex,pollCodex,restoreCodex,codexUsage,codexList,codexRequest,codexModels,createCodex,revokeCodex,codexFolder} from './codex.mjs'
import {createAntigravity,isAntigravity,isAntigravityProject} from './antigravity.mjs'
import {recheckClaude,classify,start,progress,wake} from './resume.mjs'
import {receive,attach,UPLOAD_BODY} from './uploads.mjs'
import {outboxList,outboxChunk} from './outbox.mjs'
import {withText} from './i18n.mjs'
import {openChoices} from './choices.mjs'

// Claude Desktop 仅保存采样比例和时间。只读最新记录，不混合多个组织的用量。
export function claudeUsage(){
 try{
  const file=join(homedir(),'Library','Application Support','Claude','plan-usage-history.json')
  const {version,samples}=JSON.parse(readFileSync(file,'utf8'))
  if(version!==2||!Array.isArray(samples)||new Set(samples.map(x=>x.org)).size!==1)return null
  const {t:at,u}=samples.at(-1)
  if(!Number.isSafeInteger(at)||at<=0||at>Date.now())return null
  const windowFor=(used,ms)=>Date.now()-at<ms&&Number.isFinite(used)&&used>=0&&used<=100?{used}:null
  return {at,five:windowFor(u.fh,5*3600000),week:windowFor(u.sd,7*86400000)}
 }catch{return null}
}

const PHONE_PORT=Number(process.env.AR_PORT)||8765,ADMIN_PORT=PHONE_PORT+1
const dir=join(homedir(),'.agent-remote'),store=join(dir,'devices.json')
const hex=n=>randomBytes(n).toString('hex')
const b64url=buf=>Buffer.from(buf).toString('base64url')
const sha256=buf=>createHash('sha256').update(buf).digest()
const importKey=h=>webcrypto.subtle.importKey('raw',Buffer.from(h,'hex'),'AES-GCM',false,['encrypt','decrypt'])
const send=(res,data,status=200,type='application/json')=>{
 if(!res.destroyed)res.writeHead(status,{'Content-Type':type}).end(type==='application/json'?JSON.stringify(data):data)
}
function protect(res){
 res.setHeader('Cache-Control','no-store')
 res.setHeader('Referrer-Policy','no-referrer')
 res.setHeader('X-Content-Type-Options','nosniff')
 res.setHeader('X-Robots-Tag','noindex')
 res.setHeader('Content-Security-Policy',"default-src 'none'; img-src data: 'self'; manifest-src 'self'; style-src 'unsafe-inline'; script-src 'unsafe-inline' 'self'; worker-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'")
}
async function body(req){
 let raw=''
 for await(const part of req){raw+=part;if(raw.length>12000)throw Error('too large')}
 return JSON.parse(raw)
}
// 上传直接传密文二进制，设备和 IV 放在请求头，省去两次 base64 的约 1.8 倍体积。
async function binary(req){
 const parts=[];let size=0
 for await(const part of req){size+=part.length;if(size>UPLOAD_BODY)throw Error('too large');parts.push(part)}
 return {device:req.headers['x-ar-device'],iv:req.headers['x-ar-iv'],box:Buffer.concat(parts)}
}
function load(){
 try{return JSON.parse(readFileSync(store,'utf8'))}catch{return {devices:[]}}
}
function save(db){
 mkdirSync(dir,{recursive:true,mode:0o700});chmodSync(dir,0o700)
 const tmp=store+'.tmp'
 writeFileSync(tmp,JSON.stringify(db,null,1),{mode:0o600})
 renameSync(tmp,store)
}
// 校验 Face ID 断言：签名、挑战、来源、域名哈希、用户在场且已验证
// 返回 'ok' 或失败原因；challenges 为该设备仍有效的挑战码列表
export function checkAssertion(dev,challenges,a,origin,rpId){
 const client=Buffer.from(a.clientDataJSON,'base64'),auth=Buffer.from(a.authenticatorData,'base64'),sig=Buffer.from(a.signature,'base64')
 const c=JSON.parse(client.toString())
 if(c.type!=='webauthn.get')return 'type'
 if(!challenges.some(x=>b64url(x)===c.challenge))return 'challenge'
 if(c.origin!==origin)return 'origin:'+String(c.origin).slice(0,60)
 if(auth.length<37||!auth.subarray(0,32).equals(sha256(rpId)))return 'rpid'
 if((auth[32]&5)!==5)return 'flags:'+auth[32]
 return verifySig('sha256',Buffer.concat([auth,sha256(client)]),{key:Buffer.from(dev.passkey.publicKey,'base64'),format:'der',type:'spki'},sig)?'ok':'signature'
}
// tunnel='lhr' 时由服务自建 localhost.run 通道，网址可能变化；设备与 Face ID 绑定网址，变化后须在 Mac 重新添加
// tunnel='ngrok' 时用 origin 指定的 ngrok 固定域名，网址不变
export function startServe({list,index,messages,html,origin='',tunnel='',noPasskey=false}){
 let rpId=origin?new URL(origin).hostname:''
 if(noPasskey&&(tunnel||rpId!=='localhost'))throw Error('--no-passkey 仅限本机测试')
 // 图标直接写进页面：ngrok 免费版会对单独的图标请求返回提示网页，手机取不到图片
 const appIcon='data:image/png;base64,'+readFileSync(new URL('./pwa/ar-180.png',import.meta.url)).toString('base64')
 html=html.replace('// PHONE_CLIENT',()=>readFileSync(new URL('serve-client.js',import.meta.url),'utf8').replace('__NO_PASSKEY__',String(noPasskey)))
  .replace('<meta name="theme-color" content="#f5f6fa">','<meta name="theme-color" content="#f5f6fa"><meta name="apple-mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-title" content="Agent Remote"><meta name="apple-mobile-web-app-status-bar-style" content="default"><meta name="mobile-web-app-capable" content="yes"><link rel="manifest" href="/app.webmanifest"><link rel="apple-touch-icon" sizes="180x180" href="'+appIcon+'"><link rel="icon" href="'+appIcon+'">')
  .replace(/<title>[^<]*<\/title>/,'<title>Agent Remote</title>')
  .replace("SCOPE='local'","SCOPE='remote'")
 const admin=withText(readFileSync(new URL('devices.html',import.meta.url),'utf8'))
 let db=load(),invite=null,pending=null,qr=''
 const sessions=new Map(),challenges=new Map(),nonces=new Map()
 const tasks=taskStore(dir)
 let traffic
 if(tunnel==='ngrok'&&origin){
  try{traffic=tasks.ngrok(origin)}catch{console.warn('ngrok 用量统计暂不可用')}
 }
 function trafficStatus(d){
  if(tunnel!=='ngrok')return
  try{return {...traffic.snapshot(),canEdit:device(d.id)?.send===true}}catch{return {unavailable:true}}
 }
 const observeDesktop=desktopMonitor(tasks)
 const antigravity=createAntigravity()
 const antigravityList=()=>antigravity.list().catch(()=>null)
 let scanning
 function scanDesktop(){
  if(scanning)return scanning
  scanning=(async()=>{
   const [result,codex,agy]=await Promise.all([list(),codexList().catch(()=>null),antigravityList()])
   const targets=[...result.rows.filter(t=>t.exists&&!t.ambiguous),...(codex?codexSources():[])]
   await observeDesktop(targets)
   if(agy)await antigravity.observe(tasks)
   return new Set([...targets,...(agy?.rows||[])].map(t=>t.key))
  })().finally(()=>{scanning=null})
  return scanning
 }
 async function monitorDesktop(){
  try{if(db.devices.some(d=>d.send))await scanDesktop()}catch{log('桌面任务稍后重新检查')}
  finally{setTimeout(monitorDesktop,30000).unref()}
 }
 setTimeout(monitorDesktop,1500).unref()
 const jobs=new Map(),sending=new Set()
 for(const c of tasks.active()){
  if(c.agent==='codex')restoreCodex(c,tasks)
  else if(c.agent==='antigravity')antigravity.restore(c,tasks)
  else jobs.set(c.key,{tag:c.tag,t:c.t,pid:c.pid,offset:c.offset,sum:c.sum,at:c.time,deviceId:c.deviceId})
 }
 // 已登记设备；配对中的手机在 Mac 批准前作为临时设备，只能查询状态
 const transfers=new Map()
 let uploading=0,lastUpload=0
 const ownerOf=id=>db.devices.find(d=>d.home?.id===id||d.browser?.id===id)
 const device=id=>{
  if(typeof id!=='string')return null
  const parent=ownerOf(id)
  if(parent)return {...parent,...(parent.home?.id===id?parent.home:parent.browser)}
  return db.devices.find(d=>d.id===id)||(pending&&pending.id===id?{id,key:pending.client,state:'pending',code:pending.code}:null)
 }
 // 只从 Desktop 当前索引按完整 key 取目标，手机不能指定目录或会话 ID。
 const writable=(t,d)=>d?.send===true&&!!t?.exists&&!t.ambiguous&&!!t.host&&!!t.sid&&!!t.cwd
 const session=(d,token)=>{
  const s=sessions.get(d.id)
  if(!s||s.token!==token||Date.now()>s.until||Date.now()-s.seen>30*60000)return false
  s.seen=Date.now();return true
 }
 const log=(...a)=>console.log(new Date().toLocaleTimeString('zh-CN',{hour12:false}),...a)

 // 手机轮询和后台共用同一次 Claude 检查，避免把并发读取当作两次确认。
 function inspectClaude(job){
  if(job.checking)return job.checking
  job.checking=(async()=>{
   const t=index().items.get(job.t.key)
   if(!t?.exists||t.ambiguous||t.host!==job.t.host||t.sid!==job.t.sid||t.cwd!==job.t.cwd||t.dir!==job.t.dir){
    if(Date.now()-job.at<trackingLimit)return {state:'waiting',tools:[],note:'等待核对原会话'}
    job.final={state:'error',tools:[],note:'会话已不可用'}
   }
   const result=await progress(job,{timeout:trackingLimit,recheck:true})
   tasks.record(job.tag,result)
   if(job.final&&jobs.get(job.t.key)===job)jobs.delete(job.t.key)
   return result
  })().finally(()=>{job.checking=null})
  return job.checking
 }
 async function monitor(){
  try{
   for(const c of tasks.active()){
    try{
     if(c.agent==='codex')await pollCodex(c)
     else if(c.agent==='antigravity')await antigravity.poll(c,tasks)
     else{
      const job=jobs.get(c.key)
      if(job?.tag===c.tag&&!sending.has(c.key))await inspectClaude(job)
     }
    }catch{log('任务状态暂不可用，稍后核对')}
   }
  }catch{log('读取任务记录失败')}
  finally{setTimeout(monitor,8000).unref()}
 }
 setTimeout(monitor,1000).unref()

 const assets=new Map(['app.webmanifest','ar-worker.js','ar-180.png','ar-192.png','ar-512.png'].map(name=>[
  '/'+name,{data:readFileSync(new URL('./pwa/'+name,import.meta.url)),type:name.endsWith('.png')?'image/png':name.endsWith('.js')?'text/javascript':'application/manifest+json'}
 ]))
 const phone=createServer(async(req,res)=>{
  protect(res)
  traffic?.track(req,res)
  const asset=assets.get(req.url)
  if(req.method==='GET'&&asset)return send(res,asset.data,200,asset.type)
  if(readingAsset(req,res))return
  if(req.method==='GET'&&req.url==='/healthz')return res.writeHead(204,{'X-AR-Health':'ok'}).end()
  const fail=why=>{if(req.method==='POST')log('phone 403',why,req.url);send(res,{},403)}
  if(req.method==='GET'&&(req.url==='/'||req.url.startsWith('/?')))return send(res,html,200,'text/html;charset=utf-8')
  if(req.method!=='POST'||!['/pair','/read','/upload','/download','/prepare-home','/activate-home'].includes(req.url))return send(res,{},404)
  if(!origin||req.headers.origin!==origin)return fail('origin')
  let decrypted=false
  try{
   const upload=req.url==='/upload'
   if(upload){uploading++;res.once('close',()=>{uploading--;lastUpload=Date.now()})}
   const data=upload?await binary(req):await body(req),pair=req.url==='/pair'
   if(req.url!=='/prepare-home'&&(!/^[a-f0-9]{24}$/.test(data.iv)||(upload?!data.box.length:typeof data.box!=='string')))return fail('bad-format')
   let d=null,secret
   // Cookie 或粘贴码只能定位配对。主屏幕独立协商密钥，需原通行密钥签名才能启用。
   const home=req.url==='/activate-home'
   let transfer,attempt,parent
   if(home||req.url==='/prepare-home'){
    transfer=transfers.get(data.device)
    parent=transfer&&db.devices.find(x=>x.id===transfer.owner)
    if(!parent?.passkey||parent.origin!==origin||transfer.until<Date.now())return send(res,{},410)
    if(!home){
     const ecdh=createECDH('prime256v1'),pub=ecdh.generateKeys()
     const key=sha256(ecdh.computeSecret(Buffer.from(data.pub,'base64'))).toString('hex')
     const slot=transfer.recovery&&data.browser===true?'browser':'home'
     const a={id:hex(16),key,slot,c:randomBytes(32),until:Date.now()+120000}
     transfer.attempts=[...transfer.attempts.slice(-3),a]
     return send(res,{id:a.id,pub:pub.toString('base64'),challenge:a.c.toString('base64'),credential:parent.passkey.id,rpId})
    }
    attempt=transfer.attempts.find(a=>a.id===data.attempt&&a.until>Date.now())
    if(!attempt)return send(res,{},410)
    secret=attempt.key
   }else if(pair){
    if(!invite||Date.now()>invite.expires)return fail('no-invite')
    secret=invite.key
   }else{
    d=device(data.device)
    if(!d)return send(res,{},410)
    if(d.origin&&d.origin!==origin)return send(res,{},410)
    secret=d.key
   }
   const key=await importKey(secret)
   const plain=Buffer.from(await webcrypto.subtle.decrypt({name:'AES-GCM',iv:Buffer.from(data.iv,'hex'),additionalData:Buffer.from(req.url)},key,upload?data.box:Buffer.from(data.box,'base64')))
   decrypted=true
   // 上传明文：4 字节头长度 + JSON 头 + 文件块
   const head=upload?plain.readUInt32BE(0):0
   if(upload&&(head<2||head>4096||4+head>plain.length))return fail('bad-format')
   const q=JSON.parse((upload?plain.subarray(4,4+head):plain).toString())
   if(upload)q.data=plain.subarray(4+head)
   // 防重放：请求须在 2 分钟内，编号不可重复
   const now=Date.now()
   if(typeof q.ts!=='number'||Math.abs(now-q.ts)>120000||nonces.has(data.iv))return fail('replay')
   nonces.set(data.iv,now)
   for(const [k,v] of nonces)if(now-v>180000)nonces.delete(k)
   if((req.url==='/upload')!==(q.path==='/upload'))return fail('bad-path')
   if((req.url==='/download')!==(q.path==='/outbox/get'||q.path==='/artifacts/get'))return fail('bad-path')
   let out
   if(home){
    if(transfers.get(data.device)!==transfer||transfer.until<now||attempt.until<now||!db.devices.includes(parent))return send(res,{},410)
    if(q.id!==parent.passkey.id||checkAssertion(parent,[attempt.c],q,origin,rpId)!=='ok')out={ok:false}
    else{
     transfers.delete(data.device)
     if(parent[attempt.slot])sessions.delete(parent[attempt.slot].id)
     parent[attempt.slot]={id:attempt.id,key:attempt.key}
     save(db)
     const token=hex(24)
     sessions.set(attempt.id,{token,until:now+12*3600000,seen:now})
     out={ok:true,session:token}
     if(attempt.slot==='browser'){
      out.ticket=hex(24)
      transfers.set(out.ticket,{owner:parent.id,until:now+600000,attempts:[]})
     }
    }
   }else if(pair){
    if(!/^[a-f0-9]{64}$/.test(q.client))return fail('bad-client')
    if(pending&&pending.client!==q.client)return fail('other-device')
    pending??={id:hex(8),client:q.client,code:String(randomInt(100000,1000000)),name:String(q.name||'iPhone').slice(0,40)}
    out={id:pending.id,code:pending.code}
   }else if(d.state==='pending'){
    if(q.path!=='/check')return fail('not-approved')
    out={state:'pending',code:d.code}
   }else{
    const p=q.path
    d.seen=now
    const owner=ownerOf(d.id)
    if(owner)owner.seen=now
    if(p==='/check'){
     const status=()=>({state:d.passkey||noPasskey?'ready':'needs-passkey',locked:!noPasskey&&!session(d,q.session)})
     out=status()
     if(q.stream===true&&!out.locked&&out.state==='ready'){
      const valid=()=>!res.destroyed&&!!device(d.id)&&(!d.origin||d.origin===origin)
      await streamProgress(res,key,data.iv,valid,async()=>{
       const value=status()
       return value.locked?{...value,unavailable:true}:value
      },8000)
      return
     }
    }else if(p==='/passkey-options'||p==='/unlock-options'){
     if(p==='/passkey-options'&&d.passkey)return fail('passkey-exists')
     if(p==='/unlock-options'&&!d.passkey)return fail('no-passkey')
     // 同一设备可能同时开着 Safari 和主屏幕两个页面，保留最近几个有效挑战码，互不覆盖
     const c=randomBytes(32),list=(challenges.get(d.id)||[]).filter(x=>x.until>now).slice(-4)
     list.push({c,until:now+120000});challenges.set(d.id,list)
     out={challenge:c.toString('base64'),rpId,user:d.id,credential:d.passkey?.id}
    }else if(p==='/passkey-register'||p==='/unlock'){
     const valid=(challenges.get(d.id)||[]).filter(x=>x.until>now)
     // Face ID 未通过只提示重试，保留设备
     const retry=why=>{log('Face ID 校验未通过',d.name,why);return {ok:false,reason:'验证未通过，请重试'}}
     if(p==='/passkey-register'){
      if(d.passkey)return fail('passkey-exists')
      const c=JSON.parse(Buffer.from(q.clientDataJSON,'base64').toString())
      const match=valid.find(x=>b64url(x.c)===c.challenge)
      if(c.type!=='webauthn.create'||!match||c.origin!==origin||q.alg!==-7||typeof q.publicKey!=='string'||typeof q.id!=='string')out=retry('register')
      else{
      challenges.delete(d.id)
      d.passkey={id:q.id,publicKey:q.publicKey,created:now};save(db)
      log('设备已启用 Face ID',d.name,d.id)
      out={ok:true}
      }
     }else{
      const why=!d.passkey?'no-passkey':q.id!==d.passkey.id?'credential':checkAssertion(d,valid.map(x=>x.c),q,origin,rpId)
      if(why!=='ok')out=retry(why)
      else{
       challenges.delete(d.id)
       const token=hex(24);sessions.set(d.id,{token,until:now+12*3600000,seen:now})
       out={ok:true,session:token}
       if(q.prepareHome&&(!owner||owner.browser?.id===d.id)&&d.origin===origin){
        const source=owner||d
        for(const [k,t] of transfers)if(t.until<=now||(!t.recovery&&t.owner===source.id))transfers.delete(k)
        out.ticket=hex(24)
        transfers.set(out.ticket,{owner:source.id,until:now+600000,attempts:[]})
       }
      }
     }
    }else{
     if(!noPasskey&&!session(d,q.session))return send(res,{locked:true},401)
     const stillAllowed=t=>{
      const current=device(d.id),target=index().items.get(t.key)
      return writable(target,current)&&(noPasskey||session(current,q.session))&&
       target.cwd===t.cwd&&target.host===t.host&&target.sid===t.sid&&target.dir===t.dir
     }
     const requestKey=p.startsWith('/history?')?new URL(p,'http://x').searchParams.get('key'):q.key
     const allowed=()=>!res.destroyed&&device(d.id)?.send===true&&(noPasskey||session(d,q.session))
     // 放行操作前核对这台设备的通行密钥
     const verify=(challenge,proof)=>{
      const current=device(d.id)
      return !!current?.passkey&&proof?.id===current.passkey.id&&checkAssertion(current,[challenge],proof,origin,rpId)==='ok'
     }
     const agyAuth={id:d.id,credential:d.passkey?.id,rpId,verify}
     // 附件按项目目录绑定：Claude 会话取当前索引，Codex 取本机项目列表，手机不能指定路径。
     const folderOf=async x=>{
      if(isAntigravity(x.key)||x.key===undefined&&isAntigravityProject(x.target))return allowed()?antigravity.folder(x):null
      if(typeof x.key==='string'&&!/^cx[a-f0-9]{24}$/.test(x.key)){const t=index().items.get(x.key);return writable(t,d)?t.cwd:null}
      return allowed()?codexFolder(x):null
     }
     const withFiles=async x=>{
      if(x.files===undefined)return {...x,extra:undefined}
      const cwd=await folderOf(x)
      return {...x,text:typeof x.text==='string'&&x.text.trim()?x.text:'请查看附件。',extra:attach(x.files,d.id,cwd)}
     }
     const submit=['/send','/codex/create','/antigravity/create'].includes(p)
     const task=submit&&allowed()?tasks.begin(d.id,q):null
     if(submit&&!task)out={ok:false,reason:'设备无发送权限'}
     else if(task?.reply)out=task.reply
     else if(p==='/task/receipt'){
      out=allowed()&&tasks.lookup(d.id,q.requestId)||{ok:false,reason:'尚未确认提交，请刷新原会话，勿重复发送'}
     }else if(p==='/desktop/status'||p==='/progress'){
      const read=async()=>{
       if(p==='/desktop/status'){
        const targets=await scanDesktop()
        const info=targets.has(q.key)&&tasks.overview(d.id,q.key)
        if(info?.source!=='desktop')return {unavailable:true}
        if(['error','done'].includes(info.state))return {task:info}
        const feed=isAntigravity(q.key)?await antigravity.desktopFeed(q.key,info.tag,agyAuth).catch(()=>null):q.key.startsWith('cx')?await desktopProgress(q.key,info.tag).catch(()=>null):
         writable(index().items.get(q.key),d)&&observeDesktop.progress(q.key,info.tag)
        return {task:info,...feed}
       }
       let result
       if(typeof q.key==='string'&&/^cx[a-f0-9]{24}$/.test(q.key)){
        result=await codexRequest(p,q,allowed,{id:d.id,store:tasks,credential:d.passkey?.id,rpId})
       }else if(isAntigravity(q.key)){
        result=await antigravity.request(p,q,allowed,{...agyAuth,store:tasks})
       }else if(writable(index().items.get(q.key),d)){
        const job=jobs.get(q.key)
        result=job&&job.tag===q.tag&&job.deviceId===d.id?await inspectClaude(job):tasks.result(d.id,q.key,q.tag)
       }
       const info=tasks.summary(d.id,q.key)
       return {...(result||{state:'error',tools:[],answer:'',note:'任务不存在或已失效'}),task:info&&info.tag===q.tag?info:undefined}
      }
      if(allowed()&&q.stream===true){
       await streamProgress(res,key,data.iv,allowed,read,p==='/progress'?2000:8000)
       return
      }
      out=allowed()?await read():{unavailable:true}
      if(!allowed())out={unavailable:true}
     }else if(p==='/task/recheck'){
      const c=allowed()&&tasks.failed(d.id,q.key,q.tag)
      out={ok:false,note:'这条任务已失效，请刷新原会话'}
      if(c){
       let found
       try{
        if(c.agent==='codex')found=await recheckCodex(c)
        else if(c.agent==='antigravity')found=await antigravity.recheck(c)
        else if(c.agent==='claude'&&stillAllowed(c.t)){
         const answer=await recheckClaude(c)
         if(stillAllowed(c.t))found={answer}
        }
       }catch{ /* 链路无法验证时保留异常状态 */ }
       if(!found?.answer)out={ok:false,note:'暂未找到能确认归属的完整回答，未重新发送'}
       else if(allowed()&&tasks.recover(d.id,q.key,q.tag,found.answer))
        out={ok:true,...found,task:tasks.summary(d.id,q.key)}
      }
     }else if(p==='/outbox'){
      // 待取文件仅对有发送权限且已解锁的设备开放
      out=allowed()?{ok:true,files:outboxList().map(({id,name,size})=>({id,name,size}))}:{ok:false,reason:'此设备未开放下载'}
     }else if(p==='/outbox/get'){
      const chunk=allowed()?outboxChunk(q.id,q.offset):null
      out=chunk?{raw:chunk}:{ok:false,reason:allowed()?'文件已变化或不存在，请刷新':'此设备未开放下载'}
     }else if(p==='/upload'){
      const cwd=await folderOf(q)
      out=cwd?receive(q,d.id,cwd):{ok:false,reason:'此会话不允许从手机上传'}
     }else if(p==='/usage'){
      const [codex,agy]=await Promise.all([codexUsage(),antigravity.usage()])
      if(!device(d.id)||!noPasskey&&!session(d,q.session))return send(res,{locked:true},401)
      out={claude:claudeUsage(),codex,antigravity:agy,ngrok:trafficStatus(d)}
     }else if(p==='/usage/calibrate'){
      if(!allowed()||!traffic)out={ok:false,reason:'当前设备无法校准用量'}
      else if(!traffic.calibrate(q))out={ok:false,reason:'数据已变化或数值无效，请刷新后核对'}
      else out={ok:true,ngrok:trafficStatus(d)}
     }else if(p==='/models'&&q.key===undefined){
      out=!allowed()?{ok:false}:q.agent==='Antigravity'?await antigravity.newModels():await codexModels()
     }else if(p==='/codex/create'){
      let r
      try{r=await withFiles(q)}catch(e){out={ok:false,reason:e.message}}
      if(r)out=await createCodex(r,d.id,allowed,task,tasks)
     }else if(p==='/antigravity/create'){
      let r
      try{r=await withFiles(q)}catch(e){out={ok:false,reason:e.message}}
      if(r)out=await antigravity.create(r,allowed,{id:d.id,task,store:tasks})
      if(out.ok)log('手机新建 Antigravity 会话',d.name,out.key,out.tag)
     }else if(p==='/list'){
      const [result,codex,agy]=await Promise.all([list(),codexList(allowed()?d.id:null).catch(()=>null),antigravityList()])
      const rows=result.rows.filter(t=>t.exists).map(({key,project,name,title,time,status,sid,exists})=>
       ({key,project,name,title,time,status,exists,agent:'Claude',sid:sid.slice(0,8),dir:name}))
      for(const t of codex?.rows||[])rows.push({...t,dir:t.name})
      for(const t of agy?.rows||[])rows.push({...t,dir:t.name})
      if(allowed())await observeDesktop([...result.rows,...(codex?codexSources():[])])
      if(allowed()&&agy)await antigravity.observe(tasks)
      if(allowed())for(const row of rows){
       const info=tasks.overview(d.id,row.key)
       if(info){
        row.task=info
        if(info.source==='desktop'&&info.state==='working')row.status='run'
        if(info.source==='desktop'&&info.state==='waiting')row.status=info.phase
       }
      }
      out={...result,skipped:0,codexAvailable:codex!==null||!codexInstalled,targets:allowed()?[...(codex?.targets||[]).map(t=>({...t,agent:'Codex'})),...(agy?.targets||[])]:[],rows:rows.sort((a,b)=>b.time-a.time)}
     }else if(typeof requestKey==='string'&&/^cx[a-f0-9]{24}$/.test(requestKey)){
      let r=q
      if(p==='/send')try{r=await withFiles(q)}catch(e){r=null;out={ok:false,reason:e.message}}
      if(r)out=await codexRequest(p,r,allowed,{id:d.id,task,store:tasks,credential:d.passkey?.id,rpId,verify})
     }else if(isAntigravity(requestKey)){
      let r=q
      if(p==='/send')try{r=await withFiles(q)}catch(e){r=null;out={ok:false,reason:e.message}}
      if(r)out=await antigravity.request(p,r,allowed,{...agyAuth,task,store:tasks})
      if(p==='/send'&&out.ok)log('手机发送',d.name,requestKey,out.tag)
     }else if(p.startsWith('/history?')){
      const url=new URL(p,'http://x'),t=index().items.get(url.searchParams.get('key'))
      if(!t?.exists)out={unavailable:true}
      else{
       const {last,...history}=messages(t,url.searchParams.get('before'))
       out=history
       if(!url.searchParams.get('before')&&writable(t,d)){
        const c=await classify(t)
        const job=jobs.get(t.key)
        out.send=job&&job.deviceId!==d.id?{mode:'busy',reason:'另一台设备的任务正在处理'}:
         {canWake:c.mode==='wake',mode:c.mode,reason:c.reason,perm:t.perm,job:job&&!job.final?job.tag:null}
        if(['direct','wake'].includes(out.send.mode)&&!out.send.job)out.choices=openChoices(t,last)||undefined
       }
      }
     }else if(p==='/models'||p==='/preview'){
      out={ok:false}
     }else if(p==='/choices'){
      // 桌面版在回答结束后稍晚才写入选项，手机据此补查
      const t=index().items.get(q.key)
      out={choices:writable(t,d)&&!sending.has(t.key)&&!(jobs.has(t.key)&&!jobs.get(t.key).final)?openChoices(t,messages(t,null).last):null}
     }else if(p==='/wake'){
      const t=index().items.get(q.key)
      if(!writable(t,d))out={ok:false,reason:'此会话未开放唤醒'}
      else if(sending.has(t.key)||jobs.has(t.key)&&!jobs.get(t.key).final)out={ok:false,reason:'正在处理，请稍后刷新'}
      else{
       sending.add(t.key)
       try{out=await wake(t,()=>!res.destroyed&&stillAllowed(t))}
       catch{out={ok:false,reason:'无法确认唤醒结果，请刷新或在 Mac 查看'}}
       finally{sending.delete(t.key)}
      }
     }else if(p==='/send'){
      const t=index().items.get(q.key)
      let r=null,why='此会话不允许从手机发送'
      // 点选项发来的消息，须仍是当前问题的选项
      const current=()=>{
       if(q.answering===undefined)return true
       try{
        const c=openChoices(index().items.get(t.key),messages(t,null).last)
        return c?.after===q.answering&&c.list.includes(q.text)
       }catch{return false}
      }
      if(writable(t,d))try{r=await withFiles(q)}catch(e){why=e.message}
      if(!r||typeof r.text!=='string'||!r.text.trim()||r.text.length>1000)out={ok:false,reason:why}
      else if(sending.has(t.key)||jobs.has(t.key)&&!jobs.get(t.key).final)out={ok:false,mode:'busy',reason:'上一条消息还在处理'}
      else if(!current())out={ok:false,mode:'stale',reason:'这个问题已有新进展，消息没有发送，请刷新查看'}
      else{
       sending.add(t.key)
       try{
        const job=await start(t,r.text.trim()+(r.extra||''),()=>stillAllowed(t)&&current(),j=>{
         const {key,dir,cwd,sid,host}=t
         task.watch(key,j.tag,{agent:'claude',t:{key,dir,cwd,sid,host,exists:true},offset:j.offset,sum:j.sum,pid:j.pid})
         j.deviceId=d.id
         jobs.set(key,j)
        })
        out={ok:true,tag:job.tag}
        log('手机发送',d.name,t.key,job.tag)
       }
       catch(e){out={ok:false,mode:e.mode,reason:e.mode?e.message:e.message+'。消息可能未送达，请在 Mac 查看'}}
       finally{sending.delete(t.key)}
      }
     }else return fail('bad-path')
     task?.acknowledge?.(out)
     if(p.startsWith('/history?')&&out?.send&&!out.send.job&&!out.note&&!p.includes('&before=')&&allowed()){
      out.note=tasks.lastError(d.id,requestKey)
     }
     if(allowed()&&p.startsWith('/history?')&&out?.send){
      const info=tasks.overview(d.id,requestKey)
      if(info?.source==='desktop'){
       out.note=info.state==='error'?(info.phase==='interrupted'?'Mac 上的任务已中断':'Mac 上的任务执行失败'):undefined
      }
      if(info&&(!out.send.job||out.send.job===info.tag))out.task=info
     }
     if(submit||p==='/progress'||p==='/codex/queue-action'||p==='/task/receipt'||p==='/task/recheck'){
      if(!noPasskey&&!session(d,q.session))return send(res,{locked:true},401)
      if(!device(d.id)?.send)out={ok:false,state:'error',tools:[],note:'设备无发送权限',reason:'设备无发送权限'}
     }
    }
   }
   if(d&&!device(d.id))return fail('revoked')
   const replyIV=randomBytes(12)
   // 下载块直接回二进制密文，IV 放在响应头，省去 base64 的体积
   const raw=req.url==='/download'&&Buffer.isBuffer(out?.raw)
   const encrypted=await webcrypto.subtle.encrypt({name:'AES-GCM',iv:replyIV,additionalData:Buffer.from('reply:'+data.iv)},key,raw?out.raw:Buffer.from(JSON.stringify(out)))
   if(raw)return res.writeHead(200,{'Content-Type':'application/octet-stream','X-AR-IV':replyIV.toString('hex')}).end(Buffer.from(encrypted))
   send(res,{iv:replyIV.toString('hex'),box:Buffer.from(encrypted).toString('base64')})
  }catch(e){
   if(res.headersSent){res.destroy();return}
   if(!decrypted)return fail('decrypt')
   log('phone 500',String(e?.code||e?.message||e).slice(0,80))
   send(res,{},500)
  }
 })

 // Mac 管理页：只接受 Host 为本机端口的请求，写操作须同源
 const adminOrigin='http://127.0.0.1:'+ADMIN_PORT
 const adminServer=createServer(async(req,res)=>{
  protect(res)
  if('http://'+req.headers.host!==adminOrigin)return send(res,{},403)
  if(req.method==='GET'&&req.url==='/')return send(res,admin,200,'text/html;charset=utf-8')
  if(req.method==='GET'&&req.url==='/status'){
   if(invite&&Date.now()>invite.expires){invite=null;pending=null;qr=''}
   const recovery=[...transfers.values()].find(t=>t.recovery&&t.until>Date.now())
   return send(res,{origin,tunnel,recovery:recovery?.handle,devices:db.devices.filter(d=>d.state!=='pending').map(({id,name,created,seen,passkey,send,origin:o})=>({id,name,created,seen,passkey:!!passkey,send,stale:!!o&&o!==origin})),
    invite:invite?{qr,expires:invite.expires,code:pending?.code||null}:null})
  }
  if(req.method!=='POST'||req.headers.origin!==adminOrigin)return send(res,{},403)
  try{
   const q=await body(req)
   if(req.url==='/recover'){
    const d=db.devices.find(x=>x.id===q.id)
    if(!d?.passkey||!origin||d.origin!==origin)return send(res,{},409)
    for(const [k,t] of transfers)if(t.recovery||t.until<=Date.now())transfers.delete(k)
    // 数字只用于找到本次挑战，激活仍需该设备原通行密钥的签名。
    const code=String(randomInt(100000000000,1000000000000))
    const until=Date.now()+300000,handle=hex(12)
    transfers.set(code,{owner:d.id,until,attempts:[],recovery:true,handle})
    return send(res,{code,handle,until})
   }
   if(req.url==='/invite'){
    if(!origin)return send(res,{},503)
    invite={key:hex(32),expires:Date.now()+10*60000};pending=null;qr=''
    const link=origin+'/#pair-'+invite.key,mine=invite
    if(noPasskey)log('本机测试邀请',link)
    const swift=execFile('/usr/bin/osascript',['-l','JavaScript',fileURLToPath(new URL('pair-qr.js',import.meta.url))],{encoding:'buffer',timeout:20000},(err,png)=>{
     if(invite===mine&&!err)qr='data:image/png;base64,'+png.toString('base64')
    })
    swift.stdin.end(link+'\n')
    return send(res,{ok:true})
   }
   if(req.url==='/cancel'){invite=null;pending=null;qr='';return send(res,{ok:true})}
   if(req.url==='/approve'){
    if(!invite||!pending||q.code!==pending.code)return send(res,{},409)
    db.devices.push({id:pending.id,key:pending.client,name:pending.name,created:Date.now(),seen:0,send:q.send===true,state:'active',origin})
    save(db);log('已添加设备',pending.name,pending.id)
    invite=null;pending=null;qr=''
    return send(res,{ok:true})
   }
   if(req.url==='/revoke'){
    const old=db.devices.find(d=>d.id===q.id)
    if(old)revokeCodex([old.id,old.home?.id,old.browser?.id].filter(Boolean))
    if(old?.home)sessions.delete(old.home.id)
    if(old?.browser)sessions.delete(old.browser.id)
    for(const [k,t] of transfers)if(t.owner===q.id)transfers.delete(k)
    db.devices=db.devices.filter(d=>d.id!==q.id);sessions.delete(q.id);save(db);log('已撤销设备',q.id)
    return send(res,{ok:true})
   }
   if(req.url==='/send-toggle'){
    const d=device(q.id);if(!d)return send(res,{},404)
    d.send=q.send===true
    if(!d.send)revokeCodex([d.id,d.home?.id,d.browser?.id].filter(Boolean))
    save(db);return send(res,{ok:true})
   }
   send(res,{},404)
  }catch{send(res,{},400)}
 })
 function setOrigin(url){
  if(url===origin)return
  const had=!!origin
  origin=url;rpId=new URL(url).hostname
  transfers.clear();sessions.clear();challenges.clear();invite=null;pending=null;qr=''
  log(had?'通道网址已更换，此前添加的手机需重新添加':'通道就绪',origin)
 }
 let ssh=null,restarts=0,failed=''
 function openTunnel(){
  // ngrok：固定网址，由 origin 指定；authtoken 存在 ngrok 自己的配置里
  const t=ssh=tunnel==='ngrok'
   ?spawn(process.env.AR_NGROK||'ngrok',['http','127.0.0.1:'+PHONE_PORT,'--url='+origin,'--log=stdout','--log-format=logfmt'],{stdio:['ignore','pipe','ignore']})
   :spawn('/usr/bin/ssh',['-F','/dev/null','-T','-o','IdentityFile=none','-o','IdentityAgent=none',
    '-o','BatchMode=yes','-o','UserKnownHostsFile=/dev/null','-o','StrictHostKeyChecking=accept-new',
    '-o','ConnectTimeout=12','-o','ServerAliveInterval=30','-o','ExitOnForwardFailure=yes',
    '-R','80:127.0.0.1:'+PHONE_PORT,'nokey@localhost.run'],{stdio:['ignore','pipe','ignore']})
  createInterface({input:t.stdout}).on('line',l=>{
   if(tunnel==='ngrok'){
    if(/msg="started tunnel"/.test(l)&&t===ssh){restarts=0;failed='';log('通道就绪',origin)}
    // 只记错误编号，原文可能带出密钥
    const code=/\blvl=(?:eror|crit)\b/.test(l)&&l.match(/ERR_NGROK_\d+/)?.[0]
    if(code&&code!==failed){failed=code;log('ngrok 报错',code)}
    return
   }
   const m=l.match(/https:\/\/[a-z0-9-]+\.app\.lhr\.life\b/)
   if(m&&t===ssh){restarts=0;setOrigin(m[0])}
  })
  t.on('error',()=>{})
  t.once('exit',()=>{
   if(t!==ssh)return
   // 连续失败时逐步拉长间隔，避免被 localhost.run 限流
   const wait=Math.min(300000,5000*2**Math.min(restarts++,6))
   log('通道中断，'+Math.round(wait/1000)+' 秒后重建')
   setTimeout(openTunnel,wait)
  })
 }
 phone.listen(PHONE_PORT,'127.0.0.1',()=>adminServer.listen(ADMIN_PORT,'127.0.0.1',()=>{
  log('Mac 管理页',adminOrigin)
  log('已登记设备',db.devices.length,'台')
  if(!tunnel)return log('手机入口',origin,'（本机端口 '+PHONE_PORT+'）')
  openTunnel()
  const check=tunnelCheck(PHONE_PORT)
  setInterval(async()=>{
   const t=ssh
   if(!origin||!t||t.exitCode!==null||t.killed)return
   const busy=()=>uploading>0||Date.now()-lastUpload<30000
   if(await check(t,origin,tunnel==='ngrok',busy)&&t===ssh&&!busy()){
    log('公网健康检查连续失败，重建通道');t.kill()
   }
  },30000)
 }))
 for(const sig of ['SIGTERM','SIGINT'])process.once(sig,()=>{ssh?.kill();phone.close();adminServer.close();process.exit(0)})
}
