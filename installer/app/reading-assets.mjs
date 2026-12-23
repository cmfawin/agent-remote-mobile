// 只提供固定的本地排版资源，绝不按请求路径读取磁盘。
import {readFileSync} from 'node:fs'
import {gzipSync} from 'node:zlib'

const assets=new Map([
 ['/markdown-it-15.1.1.js',['vendor/markdown-it.min.js']],
 ['/diagram-1.1.3-2.js',['vendor/diagram.min.js','diagram-worker.js']]
])
const cache=new Map()
export function readingAsset(req,res){
 const files=assets.get(req.url)
 if(req.method!=='GET'||!files)return false
 if(!cache.has(req.url)){
  const js=files.map(file=>readFileSync(new URL(file,import.meta.url),'utf8')).join('\n;\n')
  cache.set(req.url,{js,gzip:gzipSync(js)})
 }
 const {js,gzip}=cache.get(req.url)
 const compressed=/\bgzip\b/.test(req.headers['accept-encoding']||'')
 if(compressed)res.setHeader('Content-Encoding','gzip')
 res.writeHead(200,{'Content-Type':'text/javascript; charset=utf-8','Vary':'Accept-Encoding',
  'Cache-Control':'public,max-age=31536000,immutable','Content-Security-Policy':"default-src 'none'"})
 res.end(compressed?gzip:js)
 return true
}
