import test from 'node:test'
import assert from 'node:assert/strict'
import {webcrypto} from 'node:crypto'
import {streamProgress,tunnelCheck} from '../installer/app/network.mjs'

function tunnel(){
 const origin='https://mock.invalid'
 const calls={local:0,public:0,status:204,online:true}
 const check=tunnelCheck(8765,async url=>{
  if(url.startsWith('http://127.0.0.1:4040/')){
   calls.local++
   return {json:async()=>({tunnels:calls.online?[{public_url:origin,config:{addr:'http://127.0.0.1:8765'}}]:[]})}
  }
  assert.equal(url,origin+'/healthz')
  calls.public++
  return new Response(null,{status:calls.status,headers:{'x-ar-health':'ok'}})
 })
 return {calls,tick:(ms,busy=false)=>check('mock',origin,true,()=>busy,ms)}
}
test('模拟稳定运行一天，每 30 秒本地检查，每小时一次公网空响应',async()=>{
 const {calls,tick}=tunnel()
 for(let now=0;now<86400000;now+=30000)assert.equal(await tick(now),false)
 assert.equal(calls.local,2880)
 assert.equal(calls.public,24)
})
test('失去本地通道后用公网复核，上传中暂停，只有连续失败才重建',async()=>{
 const {calls,tick}=tunnel()
 await tick(0)
 calls.online=false;calls.status=502
 assert.equal(await tick(30000),false)
 assert.equal(calls.public,1)
 assert.equal(await tick(60000,true),false)
 assert.equal(await tick(90000),false)
 assert.equal(await tick(120000),true)
})
test('限流不触发通道重建',async()=>{
 const {calls,tick}=tunnel()
 calls.status=429
 for(let now=0;now<3600000;now+=30000)assert.equal(await tick(now),false)
 assert.equal(calls.public,1)
})
async function simulate(read,allowed=()=>true){
 const key=await webcrypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt'])
 const frames=[]
 const res={writeHead(code){assert.equal(code,200)},write(data){frames.push(JSON.parse(data));return true},end(){}}
 await streamProgress(res,key,'req',allowed,read,1)
 return Promise.all(frames.map(async({iv,box},i)=>{
  const plain=await webcrypto.subtle.decrypt({name:'AES-GCM',iv:Buffer.from(iv,'hex'),additionalData:Buffer.from('stream:req:'+i)},key,Buffer.from(box,'base64'))
  return JSON.parse(Buffer.from(plain))
 }))
}
test('一次请求推送执行、审批变化和完成，忽略纯计时变化',async()=>{
 let n=0
 const frames=await simulate(async()=>({state:++n<5?'working':n<7?'waiting':'done',task:{elapsed:n},card:n===5||n===6?{token:n}:null}))
 assert.deepEqual(frames.map(f=>f.state),['working','waiting','waiting','done'])
 assert.deepEqual(frames.map(f=>f.task.elapsed),[1,5,6,7])
})
test('读取过程中撤销设备，不发出后续内容',async()=>{
 let allow=true
 const frames=await simulate(async()=>{allow=false;return {state:'done',answer:'模拟'}},()=>allow)
 assert.equal(frames.length,0)
})
