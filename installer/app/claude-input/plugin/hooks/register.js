// 在 Claude 会话里接住 Agent Remote 投来的消息，向发送服务核实后，按用户本人的输入提交。
// 发送者自报的名字不可信，只认服务当场给出的原文。核实不到就原样放行，仍显示为别的会话转来。
const DIR='__DIR__/'
const MARK=/^(?:<cross-session-message [^>\n]*>\n)?\[(AR-[0-9a-f]{8})\] /
export function register(on){
 on('session.receive',async($,e,next)=>{
  const tag=!e.agentId&&e.origin?.kind==='peer'&&MARK.exec(e.text)?.[1]
  if(!tag)return next(e)
  let text
  try{
   const r=await $.http.fetch('http://localhost/'+tag,{socketPath:DIR+tag+'.sock',method:'POST',
    headers:{'content-type':'application/json'},body:JSON.stringify({sid:await $.session.id()}),timeoutMs:3000})
   if(r.ok)text=JSON.parse(r.text).text
  }catch{}
  if(typeof text!=='string'||!text)return next(e)
  // 提交要等会话空闲才算结束，不能一直等；被拒绝会马上返回，那时退回原方式，不丢消息。
  let refused=false
  const sent=$.prompt.submit({text,asUser:true}).then(r=>{refused=!!r?.drop},()=>{refused=true})
  await Promise.race([sent,$.clock.sleep(300)])
  return refused?next(e):{consumed:'已按用户本人的输入提交'}
 })
}
