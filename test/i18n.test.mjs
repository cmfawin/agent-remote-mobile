import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {withText} from '../installer/app/i18n.mjs'

const read=f=>readFileSync(new URL('../installer/app/'+f,import.meta.url),'utf8'),han=/\p{Script=Han}/u
const load=(language,saved)=>{
 const store=new Map(saved?[['ar-lang',saved]]:[]),document={documentElement:{}}
 const localStorage=saved===null?{getItem(){throw Error()},setItem(){throw Error()}}:{getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v)}
 return {store,document,...new Function('navigator','localStorage','document',read('i18n.js')+';return {EN,LOOSE,T,setLang,locale,lang:()=>lang}')({language},localStorage,document)}
}
// 页面脚本里 T('…') 和 T`…${x}…` 的键
function used(s){
 const out=[]
 for(let i=0;(i=s.indexOf('T',i))>=0;i++){
  if(/[\w$]/.test(s[i-1]||''))continue
  if(s.startsWith("T('",i)){let j=i+3;while(s[j]!=="'"){if(s[j]==='\\')j++;j++}out.push(s.slice(i+3,j))}
  else if(s[i+1]==='`'){
   let j=i+2,key='',n=0
   while(s[j]!=='`'){
    if(s[j]!=='$'||s[j+1]!=='{'){key+=s[j++];continue}
    let depth=1;j+=2
    while(depth){if(s[j]==='`'){j++;while(s[j]!=='`')j++}else if(s[j]==='{')depth++;else if(s[j]==='}')depth--;j++}
    key+='{'+n+++'}'
   }
   out.push(key)
  }
 }
 return out
}
// 去掉整行注释后，逐个取出字符串
const strings=s=>[...s.replace(/^\s*\/\/.*$/gm,'').matchAll(/'((?:[^'\\\n]|\\.)*)'/g)].map(m=>m[1])
const pages=['local.html','serve-client.js','devices.html']

test('语言：跟随系统，手选后记住，没有存储时也能用',()=>{
 for(const l of ['zh-CN','zh-TW','zh'])assert.equal(load(l).lang(),'zh')
 for(const l of ['en-US','ja-JP',''])assert.equal(load(l).lang(),'en')
 assert.equal(load('en-US','zh').lang(),'zh')
 const x=load('zh-CN');x.setLang('en')
 assert.deepEqual([x.lang(),x.store.get('ar-lang'),x.document.documentElement.lang,x.T('刷新')],['en','en','en','Refresh'])
 const y=load('en-US',null);y.setLang('zh');assert.equal(y.T('刷新'),'刷新')
 assert.deepEqual([load('ja-JP').locale(),load('en-GB').locale(),load('zh-TW').locale()],['en-US','en-GB','zh-CN'])
})

test('取词：代入、单复数、空值、认不出的原样显示',()=>{
 const {T,setLang}=load('en-US')
 assert.equal(T`${1} 个会话`,'1 session');assert.equal(T`${3} 个会话`,'3 sessions')
 assert.equal(T`${'12:00'} 前处理，逾期拒绝`,'Auto-denies at 12:00')
 assert.equal(T(''),'');assert.equal(T(undefined),undefined)
 assert.equal(T('没有收录的提示'),'没有收录的提示')
 assert.equal(T('Codex 自己的英文'),'Codex 自己的英文')
 assert.equal(T('上一条还在处理。消息可能未送达，请在 Mac 查看'),'The previous message is still being handled. The message may not have arrived. Check on the Mac')
 assert.equal(T('等待你在 Mac 上授权：rm -rf 目录 && echo $1'),'Waiting for your approval on the Mac: rm -rf 目录 && echo $1')
 setLang('zh');assert.equal(T`${3} 个会话`,'3 个会话');assert.equal(T('上一条还在处理'),'上一条还在处理')
})

test('页面用到的文案都有英文，参数一致，英文里没有中文',()=>{
 const {EN}=load('en-US')
 for(const f of pages)for(const k of used(read(f)))assert.ok(Object.hasOwn(EN,k),f+' 缺英文：'+k)
 for(const [k,v] of Object.entries(EN)){
  const slots=[...new Set(k.match(/\{\d\}/g))].sort()
  const text=typeof v==='function'?v(...slots):v
  assert.ok(text.trim()&&!han.test(text.replace('、','')),k)
  assert.deepEqual([...new Set(text.match(/\{\d\}/g))].sort(),slots,k)
 }
})

test('页面脚本里没有绕过对照表的中文',()=>{
 const {EN}=load('en-US')
 for(const f of pages){
  const s=read(f),script=s.slice(f.endsWith('.html')?s.lastIndexOf('<script>'):0),keys=new Set(used(script))
  for(const x of strings(script))if(han.test(x)&&!keys.has(x))
   assert.ok(Object.hasOwn(EN,x)||x.includes('中文')||/ 月 1 日$/.test(x),f+' 未处理：'+x)
 }
 // 管理页的固定文字在打开时统一替换
 for(const m of read('devices.html').split('<script>')[0].split('<main>')[1].matchAll(/>([^<>]+)</g))
  if(han.test(m[1]))assert.ok(Object.hasOwn(EN,m[1].trim()),'管理页缺英文：'+m[1].trim())
})

test('服务会返回给手机的提示都有英文',()=>{
 const {T}=load('en-US')
 // 只写日志、只在本机抛出或只交给助手的内容，手机看不到
 const internal=/^(Codex (连接中断|数据暂不可用|已断开|分页异常|会话归属冲突)|扩展|读不到默认模型|所选模型已不可用|记录过大|分页无效|文件夹不一致|会话身份无法确认|授权或项目已变化|手机会话项目已变化|任务状态已改变|会话已创建，但消息没有送到。$|未能更换模型$|未能启动$|--no-passkey|ngrok 用量统计|来自手机)/
 for(const f of ['serve.mjs','uploads.mjs','tasks.mjs','resume.mjs','codex.mjs','antigravity.mjs','live-progress.mjs'])
  for(const line of read(f).split('\n'))if(!/^\s*\/\/|log\(|const mark=|text:'\['/.test(line))for(const x of strings(line)){
   if(!han.test(x)||internal.test(x)||/用户本人经|手机上传的附件/.test(x)||/^[，。：]/.test(x))continue
   assert.ok(!han.test(T(x)),f+' 缺英文：'+x)
  }
 for(const x of ['会话正在 Mac 的 Codex 中打开，手机暂时不能更换模型，消息没有发送','未能更换模型，消息没有发送，请刷新后重试','未能启动，消息没有发送，请刷新后重试','会话已创建，但消息没有送到。Antigravity 未打开或扩展未启用，请在 Mac 上打开后刷新'])assert.ok(!han.test(T(x)),x)
})

test('页面放进文案后可运行，查看范围的替换位置只有一处',()=>{
 for(const f of ['local.html','devices.html']){
  const s=withText(read(f)),at=s.lastIndexOf('<script>')+8
  assert.ok(s.includes('const EN={'));assert.doesNotThrow(()=>new Function(s.slice(at,s.lastIndexOf('</script>'))))
 }
 assert.equal(read('local.html').split("SCOPE='local'").length,2)
})

test('The pairing page uses a generic Mac label',()=>{
 assert.ok(read('local.html').includes('<b>Mac</b>'))
 for(const f of ['local.html','serve.mjs'])assert.doesNotMatch(read(f),/ComputerName|__MAC_NAME__/)
})
