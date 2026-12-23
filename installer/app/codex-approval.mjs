// 每个手机直接发起的轮次独享。只在内存中保留当前请求，不修改 Codex 权限策略。
import {randomUUID,randomBytes} from 'node:crypto'

function describe(method,p,item){
 const reason=p.reason||''
 if(method==='item/commandExecution/requestApproval'){
  if(p.kind!=='command'||!p.command||!p.cwd||p.networkApprovalContext||p.additionalPermissions)return
  const choices=p.availableDecisions??['accept','decline']
  if(!choices.includes('accept')||(!choices.includes('decline')&&!choices.includes('cancel')))return
  return {kind:'command',cancelTurn:!choices.includes('decline'),reason,command:p.command,cwd:p.cwd}
 }
 if(method==='item/fileChange/requestApproval'){
  if(!item?.changes?.length||item.changes.some(c=>!c.path||!c.kind?.type||typeof c.diff!=='string'))return
  return {kind:'files',reason,changes:item.changes}
 }
 if(method==='item/tool/requestUserInput'){
  const qs=p.questions
  if(!qs?.length||qs.length>12||qs.some(q=>!q.id||q.isSecret||!q.options?.length||q.options.some(o=>!o.label))||
     new Set(qs.map(q=>q.id)).size!==qs.length)return
  return {kind:'choice',questions:qs}
 }
}

export function approvals(job){
 const queue=new Map(),files=new Map()
 let closed=false
 function remove(id){
  clearTimeout(queue.get(id)?.timer)
  queue.delete(id)
 }
 function respond(entry,result){
  remove(entry.id)
  entry.send({id:entry.id,result})
 }
 function reject(entry){
  respond(entry,entry.card.kind==='choice'?{answers:{}}:{decision:entry.card.cancelTurn?'cancel':'decline'})
 }
 function first(){
  const entry=queue.values().next().value
  return entry&&entry.turn===job.turnId&&entry.until>Date.now()?entry:null
 }
 return {
  close(){
   closed=true
   for(const id of queue.keys())remove(id)
   files.clear()
  },
  revoke(){
   closed=true
   for(const entry of queue.values())reject(entry)
   files.clear()
  },
  event({method,params:p,id},send){
   if(closed||!job.id||p?.threadId!==job.id)return false
   if(method==='serverRequest/resolved'){remove(p.requestId);return}
   if(!p.turnId||job.turnId&&p.turnId!==job.turnId)return false
   if(method==='item/started'&&p.item?.type==='fileChange')files.set(p.turnId+':'+p.item.id,p.item)
   if(method==='item/completed'){
    files.delete(p.turnId+':'+p.item?.id)
    for(const e of queue.values())if(e.turn===p.turnId&&e.item===p.item?.id)remove(e.id)
   }
   if(id==null||!p.itemId||queue.has(id))return false
   const card=describe(method,p,files.get(p.turnId+':'+p.itemId))
   const ttl=Math.min(5*60000,job.time+1200000-Date.now(),p.autoResolutionMs??Infinity)
   if(!card||JSON.stringify(card).length>64000||ttl<=0)return false
   const entry={id,send,turn:p.turnId,item:p.itemId,card:{...card,token:randomUUID()},until:Date.now()+ttl}
   entry.card.until=entry.until
   entry.timer=setTimeout(()=>reject(entry),ttl).unref()
   queue.set(id,entry)
   return true
  },
  status(){const e=first();return e&&(e.card.kind==='choice'?'ask':'auth')},
  view(auth){
   const e=first()
   if(!e||!auth?.id||auth.id!==job.deviceId)return
   if(e.card.kind==='choice')return e.card
   if(!auth.credential)return
   if(!e.challenge||Date.now()>=e.validUntil){
    e.challenge=randomBytes(32)
    e.validUntil=Date.now()+120000
   }
   return {...e.card,challenge:e.challenge.toString('base64'),credential:auth.credential,rpId:auth.rpId}
  },
  decide(q,auth){
   const e=first()
   if(!e||!auth?.id||auth.id!==job.deviceId||e.card.token!==q.token)return false
   if(q.action==='decline')reject(e)
   else if(q.action==='answer'&&e.card.kind==='choice'){
    const qs=e.card.questions
    if(!Array.isArray(q.picks)||q.picks.length!==qs.length||
       qs.some((x,i)=>!Number.isInteger(q.picks[i])||!x.options[q.picks[i]]))return false
    respond(e,{answers:Object.fromEntries(qs.map((x,i)=>[x.id,{answers:[x.options[q.picks[i]].label]}]))})
   }else if(q.action==='accept'&&e.card.kind!=='choice'&&e.challenge&&Date.now()<e.validUntil&&auth.verify(e.challenge,q.proof)){
    respond(e,{decision:'accept'})
   }else return false
   return true
  }
 }
}
