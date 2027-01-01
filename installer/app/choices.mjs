// Claude 桌面版在回答末尾给出的选项按钮，点选等同把按钮文字作为消息发出。
// 按钮对应的回复不再是会话最后一条时（已在 Mac 上答过或有新消息），不显示也不发送。
const uuid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i
export function readChoices(box){
 if(!uuid.test(box?.afterUuid)||!Array.isArray(box.actions))return null
 // 只认纯文字按钮。带其他字段的可能是桌面版自己的操作，发文字不等于执行它
 const list=box.actions.filter(a=>typeof a?.label==='string'&&Object.keys(a).length===1)
  .map(a=>a.label.trim()).filter(x=>x&&x.length<=200)
 return list.length?{after:box.afterUuid,list:[...new Set(list)].slice(0,6)}:null
}
export const openChoices=(t,last)=>t?.choices&&t.choices.after===last?t.choices:null
