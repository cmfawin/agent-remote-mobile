// 手机待取文件：只列出 ~/.agent-remote/outbox 顶层的普通文件（不含隐藏文件、子目录和符号链接）。
// 文件由 Mac 上的会话按用户要求放入；手机只能按编号分块读取这里的文件，不能指定路径。
import {readdirSync,lstatSync,openSync,fstatSync,readSync,closeSync,constants} from 'node:fs'
import {homedir} from 'node:os'
import {join} from 'node:path'
import {createHash} from 'node:crypto'

export const OUTBOX=join(homedir(),'.agent-remote','outbox')
export const DOWN_CHUNK=256*1024
// 编号含大小和修改时间：文件被替换或改动后旧编号失效，避免拼出前后不一致的文件
const idOf=(name,s)=>createHash('sha256').update(JSON.stringify([name,s.size,s.mtimeMs])).digest('hex').slice(0,24)
export function outboxList(){
 let entries
 try{entries=readdirSync(OUTBOX,{withFileTypes:true})}catch{return []}
 const files=[]
 for(const e of entries){
  if(!e.isFile()||e.name.startsWith('.'))continue
  try{
   const s=lstatSync(join(OUTBOX,e.name))
   if(s.isFile()&&s.size>0)files.push({id:idOf(e.name,s),name:e.name,size:s.size,time:s.mtimeMs})
  }catch{}
 }
 return files.sort((a,b)=>a.name.localeCompare(b.name,'zh'))
}
// 返回 offset 起最多 DOWN_CHUNK 字节；编号或位置不对返回 null
export function outboxChunk(id,offset){
 const f=typeof id==='string'&&outboxList().find(x=>x.id===id)
 if(!f||!Number.isSafeInteger(offset)||offset<0||offset>=f.size)return null
 const fd=openSync(join(OUTBOX,f.name),constants.O_RDONLY|constants.O_NOFOLLOW)
 try{
  const s=fstatSync(fd)
  if(!s.isFile()||s.size!==f.size)return null
  const buf=Buffer.alloc(Math.min(DOWN_CHUNK,f.size-offset))
  const n=readSync(fd,buf,0,buf.length,offset)
  return n===buf.length?buf:null
 }finally{closeSync(fd)}
}
