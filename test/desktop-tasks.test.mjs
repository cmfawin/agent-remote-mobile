import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,realpathSync,mkdirSync,writeFileSync,appendFileSync,unlinkSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,dirname} from 'node:path'
import {randomUUID} from 'node:crypto'
import {taskStore,trackingLimit} from '../installer/app/tasks.mjs'
import {desktopMonitor,codexEvent,claudeEvent,askedAt,maybeWaiting} from '../installer/app/desktop-tasks.mjs'

const now=Date.now(),stamp=new Date(now).toISOString()
const cx={id:'test',key:'demo'}
const event=payload=>({type:'event_msg',timestamp:stamp,payload:{turn_id:'turn',...payload}})
const start=event({type:'task_started',turn_attribution:{turn_trigger:'composer'},started_at:(now-10000)/1000})
const user=event({type:'item_completed',thread_id:cx.id,item:{type:'UserMessage',content:[{type:'text',text:'模拟'}]}})
const end=event({type:'task_complete',completed_at:now/1000})
test('Codex 只跟踪当前会话的人工输入，过滤手机和自动任务',()=>{
 const parse=(a,b)=>codexEvent(cx,[a,b],()=>false)
 assert.equal(parse(start,user).state,'working')
 const ios=event({...start.payload,turn_attribution:{turn_trigger:'remote_ios'}})
 assert.equal(parse(ios,user).state,'working')
 assert.equal(codexEvent(cx,[ios,user,end],()=>false).state,'done')
 assert.equal(codexEvent(cx,[ios,user],()=>true),null)
 assert.equal(parse(start,event({...user.payload,thread_id:'other'})),null)
 assert.equal(parse(event({...start.payload,turn_attribution:{turn_trigger:'automation_heartbeat_scheduled'}}),user),null)
 assert.equal(parse(start,event({...user.payload,item:{type:'UserMessage',content:[{type:'text',text:'[AR-Codex:'+randomUUID()+']'}]}})),null)
 assert.equal(codexEvent(cx,[start,user],()=>true),null)
 assert.equal(codexEvent(cx,[start,user,event({type:'turn_aborted'})],()=>false).phase,'interrupted')
})
test('Claude 只跟随主会话的消息链，手机接续后不挂在上一轮',()=>{
 const t={cwd:'/mock',sid:'demo'}
 const row={sessionId:t.sid,cwd:t.cwd,timestamp:stamp}
 const input={...row,type:'user',uuid:'u',entrypoint:'claude-desktop',turnOrigin:'human',message:{content:'模拟'}}
 const reply={...row,type:'assistant',uuid:'a',parentUuid:'u',message:{stop_reason:'end_turn'}}
 const parse=(...rows)=>claudeEvent(t,[input,...rows])
 assert.equal(parse({...reply,parentUuid:'x'}).state,'working')
 assert.equal(parse({...reply,isSidechain:true}).state,'working')
 assert.equal(parse({...reply,message:{stop_reason:'tool_use'}}).state,'working')
 assert.equal(parse(reply).state,'done')
 assert.equal(parse({...reply,isApiErrorMessage:true}).phase,'failed')
 assert.equal(parse(reply,{...input,uuid:'p',turnOrigin:'peer',isMeta:true}),null)
})
test('Codex 申请额外权限超过 10 秒没有结果时标为等确认，有结果后恢复',async t=>{
 const dir=realpathSync(mkdtempSync(join(tmpdir(),'ar-asked-'))),home=process.env.HOME
 process.env.HOME=dir
 const db=taskStore(dir)
 t.after(()=>{process.env.HOME=home;db.close();rmSync(dir,{recursive:true})})
 const file=join(dir,'.codex','sessions','rollout-test.jsonl');mkdirSync(dirname(file),{recursive:true})
 const item=(ago,payload)=>({type:'response_item',timestamp:new Date(Date.now()-ago).toISOString(),payload})
 const ask=(id,ago)=>item(ago,{type:'custom_tool_call',name:'exec',call_id:id,input:'text(await tools.exec_command({cmd:"模拟",sandbox_permissions:"require_escalated"}))'})
 const plain=item(60000,{type:'function_call',name:'exec_command',call_id:'p',arguments:'{"cmd":"grep require_escalated"}'})
 const json=item(60000,{type:'function_call',call_id:'j',arguments:JSON.stringify({cmd:'x',sandbox_permissions:'require_escalated'})})
 const put=(...rows)=>writeFileSync(file,rows.map(x=>JSON.stringify(x)+'\n').join(''))
 assert.equal(askedAt([start,plain]),undefined)
 assert.ok(askedAt([start,json]));assert.equal(askedAt([json,start]),undefined)
 const thread={...cx,file,desktopFile:file},phase=async()=>{await desktopMonitor(db)([thread]);return db.overview('device',cx.key).phase}
 put(start,user,ask('a',3000));assert.equal(await phase(),'working');assert.equal(await maybeWaiting(thread,'turn'),false)
 put(start,user,ask('a',30000));assert.equal(await phase(),'wait');assert.equal(await maybeWaiting(thread,'turn'),true)
 assert.equal(await maybeWaiting(thread,'other'),false)
 assert.equal(await maybeWaiting({...thread,file:join(dir,'rollout-test.jsonl')},'turn'),false)
 put(start,user,ask('a',30000),item(0,{type:'custom_tool_call_output',call_id:'a',output:'x'}));assert.equal(await phase(),'working')
})
test('模拟桌面文件从执行、等待到完成，重启保留状态，移除文件后清掉旧状态',async t=>{
 const dir=realpathSync(mkdtempSync(join(tmpdir(),'ar-desktop-')))
 const home=process.env.HOME
 process.env.HOME=dir
 let db=taskStore(dir)
 t.after(()=>{process.env.HOME=home;db.close();rmSync(dir,{recursive:true})})
 const file=join(dir,'.codex','sessions','rollout-test.jsonl')
 mkdirSync(dirname(file),{recursive:true})
 const target={...cx,desktopFile:file}
 const scan=desktopMonitor(db)
 const get=()=>db.overview('device',cx.key)
 writeFileSync(file,[start,user,event({type:'mock',padding:'x'.repeat(150000)})].map(x=>JSON.stringify(x)+'\n').join(''))
 await scan([target])
 assert.equal(get().state,'working')
 await scan([{...target,status:'auth'}])
 assert.equal(get().state,'waiting')
 appendFileSync(file,JSON.stringify(end)+'\n')
 await scan([target])
 assert.equal(get().elapsed,10000)
 db.close();db=taskStore(dir)
 assert.equal(get().state,'done')
 unlinkSync(file)
 await desktopMonitor(db)([target])
 assert.equal(get(),undefined)
 db.desktop(cx.key,{tag:'old',started:now-trackingLimit-1,phase:'working',state:'working'})
 assert.equal(get(),undefined)
})
