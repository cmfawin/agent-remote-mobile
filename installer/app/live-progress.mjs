// 只保留公开文字和工具类别。审批参数由原有审批通道单独处理。
const tools=new Map(Object.entries({
 commandExecution:'运行命令',fileChange:'修改文件',webSearch:'搜索网页',mcpToolCall:'调用外部工具',
 dynamicToolCall:'调用工具',collabAgentToolCall:'协作任务',imageGeneration:'生成图片',
 Bash:'运行命令',Read:'读取文件',Edit:'修改文件',Write:'写入文件',Glob:'查找文件',
 Grep:'搜索内容',WebFetch:'读取网页',WebSearch:'搜索网页',Agent:'协作任务'
}))
export function claudeBlock(feed,b){
 if(b.type==='tool_use'){
  feed.tools.push({name:tools.get(b.name)||'调用工具'})
  if(feed.tools.length>64)feed.tools.shift()
 }else if(b.type==='text'&&typeof b.text==='string'&&b.text.trim()){
  feed.steps.push(b.text.slice(0,2000))
  if(feed.steps.length>12)feed.steps.shift()
 }
}

function publicItem(i){
 if(i.type==='agentMessage'&&[null,undefined,'commentary','final_answer'].includes(i.phase))
  return {phase:i.phase,text:typeof i.text==='string'?i.text.slice(0,32000):''}
 if(tools.has(i.type))return {name:tools.get(i.type)}
}
// turn/start 返回前可能已有通知，等收到确切轮次 ID 再允许展示。
export function capture(job,{method,params:p,id}){
 if(id!=null||!job.id||p?.threadId!==job.id||!p.turnId||job.turnId&&p.turnId!==job.turnId)return
 const delta=method==='item/agentMessage/delta'
 if(!delta&&method!=='item/started'&&method!=='item/completed')return
 const key=delta?p.itemId:p.item?.id
 if(!key)return
 const item=delta?null:publicItem(p.item)
 if(!delta&&!item||delta&&typeof p.delta!=='string')return
 if(job.feed?.turn!==p.turnId)job.feed={turn:p.turnId,items:new Map()}
 const items=job.feed.items,old=items.get(key)
 if(delta){
  if(old?.closed||old?.name)return
  items.set(key,{...old,text:((old?.text||'')+p.delta).slice(0,32000)})
 }else if(method==='item/completed'||!old)items.set(key,{...item,closed:method==='item/completed'})
 if(items.size>80)items.delete(items.keys().next().value)
}
export function liveView(job,turn){
 const items=job.turnId&&job.feed?.turn===job.turnId?[...job.feed.items.values()]:
  (turn?.items||[]).map(publicItem).filter(Boolean)
 const steps=[],calls=[],draft=[]
 for(const item of items){
  if(item.name)calls.push({name:item.name})
  else if(item.text){
   if(item.phase==='commentary')steps.push(item.text.slice(0,2000))
   else draft.push(item.text)
  }
 }
 return {steps:steps.slice(-12),tools:calls.slice(-64),draft:draft.join('\n').slice(0,32000)}
}
