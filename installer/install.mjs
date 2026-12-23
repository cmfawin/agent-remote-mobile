// Agent Remote 安装程序。命令：check / install --domain=<网址> / status / uninstall。加 --lang=zh 或 --lang=en 指定语言
// 只写入：~/.agent-remote、~/Library/LaunchAgents 下的一个启动项、~/.gemini/config/sidecars/agent-remote（装了 Antigravity 时）、一个 Claude 插件 ar-input（装了 Claude 时）。
import {existsSync,readFileSync,writeFileSync,mkdirSync,rmSync,cpSync,renameSync,chmodSync} from 'node:fs'
import {join,dirname} from 'node:path'
import {homedir} from 'node:os'
import {fileURLToPath} from 'node:url'
import {execFileSync} from 'node:child_process'
import {request} from 'node:http'

const env=process.env,home=homedir(),here=dirname(fileURLToPath(import.meta.url))
const label=env.AR_LABEL||'com.agentremote.serve',node=env.AR_NODE||process.execPath
const data=join(home,'.agent-remote'),app=join(data,'app'),plist=join(home,'Library/LaunchAgents',label+'.plist')
const sidecar=join(home,'.gemini/config/sidecars/agent-remote'),target='gui/'+process.getuid()
const [command='check',...rest]=process.argv.slice(2)
const flag=k=>rest.find(a=>a.startsWith('--'+k+'='))?.slice(k.length+3)
// 终端或系统语言是中文就用中文，其他用英文
const zh=(()=>{
 const want=flag('lang')||env.AR_LANG
 if(want==='zh'||want==='en')return want==='zh'
 if(/^zh/i.test(env.LC_ALL||env.LC_MESSAGES||env.LANG||''))return true
 return /^\(\s*"?zh/i.test(run('/usr/bin/defaults',['read','-g','AppleLanguages'])||'')
})()
const L=(cn,en)=>zh?cn:en
const ok=s=>console.log('✓ '+s),info=s=>console.log('· '+s),todo=s=>console.log((zh?'！':'! ')+s)
const die=s=>{console.error('✗ '+s);process.exit(1)}
function run(file,args){try{return execFileSync(file,args,{encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout:20000})}catch{return null}}
const which=k=>run('/usr/bin/which',[k])?.trim()||null
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
const codex=env.AR_CODEX||'/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex'

function installed(){
 if(!existsSync(plist))return null
 const read=k=>run('/usr/bin/plutil',['-extract',k,'raw','-o','-',plist])?.trim()||''
 const script=read('ProgramArguments.1'),count=Number(read('ProgramArguments'))||0
 let origin=''
 for(let i=0;i<count;i++){const a=read('ProgramArguments.'+i);if(a.startsWith('--origin='))origin=a.slice(9)}
 return {ours:script===join(app,'local.mjs'),script,origin,port:Number(read('EnvironmentVariables.AR_PORT'))||8765}
}
const loaded=()=>run('/bin/launchctl',['print',target+'/'+label])!==null
async function get(url,headers={}){
 try{const r=await fetch(url,{headers,signal:AbortSignal.timeout(12000),redirect:'manual'});await r.body?.cancel();return {status:r.status,health:r.headers.get('x-ar-health')}}catch{return null}
}
const healthy=r=>r?.status===204&&r.health==='ok'
const extension=()=>new Promise(done=>{
 const r=request({socketPath:join(data,'antigravity.sock'),path:'/health',timeout:2000},res=>{res.resume();done(res.statusCode===200)})
 r.on('error',()=>done(false)).on('timeout',()=>r.destroy()).end()
})
// 只确认 ngrok 密钥是否已填写，不读出、不显示
function ngrokReady(bin){
 const file=run(bin,['config','check'])?.match(/at (.+)$/m)?.[1]
 try{return !!file&&/^\s*authtoken:\s*\S+/m.test(readFileSync(file,'utf8'))}catch{return false}
}
function claudePlugin(claude,...args){
 try{execFileSync(node,[join(app,'claude-input/install.mjs'),...args],{env:{...env,AR_CLAUDE:claude},stdio:'ignore',timeout:60000});return true}catch{return false}
}
function check(){
 console.log(L('检查这台 Mac：','Checking this Mac:'))
 let pass=true
 const need=s=>{pass=false;console.log('✗ '+s)}
 ok('Node '+process.versions.node)
 const ngrok=which('ngrok')
 if(!ngrok)need(L('没有 ngrok。安装：','ngrok isn’t installed. Run: ')+'brew install ngrok')
 else if(!ngrokReady(ngrok))need(L('ngrok 还没有填写密钥。请本人打开 https://dashboard.ngrok.com/get-started/your-authtoken 复制真密钥（勿用 $YOUR_AUTHTOKEN 占位符），在终端运行：ngrok config add-authtoken <密钥>',
  'ngrok has no authtoken yet. Open https://dashboard.ngrok.com/get-started/your-authtoken yourself, copy the real token (not the $YOUR_AUTHTOKEN placeholder), and run this in Terminal: ngrok config add-authtoken <token>'))
 else ok(L('ngrok 已安装并填写密钥','ngrok is installed and has a token'))
 const claudeApp=existsSync('/Applications/Claude.app'),claude=which('claude')
 if(claudeApp&&claude)ok(L('Claude 桌面版和 claude 命令都在','Claude Desktop and the claude command are both here'))
 else if(claudeApp)todo(L('有 Claude 桌面版，但没有 claude 命令：手机能看历史，不能回复，也看不到运行状态。安装方法见 README','Claude Desktop is here, but the claude command isn’t. Your phone can read past sessions but can’t reply or see their status. See the README to install it'))
 else info(L('没有 Claude 桌面版，手机上不会显示 Claude 会话','No Claude Desktop, so Claude sessions won’t show up on your phone'))
 const hasCodex=existsSync(codex)
 hasCodex?ok(L('Codex（ChatGPT 桌面版）可用','Codex (ChatGPT desktop app) is ready')):info(L('没有找到 ChatGPT 桌面版自带的 Codex，手机上不会显示 Codex 会话','Couldn’t find the Codex that comes with the ChatGPT desktop app, so Codex sessions won’t show up'))
 const agy=existsSync('/Applications/Antigravity.app')
 agy?ok(L('Antigravity 可用，安装后需在应用内手动打开扩展','Antigravity is ready. You’ll turn on its extension in the app after installing')):info(L('没有 Antigravity，手机上不会显示它的会话','No Antigravity, so its sessions won’t show up'))
 if(!claudeApp&&!hasCodex&&!agy)need(L('三种助手都没有找到，装了也没有内容可看','None of the three agents is installed, so there would be nothing to show'))
 const nap=run('/usr/bin/pmset',['-g'])?.match(/^\s*sleep\s+(\d+)/m)?.[1]
 if(nap&&nap!=='0')todo(L('这台 Mac 会在 '+nap+' 分钟后自动睡眠，睡眠后手机连不上。需要长期可用请在系统设置里关闭自动睡眠','This Mac sleeps after '+nap+' min, and your phone can’t connect while it’s asleep. To keep it reachable, turn off automatic sleep in System Settings'))
 const old=installed()
 if(old&&!old.ours)need(L('这台 Mac 上已有另一套 Agent Remote（'+old.script+'），为避免覆盖不会继续','Another copy of Agent Remote is already on this Mac ('+old.script+'). Stopping so it isn’t overwritten'))
 else if(old)info(L('已安装过，网址 '+old.origin+'。再次安装会更新程序，保留手机配对','Already installed at '+old.origin+'. Installing again updates it and keeps your paired phones'))
 return {pass,ngrok,claude,agy,old}
}
const xml=s=>s.replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'})[c])
async function install(){
 const {pass,ngrok,claude,agy,old}=check()
 if(!pass)die(L('先处理上面标 ✗ 的项目，再重新运行','Fix the items marked ✗ above, then run this again'))
 let origin=flag('domain')||old?.origin
 if(!origin)die(L('请提供你自己的 ngrok 固定域名：','Give your own ngrok domain: ')+'bash install.sh install --domain=xxxx.ngrok-free.dev')
 origin='https://'+origin.replace(/^https?:\/\//,'').replace(/\/$/,'').toLowerCase()
 if(!/^https:\/\/([a-z0-9-]+\.)+[a-z]{2,}$/.test(origin))die(L('域名格式不对：','That domain doesn’t look right: ')+origin)
 if(old&&old.origin!==origin&&!rest.includes('--change-domain'))die(L('网址会从 '+old.origin+' 变成 '+origin+'，已配对的手机都要重新添加。确认要换请加 --change-domain','The address would change from '+old.origin+' to '+origin+', and every paired phone would have to be added again. To go ahead, add --change-domain'))
 const port=Number(flag('port'))||old?.port||8765
 if(!Number.isInteger(port)||port<1024||port>65000)die(L('端口无效','Invalid port'))
 if(!old)for(const p of [port,port+1])if(await get('http://127.0.0.1:'+p+'/'))die(L('端口 '+p+' 已被其他程序占用，可加 --port=8775 换一个','Port '+p+' is in use by another program. Add --port=8775 to pick a different one'))

 console.log('\n'+L('开始安装：','Installing:'))
 mkdirSync(data,{recursive:true,mode:0o700});chmodSync(data,0o700)
 const next=app+'.new',last=app+'.previous'
 rmSync(next,{recursive:true,force:true})
 cpSync(join(here,'app'),next,{recursive:true})
 cpSync(join(here,'VERSION'),join(next,'VERSION'))
 rmSync(last,{recursive:true,force:true})
 if(existsSync(app))renameSync(app,last)
 renameSync(next,app)
 ok(L('程序已放到 ','Program copied to ')+app)

 const path=[...new Set([node,ngrok,claude].filter(Boolean).map(dirname)),'/opt/homebrew/bin','/usr/local/bin','/usr/bin','/bin','/usr/sbin','/sbin']
 const vars={PATH:[...new Set(path)].join(':'),AR_NGROK:ngrok,AR_PORT:String(port),...(env.AR_CODEX?{AR_CODEX:env.AR_CODEX}:{}),...(env.AR_LABEL?{HOME:home}:{})}
 const log=join(data,'serve.log')
 mkdirSync(dirname(plist),{recursive:true})
 writeFileSync(plist,`<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
 <key>Label</key><string>${xml(label)}</string>
 <key>ProgramArguments</key><array>${[node,join(app,'local.mjs'),'--serve','--tunnel=ngrok','--origin='+origin].map(s=>'<string>'+xml(s)+'</string>').join('')}</array>
 <key>WorkingDirectory</key><string>${xml(app)}</string>
 <key>EnvironmentVariables</key><dict>${Object.entries(vars).map(([k,v])=>'<key>'+k+'</key><string>'+xml(v)+'</string>').join('')}</dict>
 <key>RunAtLoad</key><true/><key>KeepAlive</key><true/><key>ThrottleInterval</key><integer>10</integer>
 <key>StandardOutPath</key><string>${xml(log)}</string><key>StandardErrorPath</key><string>${xml(log)}</string>
</dict></plist>
`)
 if(run('/usr/bin/plutil',['-lint',plist])===null)die(L('启动项生成失败','Couldn’t create the startup item'))
 ok(L('已设置登录后自动启动','Set to start when you log in'))

 if(agy){
  mkdirSync(sidecar,{recursive:true})
  cpSync(join(here,'app/antigravity-sidecar/main.mjs'),join(sidecar,'main.mjs'))
  writeFileSync(join(sidecar,'sidecar.json'),JSON.stringify({command:node,args:['main.mjs'],restart_policy:'always',display_name:'Agent Remote',
   description:L('让手机端 Agent Remote 查看进度、新建和回复会话，并按你在手机上的确认处理审批。只监听本机，不改设置。','Lets Agent Remote on your phone follow progress, start and reply to sessions, and pass on the approvals you make there. Listens on this Mac only and changes no settings.')}))
  ok(L('Antigravity 扩展已放好','Antigravity extension is in place'))
 }
 if(claude){
  if(claudePlugin(claude))ok(L('Claude 插件已装好：手机消息按你本人的输入处理，已打开的会话重开后生效','Claude plugin installed. Messages from your phone count as your own input. Reopen any Claude sessions that are already open'))
  else todo(L('Claude 插件没装上：消息仍能送达，但会显示为别的会话转来，Claude 不会当作你本人的批准','The Claude plugin didn’t install. Messages still arrive, but as if forwarded from another session, so Claude won’t treat them as your approval'))
 }
 if(loaded()){run('/bin/launchctl',['bootout',target+'/'+label]);for(let i=0;i<20&&loaded();i++)await sleep(300)}
 if(run('/bin/launchctl',['bootstrap',target,plist])===null){await sleep(1500);if(run('/bin/launchctl',['bootstrap',target,plist])===null)die(L('启动失败，请看日志：','Couldn’t start. See the log: ')+log)}
 let up=false
 for(let i=0;i<20&&!up;i++){await sleep(700);up=healthy(await get('http://127.0.0.1:'+port+'/healthz'))}
 if(!up)die(L('服务没有正常启动，请看日志：','The service didn’t start properly. See the log: ')+log)
 ok(L('服务已启动','Service is running')+'\n')
 await sleep(4000)
 const good=await status()
 console.log('\n'+L('接下来由你本人完成：','The rest is for you to do:'))
 const page='http://127.0.0.1:'+(port+1)
 console.log(L('1. 在这台 Mac 打开 '+page+' ，点「添加手机」，用 iPhone 相机扫码。先看到 ngrok 提醒页就点 Visit Site','1. Open '+page+' on this Mac, click “Add phone”, and scan the QR code with your iPhone camera. If ngrok shows a warning page first, tap Visit Site'))
 console.log(L('2. 核对数字后批准，按手机提示启用 Face ID，再从 Safari 分享菜单「添加到主屏幕」','2. Check that the numbers match and approve. Turn on Face ID when the phone asks, then use “Add to Home Screen” in Safari’s Share menu'))
 if(agy)console.log(L('3. 打开 Antigravity 左侧 Scheduled Tasks（旧版叫 Automations），把 Agent Remote 的开关打开'+(old?'；更新后请关一次再打开':'')+'。没看到就切到别的页面再切回来',
  '3. In Antigravity, open Scheduled Tasks on the left (Automations in older versions) and turn on Agent Remote'+(old?'. After an update, turn it off and on again':'')+'. If it’s missing, switch to another page and come back'))
 if(!good)process.exitCode=1
}
// 通道最近一次就绪之后，ngrok 报过的错误编号
function ngrokError(){
 let log='';try{log=readFileSync(join(data,'serve.log'),'utf8').slice(-20000)}catch{}
 return log.slice(Math.max(0,log.lastIndexOf('通道就绪'))).match(/ERR_NGROK_\d+/g)?.at(-1)
}
function unreachable(origin,pub){
 const code=ngrokError(),docs=code&&'https://ngrok.com/docs/errors/'+code.toLowerCase()
 const head=L('外网访问不到 '+origin,'Can’t reach '+origin+' from the internet')
 if(/_10[5-7]$/.test(code))return head+L('。ngrok 密钥无效（'+code+'）。请本人打开 https://dashboard.ngrok.com/get-started/your-authtoken 复制真密钥，在终端运行：ngrok config add-authtoken <密钥>，再重新运行安装命令',
  '. Your ngrok authtoken isn’t valid ('+code+'). Open https://dashboard.ngrok.com/get-started/your-authtoken yourself, copy the real token, run ngrok config add-authtoken <token> in Terminal, then run the install command again')
 if(code)return head+L('。ngrok 报错 '+code+'，原因和处理方法见 '+docs,'. ngrok reported '+code+'. See what it means at '+docs)
 return head+L((pub?'（返回 '+pub.status+'）':'')+'。检查域名是否属于你的 ngrok 账号、是否有别的程序在用 ngrok',(pub?' (got '+pub.status+')':'')+'. Check that the domain belongs to your ngrok account and that nothing else is using ngrok')
}
async function status(){
 const now=installed()
 if(!now?.ours){todo(L('还没有用这个安装包安装','Not installed with this installer yet'));return false}
 let good=true
 const bad=s=>{good=false;console.log('✗ '+s)}
 let version='';try{version=readFileSync(join(app,'VERSION'),'utf8').trim()}catch{}
 console.log(L('当前状态（程序版本 '+version+'）：','Status (version '+version+'):'))
 healthy(await get('http://127.0.0.1:'+now.port+'/healthz'))?ok(L('本机服务正常','The service on this Mac is working')):bad(L('本机服务没有响应，日志：','The service on this Mac isn’t responding. Log: ')+join(data,'serve.log'))
 let pub
 for(let i=0;i<4&&!healthy(pub);i++){if(i)await sleep(3000);pub=await get(now.origin+'/healthz',{'ngrok-skip-browser-warning':'1'})}
 healthy(pub)?ok(L('外网可以访问 ','Reachable from the internet at ')+now.origin):bad(unreachable(now.origin,pub))
 let n=0;try{n=JSON.parse(readFileSync(join(data,'devices.json'),'utf8')).devices.length}catch{}
 n?ok(L('已配对手机 '+n+' 台',n+' phone'+(n===1?'':'s')+' paired')):info(L('还没有配对手机，管理页：','No phones paired yet. Device management: ')+'http://127.0.0.1:'+(now.port+1))
 if(existsSync(sidecar))await extension()?ok(L('Antigravity 扩展已连上','Antigravity extension is connected')):todo(L('Antigravity 扩展没连上：确认应用开着，并在左侧 Scheduled Tasks（或 Automations）里打开 Agent Remote','Antigravity extension isn’t connected. Make sure the app is open and Agent Remote is on under Scheduled Tasks (or Automations)'))
 return good
}
function uninstall(){
 const now=installed()
 if(now&&!now.ours)die(L('这台 Mac 上的 Agent Remote 不是用这个安装包装的，不会删除：','Agent Remote on this Mac wasn’t installed with this installer, so it won’t be removed: ')+now.script)
 if(!now&&!existsSync(app))return info(L('没有安装，无需卸载','Nothing to uninstall'))
 if(now){if(loaded())run('/bin/launchctl',['bootout',target+'/'+label]);rmSync(plist,{force:true});ok(L('已停止服务并取消自动启动','Service stopped and removed from startup'))}
 if(existsSync(sidecar))todo(L('Antigravity 扩展请先在左侧 Scheduled Tasks（或 Automations）里关闭，再手动删除文件夹：','Turn off the Antigravity extension under Scheduled Tasks (or Automations), then delete this folder yourself: ')+sidecar)
 const claude=which('claude')
 if(claude&&existsSync(join(app,'claude-input/install.mjs')))claudePlugin(claude,'--remove')?ok(L('Claude 插件已移除','Claude plugin removed')):todo(L('Claude 插件没有移除，可运行：','The Claude plugin wasn’t removed. Run: ')+'claude plugin uninstall ar-input@agent-remote-input')
 for(const d of [app,app+'.previous',app+'.new'])rmSync(d,{recursive:true,force:true})
 ok(L('程序已删除','Program removed'))
 info(L('手机配对和任务记录仍在 '+data+'，重新安装可继续用。确定不要了再自己删除','Paired phones and task records are still in '+data+' and will work if you reinstall. Delete that folder yourself if you no longer need them'))
}
if(command==='check')process.exitCode=check().pass?0:1
else if(command==='install')await install()
else if(command==='status')process.exitCode=await status()?0:1
else if(command==='uninstall')uninstall()
else die(L('可用命令：check、install、status、uninstall','Commands: check, install, status, uninstall'))
