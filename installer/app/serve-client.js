// 常驻模式的手机端：设备密钥长期保存在本机（建议加到主屏幕），每次打开用 Face ID 解锁；解锁凭据只在内存中。
const phoneMode=true
const NO_PASSKEY=__NO_PASSKEY__
const toHex=bytes=>Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('')
const unhex=s=>Uint8Array.from(s.match(/../g),x=>parseInt(x,16))
const encoder=new TextEncoder()
// 分段转码，避免上传大块时超出参数个数上限
const b64=buf=>{const a=new Uint8Array(buf);let s='';for(let i=0;i<a.length;i+=32768)s+=String.fromCharCode(...a.subarray(i,i+32768));return btoa(s)}
const unb64=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0))
const unb64url=s=>unb64(s.replace(/-/g,'+').replace(/_/g,'/')+'==='.slice((s.length+3)%4))
let stored=JSON.parse(localStorage.getItem('ar-device')||'null'),paired=false,ended=false,invitation,sessionToken=null,faceOpts=null
async function exchange(endpoint,secret,data,wait=20000,id=null,attempt,controller){
 const key=await crypto.subtle.importKey('raw',unhex(secret),'AES-GCM',false,['encrypt','decrypt'])
 const iv=crypto.getRandomValues(new Uint8Array(12))
 const bytes=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:encoder.encode(endpoint)},key,encoder.encode(JSON.stringify({...data,ts:Date.now()})))
 const r=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json','ngrok-skip-browser-warning':'1'},body:JSON.stringify({device:id,attempt,iv:toHex(iv),box:b64(bytes)}),signal:controller?controller.signal:AbortSignal.timeout(wait)})
 if(r.status===401){sessionToken=null;throw Object.assign(Error(),{locked:true})}
 if(!r.ok)throw Object.assign(Error(),{status:r.status})
 if(controller&&r.headers.get('content-type')?.includes('application/x-ndjson'))return frames(r,key,toHex(iv),controller)
 const result=await r.json()
 const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:unhex(result.iv),additionalData:encoder.encode('reply:'+toHex(iv))},key,unb64(result.box))
 if(ended)throw Error()
 return JSON.parse(new TextDecoder().decode(plain))
}
const call=(path,extra={},wait)=>exchange('/read',stored.key,{path,session:sessionToken,...extra},wait,stored.id)
const standalone=navigator.standalone||matchMedia('(display-mode: standalone)').matches
let ticket='',ticketUntil=0,verifying=false
function resetView(){
 stopHistory();stopFeed();stopSessionWatch()
 paired=false;sessionToken=null;epoch++;rows=[];projects=[];snapshot=null
 sheet.close();sheet.replaceChildren()
}
function homeEntry(message=''){
 phoneScreen(T('恢复手机访问'),message||T('在 Mac 管理页找到这台手机，点「生成接续码」，输入显示的 12 位数字。'),{button:T('继续'),note:standalone?T('也可粘贴 Safari「设备」页的接续码。首次使用请在 Mac 添加手机。'):T('首次使用请在 Mac 管理页点「添加手机」，用相机扫码。')})
 $('#face').insertAdjacentHTML('beforebegin','<input id="handoff" aria-label="'+T('接续码')+'" inputmode="numeric" placeholder="'+T('输入或粘贴接续码')+'" autocapitalize="off" autocomplete="off" spellcheck="false">')
 $('#face').onclick=()=>prepareHome($('#handoff').value.replace(/\s/g,''))
}
function homeControls(){
 if(standalone||!ticket)return ''
 return heading(T('主屏幕'))+card('<div class="panel">'+T('现在可通过 Safari 分享菜单添加到主屏幕。已有图标可复制接续码后在图标里粘贴。')+'<button class="sub full" onclick="copyTicket(this)">'+T('复制接续码')+'</button><div class="minor">'+T('10 分钟内有效，仅限本人使用。过期后刷新 Safari 并解锁。')+'</div></div>')
}
async function copyTicket(btn){
 if(Date.now()>=ticketUntil){btn.textContent=T('已过期，请刷新 Safari 并解锁');return}
 try{await navigator.clipboard.writeText(ticket);btn.textContent=T('已复制，请从主屏幕打开')}
 catch{prompt(T('请复制接续码'),ticket)}
}
async function prepareHome(code){
 if(!/^([0-9]{12}|[a-f0-9]{48})$/.test(code))return homeEntry(T('请输入 Mac 上的 12 位数字，或粘贴完整接续码。'))
 phoneScreen(T('正在接续'),T('正在连接 Mac…'))
 try{
  const keys=await crypto.subtle.generateKey({name:'ECDH',namedCurve:'P-256'},false,['deriveBits'])
  const pub=b64(await crypto.subtle.exportKey('raw',keys.publicKey))
  const r=await fetch('/prepare-home',{method:'POST',headers:{'Content-Type':'application/json','ngrok-skip-browser-warning':'1'},body:JSON.stringify({device:code,pub,browser:!standalone}),signal:AbortSignal.timeout(20000)})
  if(r.status===410)return homeEntry(T('接续码有误、已使用或已过期，请在 Mac 管理页重新生成。'))
  if(!r.ok)throw Error()
  const o=await r.json()
  const peer=await crypto.subtle.importKey('raw',unb64(o.pub),{name:'ECDH',namedCurve:'P-256'},false,[])
  const bits=await crypto.subtle.deriveBits({name:'ECDH',public:peer},keys.privateKey,256)
  o.key=toHex(new Uint8Array(await crypto.subtle.digest('SHA-256',bits)))
  o.code=code
  faceButton('home',o)
 }catch{phoneScreen(T('连接中断'),T('未能连接 Mac，请重试。'),{button:T('重试')});$('#face').onclick=()=>prepareHome(code)}
}
let receiptRetries=0
async function phoneApi(path,signal){
 const key=pendingKey(),id=path==='/list'&&sessionStorage.getItem(key)
 const data=signal&&path.startsWith('/history?')
  ?await exchange('/read',stored.key,{path,session:sessionToken},0,stored.id,null,{signal})
  :await call(path)
 if(id&&paired&&key===pendingKey()){
  const receipt=await call('/task/receipt',{requestId:id})
  if(paired&&key===pendingKey()&&sessionStorage.getItem(key)===id){
   const created=route()==='new'&&receipt.ok
   const row=created&&data.rows.find(x=>x.key===receipt.key&&x.project===location.hash.split('/')[1])
   if(row)history.replaceState({internal:true},'','#chat/'+row.key)
   if((receipt.pending||created&&!row)&&++receiptRetries<=12)setTimeout(()=>{if(paired&&pendingKey()===key&&sessionStorage.getItem(key)===id)refresh(true)},2500)
   else{sessionStorage.removeItem(key);receiptRetries=0}
  }
 }
 if(data.unavailable)throw Object.assign(Error(),{unavailable:true})
 return data
}
// 只发附件时服务会补一句中文；英文界面由手机先补上，避免助手改用中文回答
const withText=(text,files)=>text||(lang==='en'&&files?.length?T('请查看附件。'):text)
const withFiles=files=>files?.length?{files}:{}
// 每次按发送只生成一个编号。丢失响应时只查收据，绝不重发正文。
const pendingKey=()=> 'ar-submit:'+stored.id+':'+location.hash
async function submitTask(path,data){
 const key=pendingKey(),requestId=data.requestId
 receiptRetries=0
 sessionStorage.setItem(key,requestId)
 let result
 try{result=await call(path,data,45000)}
 catch(e){
  if(e.locked)throw e
  result=await call('/task/receipt',{requestId})
 }
 for(let i=0;result.pending&&i<8;i++){
  await new Promise(resolve=>setTimeout(resolve,1500))
  result=await call('/task/receipt',{requestId})
 }
 if(!result.pending&&paired&&!document.hidden&&sessionStorage.getItem(key)===requestId)sessionStorage.removeItem(key)
 return result
}
// choice 是手机上选的模型和强度；不带时沿用会话设置。不带 key 查询的是新建会话可选的模型。
const phonePreview=(key,id)=>call('/preview',{key,id},60000)
const phoneModels=(key,agent)=>call('/models',{key,agent})
const phoneCreate=(agent,project,target,text,requestId,files,choice)=>submitTask(agent==='Antigravity'?'/antigravity/create':'/codex/create',{project,target,text:withText(text,files),requestId,...withFiles(files),...choice})
const phoneChoices=key=>call('/choices',{key})
const phoneWake=key=>call('/wake',{key},45000)
const phoneSend=(key,text,files,choice)=>submitTask('/send',{key,text:withText(text,files),requestId:crypto.randomUUID(),...withFiles(files),...choice})
// 附件按 128 KB 分块，直接发送密文二进制（明文为 4 字节头长度 + JSON 头 + 文件块）。
// 断网、超时或中转返回 5xx 时退避重传同一块，服务端对已收过的块幂等。target 为 {key} 或新建会话时的 {project,target}。
async function uploadChunk(meta,bytes){
 const key=await crypto.subtle.importKey('raw',unhex(stored.key),'AES-GCM',false,['encrypt','decrypt'])
 const iv=crypto.getRandomValues(new Uint8Array(12))
 const head=encoder.encode(JSON.stringify({...meta,path:'/upload',session:sessionToken,ts:Date.now()}))
 const plain=new Uint8Array(4+head.length+bytes.length)
 new DataView(plain.buffer).setUint32(0,head.length);plain.set(head,4);plain.set(bytes,4+head.length)
 const box=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:encoder.encode('/upload')},key,plain)
 const r=await fetch('/upload',{method:'POST',headers:{'Content-Type':'application/octet-stream','ngrok-skip-browser-warning':'1','X-AR-Device':stored.id,'X-AR-IV':toHex(iv)},body:box,signal:AbortSignal.timeout(90000)})
 if(r.status===401){sessionToken=null;throw Object.assign(Error(),{locked:true})}
 if(!r.ok)throw Object.assign(Error(),{status:r.status})
 const result=await r.json()
 const out=await crypto.subtle.decrypt({name:'AES-GCM',iv:unhex(result.iv),additionalData:encoder.encode('reply:'+toHex(iv))},key,unb64(result.box))
 return JSON.parse(new TextDecoder().decode(out))
}
async function phoneUpload(target,file,onProgress){
 const upload=toHex(crypto.getRandomValues(new Uint8Array(16))),size=file.size,CHUNK=128*1024
 for(let seq=0,at=0;at<size;seq++){
  const part=new Uint8Array(await file.slice(at,at+CHUNK).arrayBuffer())
  let r
  for(let tries=0;;tries++){
   try{r=await uploadChunk({...target,upload,name:file.name,size,seq},part);break}
   catch(e){
    if(ended||e.locked||e.status&&e.status<500||tries>=5)throw e
    await new Promise(ok=>setTimeout(ok,Math.min(8000,1000*2**tries)))
   }
  }
  if(!r.ok)throw Error(r.reason||T('上传失败'))
  at+=part.length;onProgress(at/size)
  if(r.file)return r.file
 }
 throw Error(T('上传未完成'))
}
// 图片在手机上先缩到长边 2048 像素并转 JPEG，只在确实变小时使用。GIF、SVG 和无法解码的格式原样上传。
async function shrinkImage(file){
 if(!/^image\/(jpeg|png|heic|heif|webp)$/i.test(file.type)||file.size<400*1024)return file
 try{
  const img=await createImageBitmap(file)
  const scale=Math.min(1,2048/Math.max(img.width,img.height))
  const canvas=document.createElement('canvas')
  canvas.width=Math.round(img.width*scale);canvas.height=Math.round(img.height*scale)
  const g=canvas.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,canvas.width,canvas.height);g.drawImage(img,0,0,canvas.width,canvas.height)
  img.close?.()
  const blob=await new Promise(ok=>canvas.toBlob(ok,'image/jpeg',0.82))
  if(!blob||blob.size>=file.size)return file
  return new File([blob],file.name.replace(/\.[^.]*$/,'')+'.jpg',{type:'image/jpeg'})
 }catch{return file}
}
// 同一条加密请求持续接收状态，切换页面或任务时关闭旧连接。
let activeFeed
function stopFeed(){activeFeed?.abort();activeFeed=null}
async function* frames(response,key,id,controller){
 const reader=response.body.getReader(),decoder=new TextDecoder()
 let buffer='',seq=0
 try{
  for(;;){
   const timer=setTimeout(()=>controller.abort(),35000)
   let chunk
   try{chunk=await reader.read()}finally{clearTimeout(timer)}
   if(chunk.done)return
   buffer+=decoder.decode(chunk.value,{stream:true})
   let end
   while((end=buffer.indexOf('\n'))>=0){
    const frame=JSON.parse(buffer.slice(0,end))
    buffer=buffer.slice(end+1)
    const bytes=await crypto.subtle.decrypt({name:'AES-GCM',iv:unhex(frame.iv),additionalData:encoder.encode('stream:'+id+':'+seq++)},key,unb64(frame.box))
    const data=JSON.parse(new TextDecoder().decode(bytes))
    if(!data.heartbeat)yield data
   }
  }
 }finally{await reader.cancel().catch(()=>{})}
}
function progressReader(path,params,here){
 stopFeed()
 let stream,controller,opened,fallback=0
 return async function next(){
  if(Date.now()<fallback){
   await new Promise(resolve=>setTimeout(resolve,8000))
   if(!here())throw Error()
   return call(path,params)
  }
  try{
   if(!stream){
    opened=Date.now()
    controller=activeFeed=new AbortController()
    const timer=setTimeout(()=>controller.abort(),25000)
    try{
     stream=await exchange('/read',stored.key,{path,...params,session:sessionToken,stream:true},0,stored.id,null,controller)
    }finally{clearTimeout(timer)}
   }
   const item=await stream.next()
   if(item.done){
    if(Date.now()-opened<230000||!here())throw Error()
    stream=null
    return next()
   }
   const state=item.value.state||item.value.task?.state
   if(state==='error'||state==='done'||item.value.unavailable){
    controller.abort()
    stream=null
   }
   return item.value
  }catch(e){
   controller.abort()
   stream=null
   if(e.locked||!here())throw e
   fallback=Date.now()+90000
   return call(path,params)
  }
 }
}
// 解锁、连接、配对和出错共用一屏：图标与标题居中，操作放在底部。等待时图标里的光标闪烁。
const gateLogo='<svg class="gate-logo" viewBox="0 0 180 180" aria-hidden="true"><rect width="180" height="180" rx="41" fill="#121315"/><path fill="#fff" d="M80 41H100L144 139H121L90 69 59 139H36Z"/><path class="cursor" fill="#fff" d="M76 125h28v14H76Z"/></svg>'
const faceIcon='<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 8V6a3 3 0 0 1 3-3h2M16 3h2a3 3 0 0 1 3 3v2M21 16v2a3 3 0 0 1-3 3h-2M8 21H6a3 3 0 0 1-3-3v-2M8.300 9v1.500M15.700 9v1.500M12.200 9v3.600h-1M8.800 15.300c1.800 1.500 4.600 1.500 6.400 0"/></svg>'
function phoneScreen(title,desc,{code='',button='',note=T('可查看 Claude、Codex 和 Antigravity 的本地项目，发送权限由 Mac 管理')}={}){
 // 等待中的画面会反复调用，内容没变就不重建，避免光标动画被打断
 const same=[title,desc,code].join('|'),old=$('.gate')
 if(!button&&old?.dataset.view===same)return
 app.innerHTML='<main class="gate'+(button?'':' busy')+'"><div class="gate-body">'+gateLogo+'<h1>'+title+'</h1><p>'+desc+'</p>'+
  (code?'<div class="gate-code">'+code+'</div>':'')+'</div><div class="gate-foot">'+
  (button?'<button class="primary full" id="face">'+(button.includes('Face ID')?faceIcon:'')+button+'</button>':'')+'<div class="minor">'+note+'</div></div></main>'
 $('.gate').dataset.view=same
}
// Safari 要求 Face ID 调用发生在点击里，所以先取好挑战，点击时立即调用
function faceButton(kind,o){
 faceOpts={kind,o,at:Date.now()}
 const create=kind==='create'
 phoneScreen(create?T('启用 Face ID'):'Agent Remote',create?T('以后每次打开都用 Face ID 验证，手机被别人拿到也打不开。'):T('用 Face ID 验证后查看 Mac 上的项目。'),{button:create?T('启用 Face ID'):T('用 Face ID 解锁')})
 $('#face').onclick=()=>face()
}
function rememberHome(candidate){
 localStorage.setItem('ar-device',JSON.stringify(candidate))
 stored=candidate
 localStorage.removeItem('ar-activating')
 document.cookie='ar-home=; Max-Age=0; Path=/; Secure; SameSite=Strict'
}
async function face(){
 const {kind,o,at}=faceOpts||{}
 if(!o||Date.now()-at>100000){faceOpts=null;return kind==='home'?prepareHome(o.code):connectPhone()}
 faceOpts=null;verifying=true
 let step='face'
 $('#face').disabled=true
 try{
  if(kind==='create'){
   const cred=await navigator.credentials.create({publicKey:{challenge:unb64(o.challenge),rp:{id:o.rpId,name:'Agent Remote'},
    user:{id:encoder.encode(o.user),name:'Agent Remote',displayName:T('Agent Remote 手机')},pubKeyCredParams:[{type:'public-key',alg:-7}],
    authenticatorSelection:{authenticatorAttachment:'platform',userVerification:'required',residentKey:'preferred'},attestation:'none',timeout:60000}})
   const r=cred.response,key=r.getPublicKey?.()
   if(!key)throw Error(T('此设备不支持'))
   step='network'
   const d=await call('/passkey-register',{id:cred.id,publicKey:b64(key),alg:r.getPublicKeyAlgorithm(),clientDataJSON:b64(r.clientDataJSON)})
   if(!d.ok)throw Object.assign(Error(),{invalid:true})
  }else{
   const a=await navigator.credentials.get({publicKey:{challenge:unb64(o.challenge),rpId:o.rpId,
    allowCredentials:[{type:'public-key',id:unb64url(o.credential)}],userVerification:'required',timeout:60000}})
   const r=a.response
   step='network'
   const proof={id:a.id,authenticatorData:b64(r.authenticatorData),clientDataJSON:b64(r.clientDataJSON),signature:b64(r.signature)}
   const candidate={id:o.id,key:o.key}
   if(kind==='home')localStorage.setItem('ar-activating',JSON.stringify(candidate))
   const d=kind==='home'?await exchange('/activate-home',o.key,proof,20000,o.code,o.id):await call('/unlock',{...proof,prepareHome:!standalone})
   if(!d.ok)throw Object.assign(Error(),{invalid:true})
   if(kind==='home')rememberHome(candidate)
   if(d.ticket){
    ticket=d.ticket;ticketUntil=Date.now()+600000
    document.cookie='ar-home='+ticket+'; Max-Age=600; Path=/; Secure; SameSite=Strict'
   }
   sessionToken=d.session
  }
 }catch(e){
  if(ended)return
  if(kind==='home'&&(e.invalid||e.status===410))localStorage.removeItem('ar-activating')
  if(kind==='home'&&e.status===410)return homeEntry(T('接续码已失效，请在 Mac 管理页重新生成。'))
  if(step==='face'||e.invalid)phoneScreen(T('未完成验证'),T('Face ID 已取消、不可用或验证未通过。'),{button:T('重试')})
  else if(e.status===403)phoneScreen(T('请求被拒绝'),T('请检查手机时间和网络，再重试。配对记录已保留。'),{button:T('重试')})
  else phoneScreen(T('连接中断'),T('没有收到 Mac 的确认，请检查网络后重试。'),{button:T('重试')})
  $('#face').onclick=()=>kind==='home'&&!localStorage.getItem('ar-activating')?prepareHome(o.code):connectPhone()
  return
 }finally{verifying=false}
 connectPhone()
}
let checking=false,poll,misses=0,pairClient,sessionWatch,watchRetry=0
function stopSessionWatch(){
 sessionWatch?.abort()
 sessionWatch=null
}
async function watchSession(){
 if(sessionWatch||!paired||document.hidden||ended)return
 const controller=sessionWatch=new AbortController(),opened=Date.now()
 const timer=setTimeout(()=>controller.abort(),25000)
 try{
  const feed=await exchange('/read',stored.key,{path:'/check',session:sessionToken,stream:true},0,stored.id,null,controller)
  clearTimeout(timer)
  for await(const status of feed){
   if(status.locked||status.state!=='ready')break
  }
 }catch{}finally{
  clearTimeout(timer)
  if(sessionWatch===controller){
   stopSessionWatch()
   if(Date.now()-opened<230000)watchRetry=Date.now()+120000
   if(paired&&!document.hidden&&!ended)connectPhone()
  }
 }
}
async function connectPhone(){
 if(ended||document.hidden||checking||verifying)return;clearTimeout(poll);checking=true
 stopSessionWatch()
 let next=8000
 try{
  // 接续成功但回包丢失时，先向 Mac 核对，再替换原配对。
  const candidate=JSON.parse(localStorage.getItem('ar-activating')||'null')
  if(candidate){
   try{
    const check=await exchange('/read',candidate.key,{path:'/check'},20000,candidate.id)
    if(check.state==='ready')rememberHome(candidate)
   }catch(e){
    if(e.status!==410)throw e
    localStorage.removeItem('ar-activating')
   }
  }
  if(invitation&&!stored){
   const client=pairClient??=toHex(crypto.getRandomValues(new Uint8Array(32)))
   const data=await exchange('/pair',invitation,{client,name:/iPhone/.test(navigator.userAgent)?'iPhone':T('手机')})
   stored={id:data.id,key:client};localStorage.setItem('ar-device',JSON.stringify(stored));invitation=null
  }
  if(!stored){
   next=0
   const code=standalone&&document.cookie.match(/(?:^|; *)ar-home=([a-f0-9]{48})(?:;|$)/)?.[1]
   if(code)await prepareHome(code)
   else homeEntry()
   return
  }
  const d=await call('/check')
  misses=0
  if(d.state==='pending'){phoneScreen(T('核对配对码'),T('与 Mac 管理页显示的数字一致后，在 Mac 上点“批准”。'),{code:d.code});next=1600}
  else if(d.state==='needs-passkey'){faceButton('create',await call('/passkey-options'));next=0}
  else if(d.locked){resetView();faceButton('get',await call('/unlock-options'));next=0}
  else if(!paired){paired=true;phoneScreen(T('正在打开'),T('正在读取 Mac 上的项目…'));await refresh(true)}
  if(paired&&d.state==='ready'&&!d.locked&&Date.now()>=watchRetry&&!document.hidden){
   next=0
   watchSession()
  }
 }catch(e){
  if(ended)return
  if(e.status===410||e.status===403){
   resetView();next=0
   if(e.status===410&&invitation&&stored){stored=null;next=10;return}
   phoneScreen(e.status===410?T('设备暂不可用'):T('请求被拒绝'),e.status===410?T('请检查 Mac 管理页的设备授权。如已撤销，请重新扫码。'):T('请检查手机时间和网络。配对记录已保留。'),{button:T('重试')})
   $('#face').onclick=()=>connectPhone()
   {
    $('#face').insertAdjacentHTML('afterend','<button class="sub full" id="restore">'+T('使用接续码恢复')+'</button>')
    $('#restore').onclick=()=>homeEntry()
   }
   return
  }
  if(e.locked){next=10;return}
  if(++misses>=4){resetView();phoneScreen(T('连不上 Mac'),T('请确认 Mac 开着、没有睡眠并已联网。本页会继续尝试。'));next=5000}
  else if(!paired){phoneScreen(T('正在连接'),T('请稍候…'));next=1600}
  else next=3000
 }finally{
  checking=false
  if(!ended&&next)poll=setTimeout(connectPhone,next)
 }
}

// 保留同一请求的勾选状态。审批挑战只对这张卡有效，刷新挑战时不重建界面。
function approvalCard(live,card,key,tag){
 const old=live.querySelector('.approval')
 if(old?.request.token===card.token){old.request=card;return}
 const choice=card.kind==='choice',files=card.kind==='files',own=card.kind==='permission'
 const panel=document.createElement('section')
 panel.className='approval'
 panel.request=card
 // Antigravity 会一直等，没有截止时间
 const due=card.until?new Date(card.until).toLocaleTimeString(locale(),{hourCycle:'h23'}):''
 const expiry=!due?'':choice?T`${due} 前处理，逾期跳过`:card.cancelTurn?T`${due} 前处理，逾期取消整轮`:T`${due} 前处理，逾期拒绝`
 const title=choice?T('需要你选择'):files?T('允许修改文件？'):own?{command:T('允许执行命令？'),read_file:T('允许读取文件？'),write_file:T('允许写入文件？')}[card.action]||T('允许这项操作？'):T('允许执行命令？')
 let body=''
 if(choice){
  body=card.questions.map((q,i)=>'<fieldset><legend>'+esc(q.question)+(q.multi?T('（可多选）'):'')+'</legend>'+q.options.map((o,j)=>
   '<label><input type="'+(q.multi?'checkbox':'radio')+'" name="pick'+i+'" value="'+j+'"><span><b>'+esc(o.label)+'</b>'+(o.description?'<small>'+esc(o.description)+'</small>':'')+'</span></label>').join('')+'</fieldset>').join('')
 }else if(card.kind==='command'){
  body='<small>'+T`执行目录 · ${esc(card.cwd)}`+'</small><pre>'+esc(card.command)+'</pre>'
 }else if(own){
  // 目标以外的参数一并列出，例如将写入的内容
  const names={Content:T('写入内容'),CommandLine:T('命令'),Path:T('路径'),BypassSandbox:T('不经沙盒运行'),Overwrite:T('覆盖原文件')}
  body=(['command','read_file','write_file'].includes(card.action)?'':'<small>'+T`操作类型 · ${card.action?esc(card.action):T('未注明')}`+'</small>')+'<pre>'+esc(card.target)+'</pre>'+
   card.detail.map(([k,v])=>v==='true'?'<small>'+esc(names[k]||k)+'</small>':'<details open><summary>'+esc(names[k]||k)+'</summary><pre>'+esc(v)+'</pre></details>').join('')
 }else{
  body=card.changes.map(c=>'<details open><summary>'+({add:T('新增'),delete:T('删除'),update:T('修改')}[c.kind.type]||T('变更'))+' · '+esc(c.path)+(c.kind.move_path?' → '+esc(c.kind.move_path):'')+'</summary><pre>'+esc(c.diff||T('（无文本差异）'))+'</pre></details>').join('')
 }
 panel.innerHTML='<h2>'+icon(choice?'ask':'auth',20)+title+'</h2>'+
  (expiry?'<small>'+esc(expiry)+'</small>':'')+(card.reason?'<p>'+esc(card.reason)+'</p>':'')+body+
  '<div class="btns"><button class="sub">'+(choice?T('跳过'):card.cancelTurn?T('取消整轮'):T('拒绝'))+'</button><button class="primary">'+(choice?T('提交选择'):T('仅允许这次'))+'</button></div><small role="status">'+(choice?'':T('允许前将用通行密钥验证身份'))+'</small>'
 live.replaceChildren(panel)
 const [no,yes]=panel.querySelectorAll('button'),status=panel.querySelector('[role=status]')
 // 每题一组选中的序号
 const chosen=()=>[...panel.querySelectorAll('fieldset')].map(f=>[...f.querySelectorAll('input:checked')].map(el=>Number(el.value)))
 yes.disabled=choice
 panel.onchange=()=>{yes.disabled=chosen().some(p=>!p.length)}
 no.onclick=()=>submit('decline')
 yes.onclick=()=>submit(choice?'answer':'accept')
 async function submit(action){
  const o=panel.request
  for(const el of panel.querySelectorAll('button,input'))el.disabled=true
  let proof,submitted=false
  try{
   if(action==='accept'){
    status.textContent=T('请验证身份…')
    const a=await navigator.credentials.get({publicKey:{challenge:unb64(o.challenge),rpId:o.rpId,
     allowCredentials:[{type:'public-key',id:unb64url(o.credential)}],userVerification:'required',timeout:60000}})
    const r=a.response
    proof={id:a.id,authenticatorData:b64(r.authenticatorData),clientDataJSON:b64(r.clientDataJSON),signature:b64(r.signature)}
   }
   if(!panel.isConnected||document.hidden||!paired)return
   submitted=true
   status.textContent=T('正在提交…')
   const result=await call(key.startsWith('ag')?'/decision':'/codex/decision',{key,tag,token:o.token,action,proof,picks:key.startsWith('ag')?chosen():chosen().flat()})
   if(result.ok){status.textContent=T('已提交，正在同步…');return}
   status.textContent=T(result.reason)||T('请刷新后核对状态')
  }catch{status.textContent=submitted?T('未确认提交结果，请核对最新状态'):T('未完成验证，本次未授权')}
  for(const el of panel.querySelectorAll('button,input'))el.disabled=false
  if(choice)panel.onchange()
 }
}

// 时间均按手机所在时区显示，Claude 的历史记录不推算重置时间。
async function loadUsage(el){
 const stamp=ms=>new Date(ms).toLocaleString(locale(),{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'})
 function meter(label,w){
  const known=Number.isFinite(w?.used)&&(!w.reset||w.reset>Date.now())
  const value=known?w.used:0
  return '<div class="'+(value>=100?'full-limit':value>=80?'near':'')+'"><div class="flex">'+label+'<b>'+(known?value+'%':'—')+'</b></div>'+
   (known?'<progress aria-label="'+T`${label}已用`+'" max="100" value="'+value+'"></progress>':'')+
   (known&&w.reset?'<small>'+T`${stamp(w.reset)} 重置`+'</small>':known?'':'<small>'+T('暂无有效数据')+'</small>')+'</div>'
 }
 function section(name,data,history){
  return '<div class="quota"><div class="flex"><strong>'+name+'</strong><small>'+
   (data?history?T`上次记录 ${stamp(data.at)}`:T`查询于 ${stamp(data.at)}`:T('暂时无法读取'))+'</small></div>'+
   '<div class="quota-grid">'+meter(T('5 小时'),data?.five)+meter(T('每周'),data?.week)+'</div>'+
   (history?'<p class="minor">'+T('来自 Claude 桌面版的历史记录，非实时用量。')+'</p>':'')+'</div>'
 }
 // Antigravity 目前只有 Gemini 模型的每周额度，没有 5 小时一项。
 function weekly(name,data){
  return '<div class="quota"><div class="flex"><strong>'+name+'</strong><small>'+(data?T`查询于 ${stamp(data.at)}`:T('暂不可用'))+'</small></div>'+
   (data?'<div class="quota-grid" style="grid-template-columns:1fr">'+meter(T('Gemini 模型每周'),data.week)+'</div>':
    '<p class="minor">'+T('需要 Mac 上的 Antigravity 保持打开才能读取。')+'</p>')+'</div>'
 }
 try{
  const data=await call('/usage')
  if(!el.isConnected||!paired)return
  el.innerHTML=section('Claude',data.claude,true)+weekly('Antigravity',data.antigravity)+section('Codex',data.codex,false)
  if(data.ngrok){
   const area=document.createElement('div')
   area.className='quota traffic'
   el.append(area)
   renderTraffic(area,data.ngrok,stamp)
  }
 }catch{
  if(el.isConnected)el.innerHTML=empty(T('读取额度失败，请刷新重试'))
 }
}

function renderTraffic(area,n,stamp){
 if(n.unavailable){area.textContent=T('ngrok 用量暂不可用');return}
 const count=v=>v.toLocaleString(locale())
 const mb=v=>(v/1e6).toLocaleString(locale(),{maximumFractionDigits:2})+' MB'
 const tone=v=>v>=90?'full-limit':v>=70?'near':''
 function bar(label,amount,total,detail){
  const ratio=amount*100/total
  const pct=Math.floor(ratio*10)/10
  return '<div class="'+tone(ratio)+'"><div class="flex">'+label+'<b>'+pct+'%</b></div>'+
   '<progress aria-label="'+T`${label}已用`+'" max="100" value="'+Math.min(ratio,100)+'"></progress><small>'+detail+'</small></div>'
 }
 const peak=100*Math.max(n.requests/n.requestLimit,n.bytes/n.byteLimit)
 const start=new Date(n.reset)
 const reset=lang==='zh'?start.getUTCMonth()+1+' 月 1 日':start.toLocaleDateString(locale(),{month:'short',day:'numeric',timeZone:'UTC'})
 const note=n.failed?T('部分统计缺失，请重新校准'):n.partial?T`仅统计 ${stamp(n.since)} 起的用量，校准后显示余额`:
  T`约剩 ${count(Math.max(0,n.requestLimit-n.requests))} 次 · ${mb(Math.max(0,n.byteLimit-n.bytes))}`
 const forecast=n.runway==null||peak>=100?'':n.runway*86400000>=n.reset-n.at?T('按近期速度可用至重置'):
  n.runway===0?T('按近期速度预计不足 1 天'):T`按近期速度预计还可用 ${n.runway} 天`
 const warning=peak>=100?T('已达参考额度'):peak>=90?T('额度即将用尽'):peak>=70?T('用量已达 70%'):''
 area.innerHTML='<div class="flex"><strong>ngrok <span class="online">'+T('● 在线')+'</span></strong><small>'+T`本地估算 · ${stamp(n.at)}`+'</small></div>'+
  '<div class="quota-grid">'+bar(T('月请求'),n.requests,n.requestLimit,T`${count(n.requests)} / ${count(n.requestLimit)} 次`)+
  bar(T('出站流量'),n.bytes,n.byteLimit,mb(n.bytes)+' / 1 GB')+'</div>'+
  '<p class="minor">'+(warning?'<strong style="font-size:inherit" class="alert '+tone(peak)+'">'+warning+' · </strong>':'')+note+'</p>'+
  (forecast?'<p class="minor">'+forecast+'</p>':'')+
  '<div class="flex"><small>'+T`${reset} 重置（UTC）`+(n.calibrated?' · '+T('已校准'):'')+'</small>'+
  (n.canEdit?'<button class="link">'+T('校准用量')+'</button>':'')+'</div>'+
  '<small>'+T('请求上限为免费版参考值，以账户后台为准。')+'</small>'
 if(n.canEdit)area.querySelector('button').onclick=()=>calibrateTraffic(area,n,stamp)
}
function calibrateTraffic(area,n,stamp){
 sheet.innerHTML='<form class="calibrate"><h2>'+T('校准 ngrok 用量')+'</h2>'+
  '<p class="minor">'+T`从 ${'<a href="https://dashboard.ngrok.com/usage" target="_blank" rel="noopener noreferrer">'+T('ngrok 用量后台 ↗')+'</a>'} 填入本月累计已用量。保存后，所有配对设备从此数值继续累计。`+'</p>'+
  (n.calibrated?'<p class="minor">'+T`上次校准 ${stamp(n.calibrated)}`+'</p>':'')+
  '<label>'+T('请求次数（Reqs）')+'<input name="requests" inputmode="numeric" required autocomplete="off" placeholder="'+T('填入本月请求总数')+'"></label>'+
  '<label>'+T('出站流量（Transfer out，MB）')+'<input name="mb" inputmode="decimal" required autocomplete="off" placeholder="'+T('填入已用 MB，支持小数')+'"></label>'+
  '<div role="status"></div><div class="flex btns"><button type="button" class="sub">'+T('取消')+'</button><button class="primary">'+T('保存校准')+'</button></div></form>'
 const form=sheet.querySelector('form'),status=form.querySelector('[role=status]'),save=form.querySelector('.primary')
 form.querySelector('.sub').onclick=()=>sheet.close()
 form.onsubmit=async e=>{
  e.preventDefault()
  if(save.disabled||!paired||!area.isConnected)return
  const {requests,mb}=form.elements
  const raw=requests.value.trim(),volume=mb.value.trim()
  if(!/^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(raw)||!/^\d+(?:\.\d{1,6})?$/.test(volume)){
   status.textContent=T('请求次数请填整数，流量请填非负数字（MB）');return
  }
  save.disabled=true
  status.textContent=''
  try{
   const reply=await call('/usage/calibrate',{period:n.period,revision:n.revision,requests:Number(raw.replaceAll(',','')),bytes:Math.round(Number(volume)*1e6)})
   if(!paired||!area.isConnected)return
   if(!reply.ok){status.textContent=T(reply.reason);return}
   renderTraffic(area,reply.ngrok,stamp)
   if(sheet.contains(form))sheet.close()
  }catch{status.textContent=T('未确认是否保存，请刷新后核对')}
  finally{save.disabled=false}
 }
 sheet.showModal()
}

// Mac 待取文件：列出 ~/.agent-remote/outbox 里的文件，逐个按 256 KB 分块下载（回包为二进制密文）。
// 下载完的文件只存在本页内存里，点“保存到手机”调用系统分享，可一次存入相册或“文件”。
const outbox={files:null,at:0,got:new Map(),pct:{},busy:false,note:''}
const sizeText=n=>n<1048576?Math.max(1,Math.round(n/1024))+' KB':(n/1048576).toFixed(1)+' MB'
const fileType=name=>({jpg:'image/jpeg',jpeg:'image/jpeg',png:'image/png',heic:'image/heic',gif:'image/gif',webp:'image/webp',svg:'image/svg+xml',pdf:'application/pdf',mp4:'video/mp4',mov:'video/quicktime',txt:'text/plain',md:'text/markdown',markdown:'text/markdown',json:'application/json',csv:'text/csv',html:'text/html',htm:'text/html',zip:'application/zip',xlsx:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',pptx:'application/vnd.openxmlformats-officedocument.presentationml.presentation'}[name.split('.').pop().toLowerCase()]||'application/octet-stream')
async function downloadChunk(id,offset,path='/outbox/get',sessionKey){
 const key=await crypto.subtle.importKey('raw',unhex(stored.key),'AES-GCM',false,['encrypt','decrypt'])
 const iv=crypto.getRandomValues(new Uint8Array(12))
 const payload={path,session:sessionToken,id,offset,ts:Date.now(),...(sessionKey?{key:sessionKey}:{})}
 const box=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:encoder.encode('/download')},key,encoder.encode(JSON.stringify(payload)))
 const r=await fetch('/download',{method:'POST',headers:{'Content-Type':'application/json','ngrok-skip-browser-warning':'1'},body:JSON.stringify({device:stored.id,iv:toHex(iv),box:b64(box)}),signal:AbortSignal.timeout(90000)})
 if(r.status===401){sessionToken=null;throw Object.assign(Error(),{locked:true})}
 if(!r.ok)throw Object.assign(Error(),{status:r.status})
 const raw=r.headers.get('content-type')?.includes('application/octet-stream')
 const replyIV=raw?r.headers.get('x-ar-iv'):null
 const body=raw?new Uint8Array(await r.arrayBuffer()):await r.json()
 const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:unhex(raw?replyIV:body.iv),additionalData:encoder.encode('reply:'+toHex(iv))},key,raw?body:unb64(body.box))
 if(raw)return new Uint8Array(plain)
 throw Object.assign(Error(JSON.parse(new TextDecoder().decode(plain)).reason||T('下载失败')),{server:true})
}
async function downloadFile(f,onProgress,path='/outbox/get',sessionKey){
 const parts=[]
 for(let at=0;at<f.size;){
  let part
  for(let tries=0;;tries++){
   try{part=await downloadChunk(f.id,at,path,sessionKey);break}
   catch(e){
    if(ended||e.locked||e.server||e.status&&e.status<500||tries>=5)throw e
    await new Promise(ok=>setTimeout(ok,Math.min(8000,1000*2**tries)))
   }
  }
  parts.push(part);at+=part.length;onProgress(at/f.size)
 }
 return new File(parts,f.name,{type:fileType(f.name)})
}
async function phoneArtifacts(key){return call('/artifacts',{key})}
async function phoneArtifactFile(key,f,onProgress){return downloadFile(f,onProgress,'/artifacts/get',key)}
async function loadOutbox(){
 if(!outbox.busy&&Date.now()-outbox.at>15000){
  outbox.at=Date.now()
  try{
   const r=await call('/outbox')
   outbox.files=r.ok?r.files:[];outbox.note=r.ok?'':r.reason||''
   for(const id of outbox.got.keys())if(!outbox.files.some(f=>f.id===id))outbox.got.delete(id)
  }catch{outbox.note=T('读取失败，请刷新重试');outbox.files??=[]}
 }
 drawOutbox()
}
function drawOutbox(){
 const el=$('#outbox')
 if(!el)return
 const fs=outbox.files
 if(!fs){el.innerHTML=empty(T('正在读取…'));return}
 if(!fs.length){el.innerHTML=empty(esc(T(outbox.note)||T('暂无待取文件')));return}
 const total=fs.reduce((s,f)=>s+f.size,0),all=fs.every(f=>outbox.got.has(f.id))
 el.innerHTML='<div class="panel">'+fs.map(f=>'<div class="flex outbox-row"><span class="block">'+esc(f.name)+'</span><small class="meta">'+
  (outbox.got.has(f.id)?T('已下载'):outbox.pct[f.id]!=null?Math.round(outbox.pct[f.id]*100)+'%':sizeText(f.size))+'</small></div>').join('')+
  (all?'<button class="primary full" onclick="saveOutbox()">'+T`保存到手机（${fs.length} 个）`+'</button>':
   '<button class="primary full" onclick="fetchOutbox()"'+(outbox.busy?' disabled':'')+'>'+(outbox.busy?T('正在下载…'):T`全部下载（${fs.length} 个，${sizeText(total)}）`)+'</button>')+
  (outbox.note?'<p class="minor">'+esc(T(outbox.note))+'</p>':'')+'</div>'
}
async function fetchOutbox(){
 if(outbox.busy||!outbox.files)return
 outbox.busy=true;outbox.note='';drawOutbox()
 try{
  for(const f of outbox.files){
   if(outbox.got.has(f.id))continue
   outbox.pct[f.id]=0;drawOutbox()
   outbox.got.set(f.id,await downloadFile(f,p=>{outbox.pct[f.id]=p;drawOutbox()}))
   delete outbox.pct[f.id]
  }
 }catch(e){outbox.note=e.locked?T('已锁定，请重新解锁后继续'):e.status?T`服务器拒绝（${e.status}），请刷新`:e.server?e.message:T('网络中断，点“全部下载”继续，已下完的文件不会重下')}
 finally{outbox.busy=false;outbox.pct={};drawOutbox()}
}
// 系统分享需在点击中直接调用；不支持时改为逐个下载链接
async function saveOutbox(){
 const files=outbox.files.map(f=>outbox.got.get(f.id)).filter(Boolean)
 if(navigator.canShare?.({files})){
  try{await navigator.share({files})}catch(e){if(e.name!=='AbortError'){outbox.note=T('系统分享失败，请重试');drawOutbox()}}
  return
 }
 const el=$('#outbox')
 el.insertAdjacentHTML('beforeend','<div class="panel">'+files.map(f=>'<a class="link" download="'+esc(f.name).replaceAll('"','&quot;')+'" href="'+URL.createObjectURL(f)+'">'+esc(f.name)+'</a>').join('<br>')+'</div>')
}
