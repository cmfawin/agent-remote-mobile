import test from 'node:test'
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {appendFileSync,mkdirSync,mkdtempSync,realpathSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {randomUUID} from 'node:crypto'
import {readChoices,openChoices} from '../installer/app/choices.mjs'

test('只认纯文字选项，桌面版自带操作和异常内容不显示',()=>{
 const after=randomUUID(),read=actions=>readChoices({afterUuid:after,ask:'继续吗？',actions})
 assert.deepEqual(read([{label:' 按这个改 '},{label:'先不改'}]),{after,list:['按这个改','先不改']})
 assert.deepEqual(read([{label:'归档',action:'archive'},{label:'先不改'},{label:'先不改'},{label:' '},{label:1},null]).list,['先不改'])
 for(const box of [undefined,null,{},{afterUuid:after},{afterUuid:after,actions:[]},{afterUuid:'x',actions:[{label:'a'}]},{afterUuid:after,actions:[{label:'长'.repeat(201)}]}])assert.equal(readChoices(box),null)
})

test('选项只在对应回复仍是会话最后一条时有效，不随会话列表下发',async t=>{
 const home=realpathSync(mkdtempSync(join(tmpdir(),'ar-choice-'))),cwd=join(home,'demo')
 t.after(()=>rmSync(home,{recursive:true}))
 const sid=randomUUID(),host='local_'+randomUUID(),answer=randomUUID()
 const sessions=join(home,'Library/Application Support/Claude/claude-code-sessions/a/b'),records=join(home,'.claude/projects',cwd.replace(/[^a-zA-Z0-9]/g,'-'))
 for(const d of [cwd,sessions,records])mkdirSync(d,{recursive:true})
 writeFileSync(join(sessions,host+'.json'),JSON.stringify({sessionId:host,cliSessionId:sid,cwd,title:'示例',answerBox:{afterUuid:answer,actions:[{label:'按这个改'},{label:'先不改'}]}}))
 const log=join(records,sid+'.jsonl')
 const row=(type,uuid,content,o)=>appendFileSync(log,JSON.stringify({type,uuid,sessionId:sid,cwd,message:{role:type,content},...o})+'\n')
 row('user',randomUUID(),'看一下')
 row('assistant',answer,[{type:'text',text:'要按这个改吗？'}])
 // 不可见的记录不影响判断
 row('user',randomUUID(),'系统附加',{isMeta:true})
 row('assistant',randomUUID(),[{type:'tool_use',name:'Read',input:{}}])
 const p=spawn(process.execPath,[fileURLToPath(new URL('../installer/app/local.mjs',import.meta.url))],{env:{...process.env,HOME:home,PATH:home},stdio:['ignore','pipe','inherit']})
 t.after(()=>p.kill())
 const [origin,secret]=await new Promise((ok,no)=>{p.once('error',no);p.stdout.once('data',d=>ok(String(d).trim().split('/#')))})
 const get=async path=>(await fetch(origin+path,{headers:{authorization:'Bearer '+secret}})).json()
 const {rows}=await get('/list')
 assert.equal(rows.length,1);assert.equal('choices' in rows[0],false)
 const last=async()=>(await get('/history?key='+rows[0].key)).last
 const choices=readChoices({afterUuid:answer,actions:[{label:'按这个改'}]})
 assert.equal(openChoices({choices},await last()),choices)
 row('user',randomUUID(),'按这个改')
 assert.equal(openChoices({choices},await last()),null)
 assert.equal(openChoices({choices:null},undefined),null);assert.equal(openChoices(undefined,undefined),null)
})
