import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,writeFileSync,mkdirSync,realpathSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {DatabaseSync} from 'node:sqlite'
import {taskStore,trackingLimit} from '../installer/app/tasks.mjs'
import {syncBuiltinESMExports} from 'node:module'
import child from 'node:child_process'
import {PassThrough} from 'node:stream'
import {EventEmitter} from 'node:events'

test('手机来源跨重启与缓存清理，直连审批仅原设备可见，被占用才排队',async t=>{
 const cwd=mkdtempSync(join(realpathSync(tmpdir()),'ar-mobile-')),home=process.env.HOME
 process.env.HOME=cwd
 mkdirSync(join(cwd,'.codex'))
 writeFileSync(join(cwd,'.codex','.codex-global-state.json'),'{}')
 const rights=new DatabaseSync(join(cwd,'.codex','state_5.sqlite'))
 rights.exec('CREATE TABLE threads(id,cwd,approval_mode,sandbox_policy)')
 let opened=0,otherTurn=null
 let db=taskStore(cwd),occupied=false,starts=0,queued=0,payload
 const decisions=[]
 const originalExec=child.execFile
 t.after(()=>{child.execFile=originalExec;db.close();process.env.HOME=home;t.mock.restoreAll();syncBuiltinESMExports();rmSync(cwd,{recursive:true})})
 const thread={id:randomUUID(),cwd,projectId:'project',source:'appServer',updatedAt:1,status:{type:'idle'}}
 rights.prepare('INSERT INTO threads VALUES(?,?,?,?)').run(thread.id,cwd,'on-request','{"type":"read-only"}');rights.close()
 const project={id:thread.projectId,roots:[{path:cwd}]}
 child.execFile=(file,args,options,cb)=>{
  if(file==='/usr/bin/open'){
   assert.equal(args.at(-1),'codex://threads/'+thread.id)
   opened++;return cb(null,'')
  }
  assert.equal(args[0],'queue')
  assert.equal(args[2],thread.id)
  queued++;payload=args.at(-1);cb(null,'')
 }
 t.mock.method(child,'spawn',()=>{
  const p=new EventEmitter()
  p.stdout=new PassThrough();p.stdin=new PassThrough();p.kill=()=>p.stdout.end()
  const send=r=>p.stdout.write(JSON.stringify(r)+'\n')
  p.stdin.on('data',b=>{
   const {method,id,params}=JSON.parse(b)
   if(!method&&id===90)decisions.push(JSON.parse(b).result.decision)
   if(!method||!id)return
   let result={}
   if(method==='project/list')result={data:[project]}
   if(method==='thread/list')result={data:[thread]}
   if(method==='thread/resume'){
    assert.equal(params.threadId,thread.id)
    if(occupied)return send({id,error:{message:'already has an active writer'}})
    result={thread,cwd}
   }
   if(method==='turn/start'){
    starts++;result={turn:{id:'new'}}
    send({method:'item/completed',params:{threadId:thread.id,turnId:'new',item:{type:'agentMessage',phase:'commentary',id:'a',text:'准备检查'}}})
    send({id:90,method:'item/commandExecution/requestApproval',params:{threadId:thread.id,turnId:'new',itemId:'cmd',kind:'command',command:'echo mock',cwd}})
   }
   if(method==='thread/turns/list')result={data:otherTurn?[otherTurn]:payload?[{id:'queue',status:'inProgress',items:[{type:'userMessage',content:[{type:'text',text:payload}]},...(params.itemsView==='full'?[{type:'agentMessage',phase:'commentary',text:'模拟进展'},{type:'fileChange'}]:[])]}]:[]}
   send({id,result})
  })
  return p
 })
 syncBuiltinESMExports()
 const {codexList,codexRequest,revokeCodex}=await import('../installer/app/codex.mjs')
 const {key}=(await codexList()).rows[0]
 const q={path:'/send',key,text:'模拟',requestId:randomUUID()}
 const original=db.begin('device',q)
 original.watch(key,'first',{agent:'codex',kind:'direct',created:true,id:thread.id,cwd,projectId:thread.projectId,turnId:'first'})
 db.record('first',{state:'done'})
 db.close()
 const old=new DatabaseSync(join(cwd,'tasks.sqlite'))
 old.exec('DROP TABLE mobile_threads')
 old.prepare('UPDATE tasks SET updated=?').run(Date.now()-trackingLimit-1)
 old.close()
 db=taskStore(cwd)
 assert.equal(db.mobileThread(thread),true)
 db.close();db=taskStore(cwd)
 assert.equal(db.mobileThread({...thread,id:randomUUID()}),false)
 assert.throws(()=>db.mobileThread({...thread,projectId:'other'}))
 assert.throws(()=>db.mobileThread({...thread,cwd:'/other'}))
 // Codex 不再返回编号时，原编号仍是该目录的项目才算没变
 assert.equal(db.mobileThread({...thread,projectId:null,projects:['x','project']}),true)
 assert.throws(()=>db.mobileThread({...thread,projectId:null,projects:['x']}))
 assert.throws(()=>db.mobileThread({...thread,projectId:null}))
 const auth={id:'device',credential:'mock',store:db}
 const call=(path,params={},a=auth)=>codexRequest(path,{key,...params},()=>true,a)
 assert.equal((await call('/history?key='+key)).send.mobile,true)
 const submit=()=>{
  const request={...q,requestId:randomUUID()}
  return call('/send',request,{...auth,task:db.begin(auth.id,request)})
 }
 const {tag}=await submit()
 assert.equal(starts,1);assert.equal(queued,0)
 const {card,steps}=await call('/progress',{tag})
 assert.deepEqual(steps,['准备检查'])
 assert.equal(card.kind,'command')
 assert.ok(!(await call('/progress',{tag},{...auth,id:'other'})).card)
 const decide=(proof,a=auth)=>call('/codex/decision',{tag,token:card.token,action:'accept',proof},
  {...a,verify:(challenge,p)=>challenge.toString('base64')===card.challenge&&p==='mock-proof'})
 assert.equal((await decide('mock-proof',{...auth,id:'other'})).ok,false)
 assert.equal((await decide('invalid')).ok,false)
 assert.deepEqual(decisions,[])
 assert.equal((await decide('mock-proof')).ok,true)
 assert.equal((await decide('mock-proof')).ok,false)
 assert.deepEqual(decisions,['accept'])
 revokeCodex(['device'])
 // 新进程，模拟前一轮已完成且桌面占用
 db.record(tag,{state:'done'})
 const fresh=await import('../installer/app/codex.mjs?restart')
 occupied=true
 await fresh.codexList()
 const request={...q,requestId:randomUUID()}
 const next=await fresh.codexRequest('/send',request,()=>true,{...auth,task:db.begin(auth.id,request)})
 assert.equal(queued,1);assert.equal(starts,1)
 thread.status={activeFlags:['waitingOnApproval']}
 const state=await fresh.codexRequest('/progress',{key,tag:next.tag},()=>true,auth)
 assert.deepEqual(state.steps,['模拟进展'])
 assert.deepEqual(state.tools,[{name:'修改文件'}])
 assert.equal(state.phase,'auth');assert.match(state.note,/Mac/);assert.ok(!state.card)
 // 独立读取端看不到桌面的授权状态时，从本机记录推断，措辞不说死
 thread.status={type:'notLoaded'}
 mkdirSync(join(cwd,'.codex','sessions'));thread.path=join(cwd,'.codex','sessions','rollout-'+thread.id+'.jsonl')
 writeFileSync(thread.path,[['event_msg',{type:'task_started',turn_id:'queue'}],['response_item',{type:'custom_tool_call',call_id:'a',input:'sandbox_permissions:"require_escalated"'}]]
  .map(([type,payload])=>JSON.stringify({type,timestamp:new Date(Date.now()-30000).toISOString(),payload})+'\n').join(''))
 const asking=await fresh.codexRequest('/progress',{key,tag:next.tag},()=>true,auth)
 assert.equal(asking.state,'waiting');assert.equal(asking.phase,'wait');assert.match(asking.note,/可能/)
 // 独立模拟另一入口发送同样文字。原手机请求仍未被消费，禁止把这轮当作手机回执。
 const originalNow=Date.now()
 t.mock.method(Date,'now',()=>originalNow+95000)
 otherTurn={id:'ios',status:'inProgress',items:[{type:'userMessage',content:[{type:'text',text:'模拟'}]},{type:'agentMessage',phase:'commentary',text:'另一轮进度'}]}
 db.desktop(key,{tag:'ios',started:originalNow+5000,state:'working',phase:'working'})
 const poll=()=>fresh.codexRequest('/progress',{key,tag:next.tag},()=>true,auth)
 const action=(action,who=auth)=>fresh.codexRequest('/codex/queue-action',{key,tag:next.tag,action},()=>true,who)
 assert.equal((await poll()).queueAction,undefined)
 const queue=new DatabaseSync(join(cwd,'.codex','queue_1.sqlite'))
 t.after(()=>queue.close())
 queue.exec('CREATE TABLE queued_items(thread_id TEXT,payload_json TEXT)')
 const enqueue=text=>queue.prepare('INSERT INTO queued_items VALUES(?,?)').run(thread.id,JSON.stringify({UserInput:{content:[{type:'text',text}]}}))
 enqueue(payload+'changed')
 assert.equal((await poll()).queueAction,undefined)
 queue.exec('DELETE FROM queued_items')
 enqueue(payload)
 const held=await poll()
 assert.equal(held.phase,'stalled')
 assert.equal(held.other.step,'另一轮进度')
 assert.equal(held.answer,undefined)
 assert.equal((await action('open',{...auth,id:'other'})).ok,false)
 assert.equal((await action('stop')).ok,false)
 assert.equal((await action('open')).ok,true)
 assert.equal((await action('open')).ok,false)
 assert.equal(opened,1)
 db.desktop(key,{tag:'ios',started:originalNow+5000,state:'done',phase:'done',end:originalNow+7000})
 assert.equal((await poll()).other.state,'done')
 queue.exec('DELETE FROM queued_items')
 assert.equal((await poll()).phase,'unmatched')
 assert.equal((await action('open')).ok,false)
 otherTurn=null
 assert.equal((await action('stop')).ok,false)
 otherTurn={id:'ios',status:'completed',items:[]}
 assert.equal((await action('stop')).ok,true)
 assert.equal(db.summary(auth.id,key).phase,'unverified')
 assert.equal(db.overview(auth.id,key).tag,'ios')
 assert.equal(queued,1)
})
