import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,writeFileSync,mkdirSync,realpathSync,symlinkSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {randomUUID} from 'node:crypto'
import {DatabaseSync} from 'node:sqlite'
import {createAntigravity,viewTurn} from '../installer/app/antigravity.mjs'
import {taskStore} from '../installer/app/tasks.mjs'

const user=(text,turn='t')=>({type:'USER_INPUT',status:'DONE',user:text,turn,at:new Date().toISOString()})
const say=(text,o={})=>({type:'PLANNER_RESPONSE',status:'DONE',text,at:new Date().toISOString(),end:new Date().toISOString(),...o})
const cmd=o=>({type:'RUN_COMMAND',status:'DONE',tool:'run_command',...o})
function setup(t){
 const root=mkdtempSync(join(realpathSync(tmpdir()),'ar-agy-')),work=join(root,'项目 a')
 mkdirSync(work);mkdirSync(join(root,'annotations'))
 const db=new DatabaseSync(join(root,'conversation_summaries.db'))
 db.exec(`CREATE TABLE conversation_summaries(conversation_id text,title text,preview text,last_modified_time text,workspace_uris text,
  status text,project_id text,not_fully_idle int,parent_conversation_id text,killed int)`)
 const add=(uris,o={})=>{
  const id=randomUUID(),dir=join(root,'brain',id,'.system_generated','logs')
  mkdirSync(dir,{recursive:true});writeFileSync(join(dir,'transcript_full.jsonl'),o.log||'')
  db.prepare('INSERT INTO conversation_summaries VALUES(?,?,?,?,?,?,?,0,?,0)').run(id,o.title||'会话','',new Date().toISOString().replace('T',' ').replace('Z','+00:00'),JSON.stringify(uris),'CASCADE_RUN_STATUS_IDLE','p1',o.parent||'')
  return id
 }
 const store=taskStore(join(root,'state'))
 t.after(()=>{db.close();store.close();rmSync(root,{recursive:true})})
 return {root,work,db,add,store,uri:pathToFileURL(work).href}
}
const allowed=()=>true

test('只列目录唯一且存在、未归档的会话；标题里的归档字样不算数',async t=>{
 const s=setup(t),ok=s.add([s.uri],{title:'archived:true 说明'})
 writeFileSync(join(s.root,'annotations',ok+'.pbtxt'),'title:"archived:true \\" x" last_user_view_time:{seconds:1}')
 const gone=s.add([s.uri]);writeFileSync(join(s.root,'annotations',gone+'.pbtxt'),'title:"x" archived:true')
 s.add([]);s.add([s.uri,s.uri]);s.add([pathToFileURL(join(s.root,'无')).href]);s.add([s.uri],{parent:ok})
 const a=createAntigravity({root:s.root,call:async()=>{throw Error('off')}})
 const {rows,online}=await a.list()
 assert.equal(online,false)
 assert.deepEqual(rows.map(r=>[r.sid,r.status,r.name]),[[ok.slice(0,8),'old','项目 a']])
 const out=await a.request('/history?key='+rows[0].key,{},allowed,{id:'d'})
 assert.equal(out.send.mode,'view')
 const sent=await a.request('/send',{key:rows[0].key,text:'x'},allowed,{id:'d',store:s.store})
 assert.equal(sent.ok,false)
})

test('历史只含公开文字，去掉包装和手机标记，并可分页',async t=>{
 const s=setup(t),line=o=>JSON.stringify(o)+'\n'
 let log=line({source:'USER_EXPLICIT',type:'USER_INPUT',content:'<USER_REQUEST>\n[AR-0a1b2c3d] 来自手机\n你好\n</USER_REQUEST>\n<ADDITIONAL_METADATA>\n时间\n</ADDITIONAL_METADATA>'})
 log+=line({source:'SYSTEM',type:'SYSTEM_MESSAGE',content:'内部'})+line({source:'MODEL',type:'GENERIC',content:'输出'})+line({source:'MODEL',type:'PLANNER_RESPONSE',thinking:'想'})
 for(let i=0;i<25;i++)log+=line({source:'MODEL',type:'PLANNER_RESPONSE',content:'答'+i})
 s.add([s.uri],{log})
 const a=createAntigravity({root:s.root,call:async()=>({ok:true,steps:[]})}),key=(await a.list()).rows[0].key
 const last=await a.request('/history?key='+key,{},allowed,{id:'d'})
 assert.equal(last.page.length,20);assert.equal(last.next,6)
 const first=await a.request('/history?key='+key+'&before=6',{},allowed,{id:'d'})
 assert.deepEqual(first.page[0],{role:'user',phone:true,text:'你好'})
 assert.equal(first.page.length,6);assert.equal(first.next,null)
})

test('发送认领自己的回复：待授权提示、实时正文、两次一致才完成，且只投递一次',async t=>{
 const s=setup(t),id=s.add([s.uri]),sent=[]
 let list=[user('旧'),say('旧答')]
 const a=createAntigravity({root:s.root,call:async(p,b)=>{
  if(p==='/send'){sent.push(b);list=[...list,user(b.text,'turn2')];return {ok:true}}
  return {ok:true,steps:list}
 }})
 const key=(await a.list()).rows[0].key,requestId=randomUUID()
 const q={path:'/send',key,text:'继续',requestId},auth={id:'d',store:s.store,task:s.store.begin('d',q)}
 const r=await a.request('/send',q,allowed,auth)
 assert.equal(r.ok,true);assert.equal(sent.length,1);assert.equal(sent[0].id,id)
 assert.equal((await a.request('/send',{...q,text:'再来'},allowed,auth)).mode,'busy')
 const poll=()=>a.request('/progress',{key,tag:r.tag},allowed,auth)
 list.push(say('先看看',{calls:1}),cmd({status:'WAITING',ask:{permission:true,target:'ls'}}))
 let p=await poll()
 assert.deepEqual([p.state,p.phase,p.note],['waiting','auth','等待你在 Mac 上授权：ls'])
 list[4]=cmd();list.push(say('写到一半',{status:'GENERATING'}))
 p=await poll()
 assert.equal(p.draft,'写到一半');assert.deepEqual(p.steps,['先看看']);assert.equal(p.tools[0].name,'运行命令')
 assert.equal((await a.request('/progress',{key,tag:r.tag},allowed,{id:'别的设备',store:s.store})).state,'error')
 list[5]=say('完整回答')
 assert.equal((await poll()).state,'working')
 p=await poll()
 assert.deepEqual([p.state,p.answer],['done','完整回答'])
 assert.equal((await poll()).answer,'完整回答')
 assert.equal(sent.length,1)
})

test('执行中、待授权或权限变化时不投递；归属不明时报错',async t=>{
 const s=setup(t);s.add([s.uri])
 let list=[user('旧'),cmd({status:'WAITING',ask:{permission:true,target:'rm'}})],sent=0
 const a=createAntigravity({root:s.root,call:async(p,b)=>{if(p==='/send'){sent++;list=[...list,user(b.text)]}return {ok:true,steps:list}}})
 const key=(await a.list()).rows[0].key
 const go=(ok=allowed)=>{const q={path:'/send',key,text:'x',requestId:randomUUID()};return a.request('/send',q,ok,{id:'d',store:s.store,task:s.store.begin('d',q)})}
 assert.equal((await go()).mode,'busy')
 list=[user('旧'),say('答')]
 s.db.exec("UPDATE conversation_summaries SET status='CASCADE_RUN_STATUS_RUNNING'")
 assert.equal((await go()).mode,'busy')
 s.db.exec("UPDATE conversation_summaries SET status='CASCADE_RUN_STATUS_IDLE'")
 let n=0
 assert.equal((await go(()=>++n<2)).ok,false)
 assert.equal(sent,0)
 const r=await go()
 assert.equal(r.ok,true)
 list.push(say('半',{calls:1}),user('Mac 上的新消息'))
 assert.equal((await a.request('/progress',{key,tag:r.tag},allowed,{id:'d',store:s.store})).state,'error')
})

test('服务重启后凭编号继续核对，Mac 发起的任务单独记录',async t=>{
 const s=setup(t),id=s.add([s.uri])
 let list=[user('Mac 的问题','m1'),say('在写',{status:'GENERATING'})]
 s.db.exec("UPDATE conversation_summaries SET status='CASCADE_RUN_STATUS_RUNNING'")
 const make=()=>createAntigravity({root:s.root,call:async(p,b)=>{if(p==='/send')list=[...list,user(b.text,'p1')];return {ok:true,steps:list}}})
 let a=make();const key=(await a.list()).rows[0].key
 await a.observe(s.store)
 assert.deepEqual([s.store.overview('d',key).source,s.store.overview('d',key).tag],['desktop','m1'])
 assert.equal((await a.desktopFeed(key,'m1')).draft,'在写')
 list[1]=say('写完');s.db.exec("UPDATE conversation_summaries SET status='CASCADE_RUN_STATUS_IDLE'")
 await a.observe(s.store)
 assert.equal(s.store.overview('d',key).state,'done')
 const q={path:'/send',key,text:'继续',requestId:randomUUID()}
 const r=await a.request('/send',q,allowed,{id:'d',store:s.store,task:s.store.begin('d',q)})
 list.push(say('重启后的回答'))
 a=make();const [c]=s.store.active()
 assert.equal(c.id,id);a.restore(c,s.store)
 await a.list();await a.poll(c,s.store);await a.poll(c,s.store)
 assert.equal(s.store.result('d',key,r.tag,'p1').answer,'重启后的回答')
 await a.observe(s.store)
 assert.equal(s.store.overview('d',key).source,undefined)
})

test('停止和出错只按结构化状态判断',()=>{
 assert.equal(viewTurn([say('说到失败',{calls:1}),cmd({status:'CANCELED'})]).issue,'interrupted')
 assert.equal(viewTurn([{type:'ERROR_MESSAGE',status:'DONE'}]).issue,'failed')
 assert.equal(viewTurn([cmd({status:'ERROR'}),say('好了')]).answer,'好了')
})

test('额度换算成已用比例，用尽与读不到分开，成功结果短时复用',async t=>{
 const s=setup(t),reset='2026-12-27T14:29:54Z'
 const read=async b=>createAntigravity({root:s.root,call:async()=>({buckets:b})}).usage()
 const week=async remaining=>(await read([{id:'gemini-weekly',remaining,reset}]))?.week
 assert.deepEqual(await week(0.4747),{used:53,reset:Date.parse(reset)})
 assert.equal((await week(0.001)).used,99)
 assert.equal((await week(0)).used,100)
 assert.equal(await week(undefined),undefined)
 assert.equal(await read([{id:'other',remaining:1}]),null)
 let n=0
 const a=createAntigravity({root:s.root,call:async p=>{assert.equal(p,'/quota');if(++n===1)throw Error('off');return {buckets:[{id:'gemini-weekly',remaining:.5,reset}]}}})
 assert.equal(await a.usage(),null)
 assert.equal((await a.usage()).week.used,50)
 await a.usage();assert.equal(n,2)
})

test('会话产出文件：只列顶层普通文件、分块读取、校验权限与文件变化',async t=>{
 const s=setup(t),id=s.add([s.uri]),dir=join(s.root,'brain',id)
 const big=Buffer.alloc(300*1024,65);big[0]=35;big[big.length-1]=90
 writeFileSync(join(dir,'report.md'),big)
 writeFileSync(join(dir,'note.txt'),'hello')
 writeFileSync(join(dir,'shot.png'),Buffer.from([137,80,78,71]))
 writeFileSync(join(dir,'doc.pdf'),Buffer.from('%PDF-1.4'))
 writeFileSync(join(dir,'empty.txt'),'')
 writeFileSync(join(dir,'.hidden'),'secret')
 writeFileSync(join(dir,'report.md.metadata.json'),'{}')
 writeFileSync(join(dir,'report.md.resolved'),'old')
 writeFileSync(join(dir,'report.md.resolved.0'),'old0')
 mkdirSync(join(dir,'sub'));writeFileSync(join(dir,'sub','nested.md'),'nested')
 symlinkSync(join(dir,'note.txt'),join(dir,'link.txt'))
 const a=createAntigravity({root:s.root,call:async()=>({ok:true,steps:[]})}),key=(await a.list()).rows[0].key
 const h=await a.request('/history?key='+key,{},allowed,{id:'d'})
 assert.equal(h.artifacts,4)
 const hRO=await a.request('/history?key='+key,{},()=>false,{id:'d'})
 assert.equal(hRO.artifacts,undefined)
 assert.deepEqual(await a.request('/artifacts',{key},()=>false,{id:'d'}),{ok:false,reason:'此设备未开放下载'})
 const list=await a.request('/artifacts',{key},allowed,{id:'d'})
 assert.equal(list.ok,true)
 assert.deepEqual(new Map(list.files.map(f=>[f.name,f.kind])),new Map([['report.md','markdown'],['note.txt','text'],['shot.png','image'],['doc.pdf','']]))
 const md=list.files.find(f=>f.name==='report.md')
 assert.deepEqual(await a.request('/artifacts/get',{key,id:md.id,offset:0},()=>false,{id:'d'}),{ok:false,reason:'此设备未开放下载'})
 const c1=await a.request('/artifacts/get',{key,id:md.id,offset:0},allowed,{id:'d'})
 const c2=await a.request('/artifacts/get',{key,id:md.id,offset:c1.raw.length},allowed,{id:'d'})
 assert.ok(Buffer.isBuffer(c1.raw)&&Buffer.isBuffer(c2.raw))
 assert.deepEqual(Buffer.concat([c1.raw,c2.raw]),big)
 assert.equal((await a.request('/artifacts/get',{key,id:md.id,offset:big.length},allowed,{id:'d'})).ok,false)
 writeFileSync(join(dir,'report.md'),'changed')
 assert.deepEqual(await a.request('/artifacts/get',{key,id:md.id,offset:0},allowed,{id:'d'}),{ok:false,reason:'文件已变化或不存在，请刷新'})
})
