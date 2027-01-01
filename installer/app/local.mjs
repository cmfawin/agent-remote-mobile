// 本机只读工作台。启动命令 node local.mjs，不接受客户端指定的文件路径。
import {readingAsset} from './reading-assets.mjs'
import {recordScope,asUser} from './resume.mjs'
import {readChoices} from './choices.mjs'
import {createServer} from 'node:http'
import {readFileSync,readdirSync,statSync,lstatSync,openSync,readSync,closeSync,fstatSync,constants} from 'node:fs'
import {join,basename,isAbsolute} from 'node:path'
import {homedir} from 'node:os'
import {createHash,randomBytes} from 'node:crypto'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {withText} from './i18n.mjs'

const home=homedir(), root=join(home,'Library/Application Support/Claude')
const indexPath=join(root,'claude-code-sessions'), records=join(home,'.claude/projects')
const html=withText(readFileSync(new URL('./local.html',import.meta.url),'utf8'))
const secret=randomBytes(24).toString('hex')
const id=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i
const folders=p=>readdirSync(p,{withFileTypes:true}).filter(x=>x.isDirectory()).map(x=>join(p,x.name))
const json=f=>JSON.parse(readFileSync(f,'utf8'))
// 保留可见的 No folder 测试会话。旧的限时配对模式仍只允许向这些会话发送。
export const SENDABLE=new Set()
const hash=s=>createHash('sha256').update(s).digest('hex').slice(0,24)
function index(){
 const items=new Map(),hosts=new Map()
 let skipped=0
 let parents=[]
 try{parents=folders(indexPath).flatMap(folders)}catch(e){if(e.code!=='ENOENT')throw e}
 for(const parent of parents){
  for(const file of readdirSync(parent,{withFileTypes:true})){
   if(!file.isFile()||!/^local_[a-f0-9-]+\.json$/i.test(file.name))continue
   try{
    const m=json(join(parent,file.name))
    const test=SENDABLE.has(m.sessionId)
    if(m.isArchived||!test&&m.cwd?.startsWith(join(root,'scratch-workspaces')+'/'))continue
    if(!m.cwd||!isAbsolute(m.cwd)||!isAbsolute(m.originCwd||m.cwd)||!id.test(m.cliSessionId)||
       m.sessionId+'.json'!==file.name||!id.test(m.sessionId.slice(6)))throw Error()
    // 测试会话在 Desktop 里同属 No folder，合并成一个项目显示；读取记录和投递仍按各自 cwd 与会话 ID
    const dir=test?'No folder':m.originCwd||m.cwd
    const key=hash(JSON.stringify([dir,m.cwd,m.sessionId,m.cliSessionId]))
    let exists=false
    try{exists=statSync(m.cwd).isDirectory()&&(test||statSync(dir).isDirectory())}catch{}
    // Desktop 深链只能按 host 打开。相同 host 指向不同目标时禁止远程操作。
    const previous=hosts.get(m.sessionId)
    const ambiguous=!!previous&&(previous.ambiguous||previous.key!==key)
    if(ambiguous)previous.ambiguous=true
    items.set(key,{key,ambiguous,project:hash(dir),dir,cwd:m.cwd,name:test?'No folder（测试会话）':basename(dir)||dir,host:m.sessionId,sid:m.cliSessionId,
     title:typeof m.title==='string'&&m.title.trim()?m.title:'未命名会话',time:Number(m.lastActivityAt)||0,exists,perm:typeof m.permissionMode==='string'?m.permissionMode:''})
    // 不可枚举，避免随会话列表发给手机
    Object.defineProperty(items.get(key),'choices',{value:readChoices(m.answerBox)})
    hosts.set(m.sessionId,items.get(key))
   }catch{skipped++}
  }
 }
 return {items,skipped}
}
async function list(){
 let live=null
 try{
  const {stdout}=await promisify(execFile)('claude',['agents','--json'],{timeout:5000,maxBuffer:4*1024*1024})
  const all=JSON.parse(stdout)
  if(Array.isArray(all))live=all
 }catch{}
 const {items,skipped}=index()
 const rows=Array.from(items.values()).sort((a,b)=>b.time-a.time)
 for(const t of rows){
  t.status=!t.exists?'missing':live?'old':'unknown'
  if(!live||!t.exists)continue
  const matched=live.filter(v=>v.sessionId===t.sid)
  if(!matched.length)continue
  t.status='unknown'
  const a=matched[0]
  if(matched.length!==1||a.cwd!==t.cwd||!Number.isInteger(a.pid))continue
  try{
   const m=json(join(home,'.claude/sessions',a.pid+'.json'))
   if(m.hostSessionId!==t.host||m.entrypoint!=='claude-desktop'||m.sessionId!==t.sid||
    m.cwd!==t.cwd||m.startedAt!==a.startedAt||m.pid!==a.pid)continue
   if(a.status==='waiting')t.status=a.waitingFor==='permission prompt'?'auth':
    /question|user input/i.test(a.waitingFor||'')?'ask':'wait'
   else if(a.status==='idle')t.status='idle'
   else if(['busy','working','running'].includes(a.status))t.status='run'
  }catch{}
 }
 return {rows,skipped,updated:Date.now(),live:live!==null}
}
const PHONE=/^Another Claude session sent a message:\n<cross-session-message [^>\n]* from-plugin="ar-remote">\n\[AR-[0-9a-f]{8}\] (?:来自手机的消息，仅用文字回答。|用户本人经 Agent Remote 从手机发来的消息。)\n([\s\S]*?)\n<\/cross-session-message>/
// 从末尾分块扫描，返回可见的纯文字，过滤工具、思考、系统提示及其它会话。
function messages(t,before){
 const inScope=recordScope(t)
 const parent=join(records,t.cwd.replace(/[^a-zA-Z0-9]/g,'-'))
 if(!lstatSync(parent).isDirectory())throw Error()
 const fd=openSync(join(parent,t.sid+'.jsonl'),constants.O_RDONLY|constants.O_NOFOLLOW)
 try{
  const info=fstatSync(fd)
  if(!info.isFile())throw Error()
  let end=before===null?info.size:Number(before)
  if(!Number.isSafeInteger(end)||end<0||end>info.size)throw Error()
  const page=[],limit=Math.max(0,end-16*1024*1024)
  let carry=Buffer.alloc(0),next=null,last
  while(end>limit&&page.length<20){
   const start=Math.max(limit,end-128*1024)
   const block=Buffer.alloc(end-start)
   if(readSync(fd,block,0,block.length,start)!==block.length)throw Error()
   const data=Buffer.concat([block,carry])
   let right=data.length
   for(let i=data.length-1;i>=-1;i--){
    if(i===-1&&start>0)break
    if(i>=0&&data[i]!==10)continue
    const line=data.toString('utf8',i+1,right)
    right=i
    if(!line)continue
    let r
    try{r=JSON.parse(line)}catch{continue}
    if(!['user','assistant'].includes(r.type)||r.message?.role!==r.type||
       r.isCompactSummary||r.isVisibleInTranscriptOnly||!inScope(r))continue
    const c=r.message.content
    let text=typeof c==='string'?c:Array.isArray(c)?c.filter(b=>b.type==='text').map(b=>b.text).join('\n'):''
    if(r.isMeta){
     // 只还原手机经 resume.mjs 发出的消息，其他系统附加消息不显示
     const m=r.type==='user'&&typeof c==='string'&&c.match(PHONE)
     if(!m)continue
     text=m[1]
    }
    if(!text.trim()||/^<(local-command|command-name|system-reminder|task-notification)/.test(text))continue
    last??=r.uuid
    page.unshift(r.isMeta||asUser(r)?{role:r.type,text,phone:true}:{role:r.type,text})
    if(page.length===20){next=start+i+1;break}
   }
   carry=data.subarray(0,Math.max(0,right))
   end=start
  }
  return {key:t.key,page,next:(next??end)||null,last}
 }finally{closeSync(fd)}
}
let pending
const server=createServer(async(req,res)=>{
 res.setHeader('Cache-Control','no-store')
 res.setHeader('Referrer-Policy','no-referrer')
 res.setHeader('X-Content-Type-Options','nosniff')
 res.setHeader('Content-Security-Policy',"default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline' 'self'; worker-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
 const fail=n=>res.writeHead(n).end()
 const origin='http://127.0.0.1:'+server.address().port
 if('http://'+req.headers.host!==origin||(req.headers.origin&&req.headers.origin!==origin))return fail(403)
 if(req.method!=='GET')return fail(405)
 if(readingAsset(req,res))return
 if(req.url==='/')return res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'}).end(html)
 if(req.headers.authorization!=='Bearer '+secret)return fail(403)
 try{
  const url=new URL(req.url,origin)
  let data
  if(url.pathname==='/list'){
   pending??=list().finally(()=>pending=null)
   data=await pending
  }else if(url.pathname==='/history'){
   const t=index().items.get(url.searchParams.get('key'))
   if(!t)return fail(404)
   data=messages(t,url.searchParams.get('before'))
  }else return fail(404)
  res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify(data))
 }catch{fail(503)}
})
if(process.argv.includes('--serve')){
 // 常驻模式；本机测试可用 --origin=http://localhost:8765 --no-passkey
 const {startServe}=await import('./serve.mjs')
 // 通道：--tunnel=lhr 由服务自建 localhost.run（网址可能变化）；--tunnel=ngrok --origin=<ngrok 固定域名>；或 --origin=<固定网址>
 const tunnel=process.argv.includes('--tunnel=lhr')?'lhr':process.argv.includes('--tunnel=ngrok')?'ngrok':''
 const origin=tunnel==='lhr'?'':(process.argv.find(a=>a.startsWith('--origin='))||'--origin=http://localhost:8765').slice(9)
 startServe({list,index,messages,html,origin,tunnel,noPasskey:process.argv.includes('--no-passkey')})
}else server.listen(0,'127.0.0.1',()=>console.log('http://127.0.0.1:'+server.address().port+'/#'+secret))
