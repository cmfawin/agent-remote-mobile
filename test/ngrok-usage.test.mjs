import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {taskStore} from '../installer/app/tasks.mjs'
import {ngrokMeter} from '../installer/app/ngrok-usage.mjs'

const origin='https://mock.invalid'
function setup(t){
 const db=new DatabaseSync(':memory:')
 let now=Date.parse('2026-12-20T12:10Z')
 const meter=ngrokMeter(db,origin,()=>now)
 const hit=(text='')=>{
  const res={end(){}}
  meter.track({headers:{host:'mock.invalid'}},res)
  res.end(text)
 }
 t.after(()=>db.close())
 return {meter,hit,at:time=>now=Date.parse(time)}
}
test('仅统计公网，逐块计入 UTF-8、二进制、空响应，流式响应跨月分开',async t=>{
 const {meter,at}=setup(t)
 const server=createServer((req,res)=>{
  meter.track(req,res)
  if(req.url==='/empty')return res.writeHead(204).end()
  res.write('你好')
  if(req.url==='/new')at('2027-01-01T00:00Z')
  res.end(Buffer.from('ok'))
 })
 server.listen(0,'127.0.0.1')
 await once(server,'listening')
 t.after(()=>server.close())
 const get=async(path,host='mock.invalid')=>{
  const req=(await import('node:http')).get({host:'127.0.0.1',port:server.address().port,path,headers:{host}})
  const [res]=await once(req,'response');res.resume();await once(res,'end')
 }
 await get('/','127.0.0.1')
 await get('/empty')
 await get('/')
 const old=meter.snapshot()
 assert.equal(old.requests,2);assert.equal(old.bytes,8);assert.equal(old.partial,true)
 await get('/new')
 const next=meter.snapshot()
 assert.equal(next.period,'2027-01')
 assert.equal(next.requests,0);assert.equal(next.bytes,2);assert.equal(next.partial,false)
 assert.equal(meter.calibrate(old),null)
})
test('校准覆盖此前统计，重复提交、越界和过期校准不生效',t=>{
 const {meter,hit}=setup(t)
 hit('abc')
 const q={...meter.snapshot(),requests:7900,bytes:366160000}
 for(const value of [-1,1.2,'1',Infinity,1e15]){
  assert.equal(meter.calibrate({...q,requests:value}),null)
  assert.equal(meter.calibrate({...q,bytes:value}),null)
 }
 assert.equal(meter.calibrate(q).partial,false)
 hit('ok')
 assert.equal(meter.calibrate(q),null)
 assert.equal(meter.snapshot().bytes,366160002)
 assert.equal(meter.snapshot().requests,7901)
 assert.equal(meter.calibrate({...meter.snapshot(),requests:0,bytes:0}).bytes,0)
})
test('重启后累计，按域名隔离',t=>{
 const dir=mkdtempSync(join(tmpdir(),'ar-meter-'))
 let store=taskStore(dir)
 t.after(()=>{store.close();rmSync(dir,{recursive:true})})
 const m=store.ngrok(origin)
 m.calibrate({...m.snapshot(),requests:55,bytes:77})
 store.close()
 store=taskStore(dir)
 assert.equal(store.ngrok(origin).snapshot().requests,55)
 assert.equal(store.ngrok('https://other.invalid').snapshot().requests,0)
})
test('不足一天不预测，历史校准不影响消耗速度',t=>{
 const {meter,at,hit}=setup(t)
 at('2026-12-20T13:00Z')
 hit('x')
 assert.equal(meter.calibrate({...meter.snapshot(),requests:19997,bytes:0}).runway,null)
 at('2026-12-21T13:00Z')
 assert.equal(meter.snapshot().runway,3)
 assert.equal(meter.calibrate({...meter.snapshot(),requests:0,bytes:999999998}).runway,2)
})
