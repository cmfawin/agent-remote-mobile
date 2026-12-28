import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,writeFileSync,mkdirSync,realpathSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {randomUUID} from 'node:crypto'
import {DatabaseSync} from 'node:sqlite'
import {syncBuiltinESMExports} from 'node:module'
import child from 'node:child_process'
import {PassThrough} from 'node:stream'
import {EventEmitter} from 'node:events'
import {taskStore} from '../installer/app/tasks.mjs'
import {createAntigravity} from '../installer/app/antigravity.mjs'

test('Codex：没被占用就直接发起并原样带回权限；被占用时不选模型才排队，选了就停下',async t=>{
 const cwd=mkdtempSync(join(realpathSync(tmpdir()),'ar-model-')),home=process.env.HOME,exec=child.execFile
 process.env.HOME=cwd
 mkdirSync(join(cwd,'.codex'));writeFileSync(join(cwd,'.codex','.codex-global-state.json'),'{}')
 const db=taskStore(cwd),turns=[];let busy=false,queued=0
 t.after(()=>{child.execFile=exec;db.close();process.env.HOME=home;t.mock.restoreAll();syncBuiltinESMExports();rmSync(cwd,{recursive:true})})
 const thread={id:randomUUID(),cwd,projectId:'p',source:'vscode',updatedAt:1,status:{type:'idle'},path:join(cwd,'r.jsonl'),model:'m-a',reasoningEffort:'low'}
 const state=new DatabaseSync(join(cwd,'.codex','state_5.sqlite')),steps=[]
 t.after(()=>state.close())
 state.exec('CREATE TABLE threads(id,cwd,approval_mode,sandbox_policy)')
 const put=(sandbox,mode='on-request')=>{state.exec('DELETE FROM threads');state.prepare('INSERT INTO threads VALUES(?,?,?,?)').run(thread.id,cwd,mode,JSON.stringify(sandbox))}
 const special=(kind,access)=>({path:{type:'special',value:{kind}},access}),file=(path,access)=>({path:{type:'path',path},access})
 const managed=(...more)=>({type:'managed',network:'restricted',file_system:{type:'restricted',entries:[special('root','read'),...more]}})
 const folder=managed(file(cwd,'write'),file('/extra','write'),special('slash_tmp','write'),special('tmpdir','write'),file(cwd+'/.git','read'))
 put(folder)
 child.execFile=(file,args,options,cb)=>{
  if(file==='/usr/sbin/lsof')return busy?cb(null,{stdout:'p1\nccodex\nf3\n'}):cb(Error('none'))
  assert.equal(args[0],'queue');queued++;cb(null,'')
 }
 const levels=(...x)=>x.map(reasoningEffort=>({reasoningEffort}))
 t.mock.method(child,'spawn',()=>{
  const p=new EventEmitter();p.stdout=new PassThrough();p.stdin=new PassThrough();p.kill=()=>p.stdout.end()
  p.stdin.on('data',b=>{for(const line of String(b).trim().split('\n')){
   const {method,id,params}=JSON.parse(line)
   if(!id)continue
   const send=r=>p.stdout.write(JSON.stringify({id,...r})+'\n')
   if(method==='thread/resume'&&busy){send({error:{message:'already has an active writer'}});continue}
   if(method==='turn/start')turns.push(params)
   if(/^thread.(resume|settings)|^turn.start/.test(method))steps.push([method,params.sandboxPolicy])
   send({result:{
    'project/list':{data:[{id:'p',roots:[{path:cwd}]}]},'thread/list':{data:[thread]},'thread/turns/list':{data:[]},
    'thread/resume':{thread,cwd},'thread/start':{thread,cwd},'turn/start':{turn:{id:'t'+turns.length}},
    'config/read':{config:{model:'m-b',model_reasoning_effort:'high'}},
    'model/list':{data:[{model:'m-a',displayName:'A',defaultReasoningEffort:'low',supportedReasoningEfforts:levels('low','high')},
     {model:'m-b',displayName:'B',supportedReasoningEfforts:levels('high')},{model:'m-x',displayName:'X',hidden:true,supportedReasoningEfforts:[]}]}
   }[method]||{}})
  }})
  return p
 })
 syncBuiltinESMExports()
 const {codexList,codexRequest,codexModels,createCodex,sandboxOf}=await import('../installer/app/codex.mjs?model')
 const {rows:[{key}],targets:[target]}=await codexList()
 const auth={id:'d',store:db}
 const menu=()=>codexRequest('/models',{key},()=>true,auth)
 const send=async o=>{
  const q={path:'/send',key,text:'模拟',requestId:randomUUID(),...o},task=db.begin('d',q)
  const r=await codexRequest('/send',q,()=>true,{...auth,task});task.acknowledge(r);return r
 }
 let m=await menu()
 assert.deepEqual(m.models.map(x=>[x.id,x.name,x.levels]),[['m-a','A',['low','high']],['m-b','B',['high']]])
 assert.deepEqual(m.current,{model:'m-a',effort:'low'});assert.equal(m.locked,undefined)
 assert.equal((await codexRequest('/models',{key},()=>false,auth)).ok,false)
 // 打开会话时一起带回；只能查看的设备和翻旧消息时不带
 const open=(more='',yes=true)=>codexRequest('/history?key='+key+more,{},()=>yes,auth)
 assert.deepEqual((await open()).models,m)
 assert.ok(!(await open('',false)).models&&!(await open('&before=x')).models)
 for(const bad of [{model:'m-x'},{model:'nope',effort:'low'},{model:'m-b',effort:'low'},{model:'m-a'},{model:{a:1},effort:'low'}])
  assert.equal((await send(bad)).mode,'view')
 busy=true
 assert.match((await menu()).locked,/Mac/);assert.match((await open()).models.locked,/Mac/)
 const stopped=await send({model:'m-a',effort:'high'})
 assert.deepEqual([stopped.ok,stopped.mode],[false,'busy'])
 assert.deepEqual([turns.length,queued],[0,0])
 assert.equal((await send({})).ok,true)
 assert.deepEqual([turns.length,queued],[0,1])
 busy=false
 // 新进程，前一条已结束
 const next=await import('../installer/app/codex.mjs?model2')
 await next.codexList()
 const q={path:'/send',key,text:'模拟二',requestId:randomUUID(),model:'m-a',effort:'high'}
 for(const a of db.active())db.record(a.tag,{state:'done'})
 assert.equal((await next.codexRequest('/send',q,()=>true,{...auth,task:db.begin('d',q)})).ok,true)
 assert.deepEqual([turns[0].model,turns[0].effort,turns[0].threadId,queued],['m-a','high',thread.id,1])
 assert.equal((await next.codexRequest('/models',{key},()=>true,auth)).locked,undefined)
 // 恢复后先还原权限，再发起
 const rights={type:'workspaceWrite',writableRoots:['/extra'],networkAccess:false,excludeTmpdirEnvVar:false,excludeSlashTmp:false}
 assert.deepEqual(steps,[['thread/resume',undefined],['thread/settings/update',rights],['turn/start',rights]])
 assert.equal(turns[0].approvalPolicy,'on-request')
 // 不选模型也直接发起；认不出原权限时不猜，不选走队列，选了停下
 const again=async(n,o={})=>{
  for(const a of db.active())db.record(a.tag,{state:'done'})
  const m=await import('../installer/app/codex.mjs?again'+n);await m.codexList()
  const q={path:'/send',key,text:'模拟'+n,requestId:randomUUID(),...o}
  return m.codexRequest('/send',q,()=>true,{...auth,task:db.begin('d',q)})
 }
 put({type:'disabled'},'never')
 assert.equal((await again(1)).ok,true)
 assert.deepEqual([turns.length,queued,turns[1].approvalPolicy,turns[1].sandboxPolicy,'model' in turns[1]],[2,1,'never',{type:'dangerFullAccess'},false])
 put(managed(file(cwd,'write'),special('slash_tmp','write'),special('tmpdir','write'),file(cwd+'/私密','read')))
 assert.equal((await again(2)).ok,true);assert.deepEqual([turns.length,queued],[2,2])
 assert.match((await again(3,{model:'m-a',effort:'high'})).reason,/权限/);assert.deepEqual([turns.length,queued],[2,2])
 assert.deepEqual(sandboxOf(JSON.stringify(managed()),cwd),{type:'readOnly',networkAccess:false})
 for(const odd of [{...folder,network:'enabled'},managed(file('/别处','write'),special('slash_tmp','write'),special('tmpdir','write')),managed(file(cwd,'deny')),{type:'未知'}])
  assert.equal(sandboxOf(JSON.stringify(odd),cwd),null)
 // 多数会话没有项目编号，只凭目录和会话 ID 也能发送，被占用时照常排队
 thread.projectId=null
 put({type:'disabled'},'never')
 assert.equal((await again(4)).ok,true);assert.deepEqual([turns.length,queued],[3,2])
 busy=true
 assert.equal((await again(5)).ok,true);assert.deepEqual([turns.length,queued],[3,3])
 busy=false;thread.projectId='p'
 turns.length=1
 // 新建
 assert.deepEqual((await codexModels()).current,{model:'m-b',effort:'high'})
 const create=o=>createCodex({project:target.project,target:target.token,text:'新',requestId:randomUUID(),...o},'d',()=>true,null,db)
 assert.equal((await create({model:'nope',effort:'low'})).ok,false)
 assert.equal((await create({model:'m-b',effort:'high'})).ok,true)
 assert.deepEqual([turns[1].model,turns[1].effort],['m-b','high'])
 assert.equal((await next.createCodex({project:target.project,target:target.token,text:'新',requestId:randomUUID()},'d',()=>true,null,db)).ok,true)
 assert.ok(!('model' in turns[2])&&!('effort' in turns[2]))
})

test('同一请求编号换了模型不当作同一条',t=>{
 const dir=mkdtempSync(join(tmpdir(),'ar-model-')),db=taskStore(dir)
 t.after(()=>{db.close();rmSync(dir,{recursive:true})})
 const q={path:'/send',key:'k',text:'x',requestId:randomUUID(),model:'a',effort:'low'}
 db.begin('d',q)
 assert.match(db.begin('d',{...q,effort:'high'}).reply.reason,/不同内容/)
 assert.doesNotMatch(db.begin('d',q).reply.reason||'',/不同内容/)
})

test('Antigravity：按列表拆出模型和强度，核对后才带模型投递；旧扩展不显示',async t=>{
 const root=mkdtempSync(join(realpathSync(tmpdir()),'ar-model-')),work=join(root,'w'),id=randomUUID()
 mkdirSync(work);mkdirSync(join(root,'annotations'))
 mkdirSync(join(root,'brain',id,'.system_generated','logs'),{recursive:true})
 writeFileSync(join(root,'brain',id,'.system_generated','logs','transcript_full.jsonl'),'')
 const db=new DatabaseSync(join(root,'conversation_summaries.db')),store=taskStore(join(root,'state'))
 db.exec('CREATE TABLE conversation_summaries(conversation_id,title,preview,last_modified_time,workspace_uris,status,project_id,not_fully_idle,parent_conversation_id,killed)')
 db.prepare('INSERT INTO conversation_summaries VALUES(?,?,?,?,?,?,?,0,?,0)').run(id,'会话','',new Date().toISOString(),JSON.stringify([pathToFileURL(work).href]),'CASCADE_RUN_STATUS_IDLE','p','')
 t.after(()=>{db.close();store.close();rmSync(root,{recursive:true})})
 const sent=[];let old=false,ref='R2'
 const call=async(p,b)=>{
  if(p==='/models'){
   if(old)throw Error('扩展返回 400')
   return {models:[{id:'g-one-high',name:'One (High)',ref:'R2'},{id:'g-one-low',name:'One (Low)',ref:'R1'},{id:'solo',name:'Solo',ref:'R3'}],
    groups:[{id:'g-one',name:'One',levels:['low','high']},{id:'g-off',name:'Off',levels:['low']}]}
  }
  if(p==='/send')sent.push(b)
  return {ok:true,steps:[{type:'USER_INPUT',status:'DONE',user:'旧',at:new Date().toISOString()},{type:'PLANNER_RESPONSE',status:'DONE',text:'答',model:ref}]}
 }
 const make=async()=>{const a=createAntigravity({root,call});return [a,(await a.list()).rows[0].key]}
 let [a,key]=await make()
 const auth={id:'d',store},menu=()=>a.request('/models',{key},()=>true,auth)
 const m=await menu()
 assert.deepEqual(m.models,[{id:'g-one',name:'One',levels:['low','high']},{id:'solo',name:'Solo',levels:[]}])
 assert.deepEqual(m.current,{model:'g-one',effort:'high'})
 const open=()=>a.request('/history?key='+key,{},()=>true,auth)
 assert.deepEqual((await open()).models,m)
 ref='未知';assert.equal((await menu()).current,null)
 const send=o=>a.request('/send',{key,text:'x',...o},()=>true,auth)
 for(const bad of [{model:'g-one',effort:'xhigh'},{model:'g-off',effort:'low'},{model:'g-one-low'},{model:'solo',effort:'low'}])
  assert.equal((await send(bad)).mode,'view')
 assert.equal(sent.length,0)
 assert.equal((await send({model:'g-one',effort:'low'})).ok,true)
 assert.equal(sent[0].model,'g-one-low')
 ;[a,key]=await make()
 await send({});assert.ok(!('model' in sent[1]))
 ;[a,key]=await make()
 await send({model:'solo'});assert.equal(sent[2].model,'solo')
 old=true;[a,key]=await make()
 assert.equal((await menu()).ok,false)
 assert.equal((await open()).page.length,0)
 assert.equal((await send({model:'solo'})).ok,false);assert.equal(sent.length,3)
})
