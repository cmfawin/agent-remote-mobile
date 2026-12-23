import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,writeFileSync,mkdirSync,realpathSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {randomUUID} from 'node:crypto'
import {DatabaseSync} from 'node:sqlite'
import {createAntigravity,isAntigravityProject} from '../installer/app/antigravity.mjs'
import {taskStore} from '../installer/app/tasks.mjs'

const user=(text,turn='t')=>({type:'USER_INPUT',status:'DONE',user:text,turn,at:new Date().toISOString()})
const say=(text,o={})=>({type:'PLANNER_RESPONSE',status:'DONE',text,at:new Date().toISOString(),end:new Date().toISOString(),...o})
const K='a'.repeat(32),K2='b'.repeat(32)
const command=(key=K)=>({type:'GENERIC',status:'WAITING',tool:'run_command',ask:{permission:true,action:'command',target:'ls -la',detail:[['BypassSandbox','true']],reason:'查看',key}})
const question={type:'ASK_QUESTION',status:'WAITING',ask:{permission:false,target:'',key:K2,questions:[
 {question:'颜色',multi:false,options:[{id:'1',label:'红'},{id:'2',label:'蓝'}]},{question:'时间',multi:true,options:[{id:'x',label:'早'},{id:'y',label:'晚'}]}]}}
const allowed=()=>true
function setup(t,extra={}){
 const top=mkdtempSync(join(realpathSync(tmpdir()),'ar-agya-')),root=join(top,'antigravity'),work=join(top,'项目 a'),config=join(top,'config','projects')
 mkdirSync(work);mkdirSync(join(root,'annotations'),{recursive:true});mkdirSync(config,{recursive:true})
 const db=new DatabaseSync(join(root,'conversation_summaries.db'))
 db.exec(`CREATE TABLE conversation_summaries(conversation_id text,title text,preview text,last_modified_time text,workspace_uris text,
  status text,project_id text,not_fully_idle int,parent_conversation_id text,killed int)`)
 const uri=pathToFileURL(work).href,pid=randomUUID()
 const add=(id=randomUUID(),project=pid)=>{
  const dir=join(root,'brain',id,'.system_generated','logs')
  mkdirSync(dir,{recursive:true});writeFileSync(join(dir,'transcript_full.jsonl'),'')
  db.prepare('INSERT INTO conversation_summaries VALUES(?,?,?,?,?,?,?,0,?,0)').run(id,'会话','',new Date().toISOString().replace('T',' ').replace('Z','+00:00'),JSON.stringify([uri]),'CASCADE_RUN_STATUS_IDLE',project,'')
  return id
 }
 const project=(o={})=>{const id=o.id||randomUUID();writeFileSync(join(config,id+'.json'),JSON.stringify({id,name:'项目甲',projectResources:{resources:[{gitFolder:{folderUri:uri}}]},...o}));return id}
 const store=taskStore(join(top,'state')),s={root,work,uri,pid,db,add,project,store,list:[user('旧'),say('旧答')],calls:[]}
 s.a=createAntigravity({root,call:async(p,b)=>{
  if(p==='/health')return {ok:true,version:extra.version??2}
  if(p==='/models')return {models:[{id:'g-low',ref:'L'},{id:'g-high',ref:'H'}],groups:[{id:'g',name:'G',levels:['low','high']}],base:'H'}
  if(p==='/steps')return {steps:s.list}
  s.calls.push([p,b])
  if(p==='/send')s.list=[...s.list,user(b.text,'p')]
  return p==='/create'?s.made:{ok:true}
 }})
 t.after(()=>{db.close();store.close();rmSync(top,{recursive:true})})
 return s
}
const auth=(s,o={})=>({id:'d',store:s.store,credential:'cred',rpId:'x',verify:(c,p)=>p==='ok:'+c.toString('base64'),...o})
async function sent(s){
 s.add()
 const key=(await s.a.list()).rows[0].key,q={path:'/send',key,text:'做事',requestId:randomUUID()}
 const r=await s.a.request('/send',q,allowed,{...auth(s),task:s.store.begin('d',q)})
 return {key,tag:r.tag,poll:(a=auth(s))=>s.a.request('/progress',{key,tag:r.tag},allowed,a),
  act:(b,a=auth(s))=>s.a.request('/decision',{key,tag:r.tag,...b},allowed,a)}
}
const decided=s=>s.calls.filter(c=>c[0]==='/decide').map(c=>c[1])

test('放行操作须通过这台设备的验证，且一次验证只能用一次',async t=>{
 const s=setup(t),j=await sent(s)
 s.list.push(command())
 const p=await j.poll(),c=p.card
 assert.deepEqual([p.state,p.phase,c.kind,c.action,c.target,c.token],['waiting','auth','permission','command','ls -la',K])
 assert.equal((await j.act({token:K,action:'accept',proof:'错'})).ok,false)
 assert.equal((await j.act({token:K,action:'accept',proof:'ok:'+c.challenge})).ok,false)
 assert.equal(decided(s).length,0)
 const again=(await j.poll()).card
 assert.notEqual(again.challenge,c.challenge)
 assert.equal((await j.act({token:K2,action:'accept',proof:'ok:'+again.challenge})).ok,false)
 assert.equal((await j.act({token:K,action:'accept',proof:'ok:'+again.challenge},auth(s,{id:'别的设备'}))).ok,false)
 assert.equal((await j.act({token:K,action:'accept',proof:'ok:'+again.challenge})).ok,true)
 assert.deepEqual(decided(s).map(x=>[x.key,x.allow]),[[K,true]])
})

test('拒绝不需要验证；没有通行密钥或内容不完整时不给卡片',async t=>{
 const s=setup(t),j=await sent(s)
 s.list.push(command())
 const p=await j.poll(auth(s,{credential:undefined}))
 assert.equal(p.card,undefined);assert.match(p.note,/没有启用通行密钥/)
 assert.equal((await j.act({token:K,action:'decline'})).ok,true)
 assert.deepEqual(decided(s).map(x=>x.allow),[false])
 s.list[s.list.length-1]=command(undefined);delete s.list.at(-1).ask.key
 const q=await j.poll()
 assert.equal(q.card,undefined);assert.match(q.note,/在 Mac 上授权：ls -la/)
 assert.equal((await j.act({action:'decline'})).ok,false)
})

test('回答提问：单选、多选按编号转交，选择不合法不提交',async t=>{
 const s=setup(t),j=await sent(s)
 s.list.push(question)
 const c=(await j.poll()).card
 assert.deepEqual([c.kind,c.challenge,c.questions[1].multi,c.questions[0].options],['choice',undefined,true,[{label:'红'},{label:'蓝'}]])
 for(const picks of [[[1]],[[0,1],[0]],[[],[0]],[[5],[0]],[[0],[1,1]]])assert.equal((await j.act({token:K2,action:'answer',picks})).ok,false)
 assert.equal((await j.act({token:K2,action:'accept'})).ok,false)
 assert.equal((await j.act({token:K2,action:'answer',picks:[[1],[0,1]]})).ok,true)
 assert.deepEqual(decided(s).map(x=>x.picks),[[['2'],['x','y']]])
})

test('Mac 上发起的任务也能在手机上处理；已处理的不再提交',async t=>{
 const s=setup(t);s.add();s.list=[user('Mac 的问题','m1'),command()]
 const key=(await s.a.list()).rows[0].key
 await s.a.observe(s.store)
 const feed=await s.a.desktopFeed(key,'m1',auth(s)),c=feed.card
 assert.equal(c.target,'ls -la');assert.equal(feed.note,undefined)
 const go=()=>s.a.request('/decision',{key,tag:'m1',token:K,action:'accept',proof:'ok:'+c.challenge},allowed,auth(s))
 s.list[1]={...command(),status:'DONE'}
 assert.equal((await go()).ok,false)
 s.list[1]=command()
 assert.equal((await go()).ok,true)
 assert.equal(decided(s).length,1)
})

test('新建会话：只列可用项目，落到所选文件夹，进索引前也能查进度',async t=>{
 const s=setup(t);s.project({id:s.pid});s.project({archived:true});s.project({sidecar:{}});s.project({projectResources:{}})
 const {targets}=await s.a.list()
 assert.equal(targets.length,1);assert.equal(targets[0].agent,'Antigravity');assert.ok(isAntigravityProject(targets[0].token))
 const make=(o={})=>{const q={path:'/antigravity/create',project:targets[0].project,target:targets[0].token,text:'开始',requestId:randomUUID(),...o};return s.a.create(q,allowed,{...auth(s),task:s.store.begin('d',q)})}
 assert.equal(s.a.folder({project:targets[0].project,target:targets[0].token}),s.work)
 assert.equal((await make({target:'agp'+'0'.repeat(24)})).ok,false)
 s.made={id:randomUUID(),uris:['file:///tmp']}
 assert.equal((await make()).ok,false)
 assert.equal(s.calls.some(c=>c[0]==='/send'),false)
 s.list=[];s.made={id:randomUUID(),uris:[s.uri]}
 const r=await make()
 assert.equal(r.ok,true)
 assert.deepEqual([s.calls.at(-1)[1].id,s.calls.at(-1)[1].model],[s.made.id,'g-high'])
 const poll=()=>s.a.request('/progress',{key:r.key,tag:r.tag},allowed,auth(s))
 assert.equal((await poll()).phase,'sent')
 s.add(s.made.id);s.list.push(say('好了'))
 await s.a.list();await poll()
 assert.equal((await poll()).answer,'好了')
})

test('旧版扩展不提供新建',async t=>{
 const s=setup(t,{version:1});s.project()
 assert.deepEqual((await s.a.list()).targets,[])
})
