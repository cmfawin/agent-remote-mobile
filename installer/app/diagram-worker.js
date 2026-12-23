// 让 ELK 使用内置同步布局，避免把外层 Worker 当作它自己的消息通道。
self.window=self
self.document=null
// 在独立线程排版，结果只作为图片展示。聊天正文不进入网络请求。
self.onmessage=({data})=>{
 try{
  const svg=mermaidRenderer.renderMermaidSVG(data,{
   font:'PingFang SC',bg:'#ffffff',fg:'#1c2034',line:'#8d89ba',accent:'#5845ce',
   surface:'#f3f1ff',border:'#aba2eb',muted:'#565c76',padding:16,layerSpacing:30
  })
  self.postMessage(svg.replace(/@import\s+url\([^)]+\);/g,''))
 }catch{self.postMessage('')}
}
