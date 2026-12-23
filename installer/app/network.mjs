// 常驻通道：本机检查不经过公网。公网复核使用固定空响应，不下载首页。
import {setTimeout as pause} from 'node:timers/promises'
import {randomBytes,webcrypto} from 'node:crypto'

export function tunnelCheck(port,request=fetch){
 let next=0,misses=0,last,healthy=false
 return async function check(t,origin,ngrok,busy,now=Date.now()){
  if(last!==t){last=t;healthy=false;misses=0;next=now+60000}
  if(busy()){misses=0;return false}
  let local=false
  if(ngrok){
   try{
    const r=await request('http://127.0.0.1:4040/api/tunnels',{signal:AbortSignal.timeout(2500),redirect:'error'})
    local=(await r.json()).tunnels.some(x=>x.public_url===origin&&x.config.addr==='http://127.0.0.1:'+port)
   }catch{}
   if(healthy&&!local)next=now
   healthy=local
  }
  if(now<next)return false
  let ok=false
  try{
   const r=await request(origin+'/healthz',{headers:{'ngrok-skip-browser-warning':'1'},signal:AbortSignal.timeout(10000),redirect:'manual'})
   await r.body?.cancel()
   if([401,403,429].includes(r.status)){
    // 重建通道无法解除额度或访问限制。
    next=now+3600000;misses=0;return false
   }
   ok=r.status===204&&r.headers.get('x-ar-health')==='ok'
  }catch{}
  if(busy()||last!==t)return false
  if(ok){misses=0;next=now+(local?3600000:900000);return false}
  next=now+25000
  return ++misses>=2
 }
}

// 每条推送独立加密并绑定本次请求和顺序。只允许调用只读状态查询。
export async function streamProgress(res,key,iv,allowed,read,interval){
 const until=Date.now()+240000
 let seq=0,previous,heartbeat=0
 res.writeHead(200,{'Content-Type':'application/x-ndjson','X-Accel-Buffering':'no'})
 while(allowed()&&Date.now()<until){
  const data=await read()
  if(!allowed())break
  const state=data.state||data.task?.state
  const final=data.unavailable||state==='done'||state==='error'
  const signature=final?'':JSON.stringify({...data,task:data.task&&{...data.task,elapsed:0}})
  if(final||previous!==signature||Date.now()>=heartbeat){
   const frame=previous===signature&&!final?{heartbeat:true}:data
   const nonce=randomBytes(12)
   const bytes=await webcrypto.subtle.encrypt({name:'AES-GCM',iv:nonce,additionalData:Buffer.from('stream:'+iv+':'+seq++)},key,Buffer.from(JSON.stringify(frame)))
   if(!allowed())break
   const ready=res.write(JSON.stringify({iv:nonce.toString('hex'),box:Buffer.from(bytes).toString('base64')})+'\n')
   if(final||!ready)break
   previous=signature;heartbeat=Date.now()+15000
  }
  await pause(interval)
 }
 res.end()
}
