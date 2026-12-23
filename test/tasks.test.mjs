// node --test tasks.test.mjs。只使用临时目录和模拟记录，不启动 Agent。
import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,statSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {taskStore,trackingLimit} from '../installer/app/tasks.mjs'

function fixture(t){
 const dir=mkdtempSync(join(tmpdir(),'ar-tasks-'))
 let db=taskStore(dir)
 t.after(()=>{db.close();rmSync(dir,{recursive:true})})
 const q={path:'/send',requestId:randomUUID(),key:'mock',text:'模拟',files:['mock-file']}
 return {db,q,dir,restart(){db.close();db=taskStore(dir);return db}}
}

test('并发重试、服务重启、内容冲突均不能再次领取同一请求',t=>{
 const {db,q,dir,restart}=fixture(t)
 const task=db.begin('a',q)
 assert.equal(statSync(join(dir,'tasks.sqlite')).mode&0o777,0o600)
 assert(db.begin('a',q).reply.pending)
 task.watch(q.key,'tag',{agent:'claude',offset:42})
 assert(db.lookup('a',q.requestId).pending)
 task.acknowledge({ok:true,tag:'tag'})
 db.record('tag',{state:'waiting',card:{token:'mock'}})
 const resumed=restart()
 assert.equal(resumed.active().length,1)
 const [c]=resumed.active()
 assert.equal(c.offset,42)
 assert.equal(c.card,undefined)
 assert.deepEqual(resumed.begin('a',q).reply,{ok:true,tag:'tag'})
 for(const change of [{files:[]},{key:'other'},{text:'修改'},{path:'/codex/create'}]){
  assert.equal(resumed.begin('a',{...q,...change}).reply.ok,false)
 }
 assert.equal(resumed.lookup('b',q.requestId),null)
})

test('终态不可回退，结果绑定设备、项目和任务，超期后仍能防重复',t=>{
 const {db,q,restart}=fixture(t)
 const task=db.begin('a',q)
 task.watch(q.key,'tag',{agent:'codex',projectId:'p',kind:'direct',id:'mock'})
 task.watch(q.key,'tag',{agent:'codex',projectId:'p',kind:'direct',id:'mock',turnId:'turn'})
 task.acknowledge({ok:true,tag:'tag'})
 db.record('tag',{state:'done',answer:'模拟答复'})
 db.record('tag',{state:'working'})
 db.record('tag',{state:'error'})
 const next=restart()
 assert.equal(next.active().length,0)
 assert.equal(next.result('a','mock','tag','p').answer,'模拟答复')
 for(const args of [['b','mock','tag','p'],['a','other','tag','p'],['a','mock','wrong','p'],['a','mock','tag','other']]){
  assert.equal(next.result(...args),null)
 }
 const later=Date.now()+trackingLimit+1000
 t.mock.method(Date,'now',()=>later)
 const expired=restart()
 assert.equal(expired.result('a','mock','tag','p'),null)
 assert.equal(expired.begin('a',q).reply.tag,'tag')
})

test('中断时未确认的投递保留编号，既不补发也不误报成功',t=>{
 const {db,q,restart}=fixture(t)
 db.begin('a',q)
 const resumed=restart()
 assert.equal(resumed.active().length,0)
 assert.equal(resumed.begin('a',q).reply.ok,false)
 assert(!resumed.begin('a',q).watch)
})

test('同一会话同时只允许一个活动任务，结束后可发新请求',t=>{
 const {db,q}=fixture(t)
 const first=db.begin('a',q)
 first.watch(q.key,'one',{agent:'claude'})
 const next=db.begin('b',{...q,requestId:randomUUID()})
 assert.throws(()=>next.watch(q.key,'two',{agent:'claude'}),/UNIQUE/)
 db.record('one',{state:'error',note:'模拟失败'})
 next.watch(q.key,'two',{agent:'claude'})
 assert.equal(db.lastError('a',q.key),'模拟失败')
 assert.equal(db.lastError('b',q.key),undefined)
 assert.equal(db.active()[0].tag,'two')
})

test('任务计时包含等待时间，终态停止计时，列表不含正文和目录',t=>{
 const {db,q}=fixture(t)
 let now=Date.now()
 t.mock.method(Date,'now',()=>now)
 const a=db.begin('a',q)
 a.watch(q.key,'job',{agent:'codex',cwd:'/mock'})
 assert.equal(db.summary('a',q.key).phase,'sent')
 now+=65000
 db.record('job',{state:'waiting',phase:'auth',card:{token:'mock'}})
 assert.deepEqual(db.summary('a',q.key),{state:'waiting',phase:'auth',tag:'job',elapsed:65000,started:now-65000})
 assert.equal(db.summary('b',q.key),undefined)
 db.record('job',{state:'done',answer:'模拟回答'})
 now+=5000
 assert.equal(db.summary('a',q.key).elapsed,65000)
 assert.equal(db.summary('a',q.key).phase,'done')
})

test('重新检查只接受当前设备原会话最新的异常任务和非空回答',t=>{
 const {db,q,restart}=fixture(t)
 db.begin('a',q).watch(q.key,'one',{agent:'claude',offset:9})
 db.record('one',{state:'error',note:'模拟异常'})
 const store=restart()
 assert.equal(store.failed('a',q.key,'one').offset,9)
 for(const args of [['b',q.key,'one'],['a','other','one'],['a',q.key,'wrong']]){
  assert(!store.recover(...args,'模拟'))
 }
 assert(!store.recover('a',q.key,'one',''))
 store.begin('a',{...q,requestId:randomUUID()}).watch(q.key,'two',{agent:'claude'})
 assert(!store.recover('a',q.key,'one','过期结果'))
 assert(!store.recover('a',q.key,'two','仍在进行'))
 store.record('two',{state:'error'})
 assert(store.recover('a',q.key,'two','找回的答复'))
 assert.equal(store.result('a',q.key,'two').answer,'找回的答复')
 assert(!store.recover('a',q.key,'two','重复'))
 assert.equal(store.active().length,0)
})

test('需要关注按明确证据分类，重启后只有待核实允许重新检查',t=>{
 const {db,q,restart}=fixture(t)
 const cases=[
  [{phase:'failed'},'failed'],
  [{phase:'interrupted'},'interrupted'],
  [{note:'等待超时，请在 Mac 查看'},'unverified'],
  [{note:'会话进程已变化，请在 Mac 查看'},'unverified'],
  [{note:'本轮没有最终文字，请在 Mac 查看'},'unverified'],
  [{note:'执行失败？'},'unverified'],
  [{note:'本轮已停止，未继续执行'},'interrupted'],
  [{note:'Codex 执行失败，请在 Mac 查看'},'failed']
 ]
 for(const [i,[result]] of cases.entries()){
  const key='mock'+i
  db.begin('a',{...q,key,requestId:randomUUID()}).watch(key,key,{agent:'codex'})
  db.record(key,{state:'error',...result})
 }
 const next=restart()
 for(const [i,[,phase]] of cases.entries()){
  const key='mock'+i
  assert.equal(next.summary('a',key).phase,phase)
  assert.equal(next.recover('a',key,key,'补回的答复'),phase==='unverified')
 }
})
