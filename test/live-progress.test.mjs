import test from 'node:test'
import assert from 'node:assert/strict'
import {capture,liveView} from '../installer/app/live-progress.mjs'
import {claudeEvent} from '../installer/app/desktop-tasks.mjs'

test('直连的阶段和正文按轮次、消息编号合并，过滤其他会话及内部事件',()=>{
 const job={id:'thread'}
 const send=(method,data)=>capture(job,{method,params:{threadId:'thread',turnId:'turn',...data}})
 send('item/started',{item:{type:'agentMessage',phase:'commentary',id:'a'}})
 send('item/agentMessage/delta',{itemId:'a',delta:'正在'})
 assert.deepEqual(liveView(job).steps,[])
 job.turnId='turn'
 assert.deepEqual(liveView(job).steps,['正在'])
 send('item/completed',{item:{type:'agentMessage',phase:'commentary',id:'a',text:'正在读取'}})
 send('item/agentMessage/delta',{itemId:'a',delta:'重复'})
 send('item/completed',{item:{type:'reasoning',id:'b',text:'内部'}})
 send('item/started',{item:{type:'commandExecution',id:'c',command:'不展示'}})
 send('item/completed',{item:{type:'commandExecution',id:'c',aggregatedOutput:'不展示'}})
 for(const other of [{turnId:'other'},{threadId:'other'},{turnId:null}])send('item/agentMessage/delta',{...other,itemId:'d',delta:'错轮'})
 for(const delta of ['第一','段'])send('item/agentMessage/delta',{itemId:'d',delta})
 assert.deepEqual(liveView(job),{steps:['正在读取'],tools:[{name:'运行命令'}],draft:'第一段'})
})
test('Claude 只提取同一条消息链上的公开文字和工具类别',()=>{
 const row={cwd:'/mock',sessionId:'demo',timestamp:new Date().toISOString()}
 const start={...row,type:'user',uuid:'u',entrypoint:'claude-desktop',turnOrigin:'human',message:{content:'模拟'}}
 const reply={...row,type:'assistant',uuid:'a',parentUuid:'u',message:{content:[{type:'thinking',thinking:'私有'},{type:'text',text:'正在核对'},{type:'tool_use',name:'Read',input:{file_path:'私有'}}]}}
 const result=claudeEvent({sid:'demo',cwd:'/mock'},[start,reply,{...reply,parentUuid:'other',uuid:'b'}])
 assert.deepEqual(result.feed,{steps:['正在核对'],tools:[{name:'读取文件'}]})
})

test('手机 Claude 同一轮公开进度和最终结果分开，最终结果仍需两次一致',async t=>{
 const fs=await import('node:fs')
 const {join,dirname}=await import('node:path')
 const home=process.env.HOME,tmp=fs.mkdtempSync(join((await import('node:os')).tmpdir(),'ar-steps-'))
 t.after(()=>{process.env.HOME=home;fs.rmSync(tmp,{recursive:true})})
 process.env.HOME=tmp
 const {recordFile,progress}=await import('../installer/app/resume.mjs?test-progress')
 const job={t:{sid:'test',cwd:'/mock'},offset:0,tag:'AR-01234567',at:Date.now()}
 const file=recordFile(job.t)
 assert.ok(file.startsWith(tmp+'/'))
 fs.mkdirSync(dirname(file),{recursive:true})
 const rows=[
  {type:'user',uuid:'u',message:{content:'from-plugin="ar-remote">\n[AR-01234567] 模拟'}},
  {type:'assistant',uuid:'a',parentUuid:'u',message:{content:[{type:'text',text:'核对中'},{type:'tool_use',name:'Bash',input:{command:'不显示'}}]}},
  {type:'assistant',uuid:'b',parentUuid:'a',message:{content:[{type:'text',text:'完成'}],stop_reason:'end_turn'}}
 ]
 fs.writeFileSync(file,rows.map(row=>JSON.stringify({...row,sessionId:'test',cwd:'/mock'})+'\n').join(''))
 const first=await progress(job)
 assert.equal(first.state,'working')
 assert.deepEqual(first.steps,['核对中'])
 assert.deepEqual(first.tools,[{name:'运行命令'}])
 const second=await progress(job)
 assert.equal(second.state,'done')
 assert.equal(second.answer,'完成')
})
