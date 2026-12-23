import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,writeFileSync,mkdirSync,realpathSync,symlinkSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {syncBuiltinESMExports} from 'node:module'
import child from 'node:child_process'
import {PassThrough} from 'node:stream'
import {EventEmitter} from 'node:events'

test('会话先返回文字和图片编号，图片按编号单独取；其他会话、链接文件和编号外的请求都取不到',async t=>{
 const cwd=mkdtempSync(join(realpathSync(tmpdir()),'ar-image-test-')),home=process.env.HOME,exec=child.execFile
 process.env.HOME=cwd
 const a=randomUUID(),b=randomUUID(),dir=id=>join(cwd,'.codex','visualizations','2026','12','23',id)
 for(const id of [a,b])mkdirSync(dir(id),{recursive:true})
 writeFileSync(join(cwd,'.codex','.codex-global-state.json'),'{}')
 const png=Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),Buffer.alloc(32)])
 writeFileSync(join(dir(a),'图.png'),png);writeFileSync(join(dir(b),'他.png'),png)
 writeFileSync(join(dir(a),'假.png'),'不是图片，只是改了后缀名的文字')
 writeFileSync(join(dir(a),'大.png'),Buffer.concat([png,Buffer.alloc(200*1024)]))
 symlinkSync(join(dir(b),'他.png'),join(dir(a),'链.png'))
 t.after(()=>{child.execFile=exec;process.env.HOME=home;t.mock.restoreAll();syncBuiltinESMExports();rmSync(cwd,{recursive:true})})
 let squeezed=0
 child.execFile=(file,args,options,cb)=>{
  assert.equal(file,'/usr/bin/sips')
  if(args[0]==='-g')return cb(null,{stdout:'pixelWidth: 3000\npixelHeight: 900\n'})
  squeezed++;assert.deepEqual(args.slice(0,2),['-Z','1400']);writeFileSync(args.at(-1),Buffer.from('ffd8ff00','hex'));cb(null,'')
 }
 const pic=(id,n)=>'!['+n+']('+join(dir(id),n+'.png')+')'
 const threads=[a,b].map(id=>({id,cwd,projectId:'p',source:'vscode',updatedAt:1,status:{type:'idle'}}))
 const text=['开头',pic(a,'图'),pic(a,'假'),pic(a,'大'),pic(a,'链'),pic(b,'他')].join('\n')
 t.mock.method(child,'spawn',()=>{
  const p=new EventEmitter();p.stdout=new PassThrough();p.stdin=new PassThrough();p.kill=()=>p.stdout.end()
  p.stdin.on('data',x=>{for(const line of String(x).trim().split('\n')){
   const {method,id}=JSON.parse(line)
   if(id)p.stdout.write(JSON.stringify({id,result:{'project/list':{data:[{id:'p',roots:[{path:cwd}]}]},'thread/list':{data:threads},
    'thread/turns/list':{data:[{id:'t',items:[{type:'agentMessage',text}]}]}}[method]||{}})+'\n')
  }})
  return p
 })
 syncBuiltinESMExports()
 const {codexList,codexRequest}=await import('../installer/app/codex.mjs?image')
 const rows=(await codexList()).rows,key=id=>rows.find(r=>r.sid===id.slice(-8)).key
 const get=(k,id)=>codexRequest('/preview',{key:k,id},()=>false,{})
 const out=await codexRequest('/history?key='+key(a),{},()=>false,{}),shots=out.page[0].previews
 assert.ok(!JSON.stringify(out).includes('data:image')&&!shots.some(p=>'src' in p||'path' in p))
 assert.deepEqual(shots.map(p=>[p.label,!!p.id]),[['图',true],['假',true],['大',true],['链',false],['他',false]])
 assert.equal((await get(key(a),shots[0].id)).src,'data:image/png;base64,'+png.toString('base64'))
 assert.equal((await get(key(a),shots[1].id)).ok,false)
 assert.match((await get(key(a),shots[2].id)).src,/^data:image\/jpeg;/)
 await get(key(a),shots[2].id);assert.equal(squeezed,1)
 for(const id of ['x',undefined,join(dir(a),'图.png')])assert.equal((await get(key(a),id)).ok,false)
 assert.equal((await get(key(b),shots[0].id)).ok,false)
})
