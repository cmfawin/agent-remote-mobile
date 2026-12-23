// 手机上传：分块收齐后写入目标项目的 .agent-remote-uploads/日期/，发送时只把本机路径附在消息后。
// 文件只能由上传它的设备、发往同一项目目录的会话使用。
import {randomBytes} from 'node:crypto'
import {mkdirSync,writeFileSync,lstatSync} from 'node:fs'
import {join} from 'node:path'

// ngrok 中转实测只有约 10 KB/s，分块取 128 KB，单块失败只重传这一块。
export const CHUNK=128*1024,MAX_SIZE=10*1024*1024,MAX_FILES=4
export const UPLOAD_BODY=CHUNK+8192
const parts=new Map(),files=new Map()
const pad=n=>String(n).padStart(2,'0')
const safeName=name=>{
 const s=String(name||'').normalize('NFC').replace(/[\u0000-\u001f\u007f/\\:]/g,'_').replace(/^\.+/,'').trim()
 const dot=s.lastIndexOf('.'),ext=dot>0&&s.length-dot<=10?s.slice(dot):''
 return (s.slice(0,ext?dot:undefined).slice(0,60)||'file')+ext
}
// 已存在的上传目录必须是真实目录，不跟随符号链接写到项目外。
function folder(cwd){
 const root=join(cwd,'.agent-remote-uploads'),now=new Date()
 const day=join(root,now.getFullYear()+'-'+pad(now.getMonth()+1)+'-'+pad(now.getDate()))
 for(const dir of [root,day]){
  try{if(!lstatSync(dir).isDirectory())throw Error('上传目录异常')}
  catch(e){if(e.code!=='ENOENT')throw e;mkdirSync(dir,{mode:0o700})}
 }
 // 目录自带 .gitignore，项目用 Git 时不会被误提交，也不改项目自己的 .gitignore。
 try{writeFileSync(join(root,'.gitignore'),'*\n',{flag:'wx',mode:0o600})}catch(e){if(e.code!=='EEXIST')throw e}
 return {day,stamp:pad(now.getHours())+pad(now.getMinutes())+pad(now.getSeconds())}
}
// q: {upload, name, size, seq, data}，data 为解密后的二进制块。按顺序逐块接收；重复提交已收过的块直接返回当前进度。
export function receive(q,deviceId,cwd){
 const now=Date.now()
 for(const [k,v] of parts)if(now-v.time>10*60000)parts.delete(k)
 for(const [k,v] of files)if(now-v.time>24*3600000)files.delete(k)
 if(!cwd||typeof q.upload!=='string'||!/^[a-f0-9]{32}$/.test(q.upload)||!Number.isInteger(q.seq)||q.seq<0||!Buffer.isBuffer(q.data))return {ok:false,reason:'上传请求无效'}
 let p=parts.get(q.upload)
 if(q.seq===0&&!p){
  if(!Number.isInteger(q.size)||q.size<1||q.size>MAX_SIZE)return {ok:false,reason:'单个文件需小于 10 MB'}
  if([...parts.values()].filter(x=>x.deviceId===deviceId).length>=MAX_FILES)return {ok:false,reason:'同时上传的文件过多'}
  p={deviceId,cwd,name:safeName(q.name),size:q.size,chunks:[],got:0,time:now}
  parts.set(q.upload,p)
 }
 if(!p||p.deviceId!==deviceId||p.cwd!==cwd)return {ok:false,reason:'上传已失效，请重新选择文件'}
 if(p.file)return {ok:true,file:p.file,name:p.name}
 if(q.seq<p.chunks.length)return {ok:true,next:p.chunks.length}
 if(q.seq!==p.chunks.length)return {ok:false,reason:'上传顺序错误，请重新选择文件'}
 const buf=q.data
 if(!buf.length||buf.length>CHUNK||p.got+buf.length>p.size){parts.delete(q.upload);return {ok:false,reason:'文件内容与大小不符'}}
 p.chunks.push(Buffer.from(buf));p.got+=buf.length;p.time=now
 if(p.got<p.size)return {ok:true,next:p.chunks.length}
 const {day,stamp}=folder(cwd)
 const path=join(day,stamp+'-'+randomBytes(2).toString('hex')+'-'+p.name)
 writeFileSync(path,Buffer.concat(p.chunks),{flag:'wx',mode:0o600})
 p.chunks=[];p.file=randomBytes(12).toString('hex')
 files.set(p.file,{deviceId,cwd,path,time:now})
 return {ok:true,file:p.file,name:p.name}
}
// 返回附在正文后的路径说明；任何一个文件对不上就整条拒绝，不部分发送。
export function attach(ids,deviceId,cwd){
 if(!Array.isArray(ids)||!ids.length||ids.length>MAX_FILES||new Set(ids).size!==ids.length)throw Error('附件无效')
 const paths=ids.map(id=>{
  const f=typeof id==='string'&&files.get(id)
  if(!f||f.deviceId!==deviceId||f.cwd!==cwd||Date.now()-f.time>24*3600000)throw Error('附件已失效或不属于此项目，请重新上传')
  return f.path
 })
 return '\n\n[手机上传的附件，已保存在本机，请直接读取]\n'+paths.map(p=>'- '+p).join('\n')
}
