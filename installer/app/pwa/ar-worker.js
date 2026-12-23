// 仅在无法连接时显示提示。页面和 API 都不写入离线缓存。
self.addEventListener('fetch',event=>{
 const request=event.request
 if(request.mode!=='navigate'||request.method!=='GET'||new URL(request.url).pathname!=='/')return
 event.respondWith(fetch(request).catch(()=>new Response(`<!doctype html><html lang="zh-CN">
 <meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
 <title>Agent Remote</title>
 <body style="background:#f5f6fa;color:#121315;font:16px system-ui;text-align:center;padding:30vh 18px 0">
 <img alt="" width="60" height="60" style="border-radius:15px" src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 180 180'%3E%3Crect width='180' height='180' fill='%23121315'/%3E%3Cpath fill='white' d='M80 41H100L144 139H121L90 69 59 139H36ZM76 125h28v14H76Z'/%3E%3C/svg%3E">
 <h3>暂时连不上 Mac</h3><p>请检查网络和 Mac 的连接状态。</p>
 <button style="font:inherit;color:white;background:#121315;padding:12px 32px;border:none;border-radius:24px" onclick="location.reload()">重新连接</button>
 <script>
  let lang;try{lang=localStorage.getItem('ar-lang')}catch{}
  if(lang!=='zh'&&(lang==='en'||!/^zh/i.test(navigator.language))){
   document.documentElement.lang='en'
   document.querySelector('h3').textContent='Can’t reach your Mac'
   document.querySelector('p').textContent='Check your connection and make sure the Mac is awake and online.'
   document.querySelector('button').textContent='Try again'
  }
 </script></body></html>`,
 {headers:{'Content-Type':'text/html;charset=utf-8','Cache-Control':'no-store'}})))
})
