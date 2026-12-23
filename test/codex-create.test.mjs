import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,writeFileSync,mkdirSync,realpathSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {syncBuiltinESMExports} from 'node:module'
import child from 'node:child_process'
import {PassThrough} from 'node:stream'
import {EventEmitter} from 'node:events'
import {taskStore} from '../installer/app/tasks.mjs'

test('Codex：新建期间后台列表返回旧结果，新会话仍可查看，移走后才报不可用',async t=>{
 const cwd=mkdtempSync(join(realpathSync(tmpdir()),'ar-create-')),home=process.env.HOME
 process.env.HOME=cwd
 mkdirSync(join(cwd,'.codex'))
 const db=taskStore(cwd)
 t.after(()=>{db.close();process.env.HOME=home;t.mock.restoreAll();syncBuiltinESMExports();rmSync(cwd,{recursive:true})})
 const thread={id:randomUUID(),cwd,projectId:'p',source:'vscode',updatedAt:1,status:{type:'idle'},path:join(cwd,'r.jsonl')}
 let listed=false,late
 t.mock.method(child,'spawn',()=>{
  const p=new EventEmitter();p.stdout=new PassThrough();p.stdin=new PassThrough();p.kill=()=>p.stdout.end()
  p.stdin.on('data',b=>{for(const line of String(b).trim().split('\n')){
   const {method,id}=JSON.parse(line)
   if(!id)continue
   const send=result=>p.stdout.write(JSON.stringify({id,result})+'\n')
   if(method==='thread/list'){
    const old={data:listed?[thread]:[]}
    if(late===true)late=()=>send(old);else send(old)
    continue
   }
   if(method==='thread/start')listed=true
   send({'project/list':{data:[{id:'p',roots:[{path:cwd}]}]},'thread/turns/list':{data:[{id:'t1',status:'inProgress',items:[]}]},
    'thread/start':{thread,cwd},'turn/start':{turn:{id:'t1'}},'config/read':{config:{}},'model/list':{data:[]}}[method]||{})
  }})
  return p
 })
 syncBuiltinESMExports()
 const {codexList,codexRequest,createCodex}=await import('../installer/app/codex.mjs?create')
 // 装了但没用过 Codex 时没有桌面状态文件，列表照常可用；文件损坏仍报错
 const {targets:[target]}=await codexList(),state=join(cwd,'.codex','.codex-global-state.json')
 writeFileSync(state,'{');await assert.rejects(codexList());writeFileSync(state,'{}')
 late=true
 const stale=codexList()
 while(late===true)await new Promise(r=>setImmediate(r))
 const release=late;late=null
 const q={path:'/codex/create',project:target.project,target:target.token,text:'模拟',requestId:randomUUID()},task=db.begin('d',q)
 const made=await createCodex(q,'d',()=>true,task,db);task.acknowledge(made)
 assert.equal(made.ok,true)
 release();await stale
 const ask=()=>codexRequest('/progress',{key:made.key,tag:made.tag},()=>true,{id:'d',store:db})
 const now=Date.now();let skip=16000
 t.mock.method(Date,'now',()=>now+skip)
 const seen=await ask()
 assert.equal(seen.state,'working');assert.notEqual(seen.note,'正在同步新会话…')
 // 会话真的不在了，过了等待时间照常提示
 listed=false;skip=61000
 await codexList()
 assert.equal((await ask()).unavailable,true)
})
