// 界面文案的中英文对照，手机页面和 Mac 管理页共用。键是中文原文，{0} 是代入的内容。
// 服务返回的提示也用中文原文查表，服务和旧任务记录不用改；查不到就照原样显示，不猜意思。
// 只翻译界面，不经手对话内容、项目名、文件名和命令。新增中文文案时在这里补英文，测试会检查遗漏。
const n1=(n,word)=>n+' '+word+(String(n)==='1'?'':'s')
const EN={
// 导航和列表
'主导航':'Main navigation','工作台':'Home','项目':'Projects','设备':'Device','筛选助手':'Filter by agent','全部':'All','返回':'Back','搜索':'Search',
'时间未知':'Unknown time','刚刚':'Just now','{0} 分钟前':'{0}m ago','{0} 小时前':'{0}h ago',
'新建会话':'New session','{0} 个会话':n=>n1(n,'session'),'{0} 个项目':n=>n1(n,'project'),
'等我处理':'Needs you','进行中':'In progress','需要关注':'Needs attention','最近完成':'Recently finished','最近项目':'Recent projects','全部项目':'All projects','暂无项目':'No projects yet',
'上次更新 {0} · 自动刷新':'Updated {0} · Refreshes automatically','匹配项目':'Matching projects','匹配会话':'Matching sessions','最近会话':'Recent sessions','全部会话':'All sessions','没有匹配结果':'No matches',
'搜索项目、会话或编号':'Search projects, sessions, or IDs','搜索项目或会话':'Search projects or sessions','按项目':'By project','项目已不可用':'This project is no longer available',
'还没有会话，点右上角 ＋ 新建会话。':'No sessions yet. Tap ＋ at the top right to start one.','收起':'Show less','查看更早的 {0} 个会话':n=>'Show '+n1(n,'older session'),
'最近 3 个会话之外，待处理和执行中的会话也会显示。':'You’ll also see any older sessions that are running or waiting for you.',
'本机只读':'Read-only','远程只读':'Read-only','配对只读':'Read-only','未命名会话':'Untitled session',
// 状态
'排队中':'Queued','待授权':'Review','待回复':'Question','等确认':'Waiting','空闲':'Idle','历史':'History','执行中':'Running','目录失效':'Folder missing','待核实':'Unconfirmed',
'已送达':'Sent','仍在排队':'Still queued','未找到回执':'No receipt','核对中':'Checking','已完成':'Done','执行失败':'Failed','已中断':'Stopped',
'从 Mac 收到任务开始计时':'Time since your Mac received the task','其他入口':'Another task',
// 设备页
'额度用量':'Usage','已用比例':'% used','正在读取额度…':'Loading usage…','当前设备':'Connected Mac','已连接':'Online','刷新状态':'Refresh','Mac 待取文件':'Files from Mac','正在读取…':'Loading…',
'语言':'Language','只改变这台设备的界面。对话内容、命令和文件名保持原文。':'Only changes the interface on this device. Conversations, commands, and file names stay as they are.',
'访问范围':'Access','仅本机查看':'View only, on this Mac','已配对的手机':'Paired phones','仅限 Mac 已授权项目':'Only projects approved on the Mac',
'不含无文件夹和已归档会话。只有点进会话才会读取该会话的文字记录。':'Archived sessions and sessions without a folder aren’t shown. A transcript is only read when you open that session.',
'Claude 可唤醒历史会话。Antigravity 须在 Mac 上保持打开，可回复空闲会话，授权和提问可在对话内处理。进入项目后点右上角 ＋ 新建 Codex 或 Antigravity 会话。Codex 会话没有在 Mac 上打开时，由手机直接发起，可在对话内审批命令和文件修改；正在 Mac 上打开时，请在 Mac 审批。':
 ' Past Claude sessions can be woken up. Keep Antigravity open on the Mac; you can reply when a session is idle, and handle approvals and questions in the chat. To start a Codex or Antigravity session, open a project and tap ＋. If a Codex session isn’t open on the Mac, your phone runs it directly and you can approve commands and file changes in the chat. If it is open on the Mac, approve there.',
'回复和审批请在 Claude Desktop 操作。':' Reply and approve in Claude Desktop.','关闭':'Close',
// 图片和图表
'图片':'Image','表格，可横向滑动':'Table, scroll sideways','流程图源码':'Diagram source','图表暂时无法绘制，查看源码':'Couldn’t draw this diagram. View source','正在绘制图表…':'Drawing diagram…',
'放大图表':'Enlarge diagram','回答中的图表':'Diagram in the reply','查看源码':'View source','放大图表 ↗':'Enlarge ↗','图片加载中…':'Loading image…','预览不可用，请在 Mac 查看':'No preview. View it on the Mac',
'加载失败，点这里重试':'Couldn’t load. Tap to retry','查看大图 ↗':'View full size ↗','放大':'Zoom in','还原':'Zoom out','图片预览':'Image preview',
// 会话
'重新检查':'Check again','暂时无法确认本次任务的结果':'Can’t confirm how this task ended','正在核对…':'Checking…','连接中断，未重新发送。请稍后再检查。':'Connection lost. Nothing was resent. Check again later.',
'未能核对原任务，请刷新会话':'Couldn’t check the original task. Refresh the session.','已核对，回答已在上方显示':'Checked. The reply is shown above.','已找回回答':'Reply recovered',
'暂时无法核对任务，请刷新会话':'Can’t check the task right now. Refresh the session.','会话有更新，查看最新消息':'New activity. View latest messages',
'Mac 已完成任务':'Finished on the Mac','Mac 上的任务未正常完成':'The task on the Mac didn’t finish normally','等待你在 Mac 上回复':'Waiting for your answer on the Mac','等待你在 Mac 上确认':'Waiting for you to confirm on the Mac',
'正在核对 Mac 上的任务状态':'Checking the task on the Mac','Mac 正在处理，完成后自动更新':'Running on the Mac. This page updates when it’s done.',
'请查看附件。':'Please take a look at the attachments.','[手机上传的附件，已保存在本机，请直接读取]':'[Attachments uploaded from the phone, saved on this Mac]',
'读取中断，正在重试…':'Interrupted. Trying again…','手机发送':'From phone','查看更早的消息':'Load earlier messages','已到可见记录开头':'Start of available history','未找到可显示的文字':'No text to show',
'会话不可用，请返回列表刷新':'Session unavailable. Go back and refresh the list','无法读取，点击重试':'Couldn’t load. Tap to retry',
'添加附件':'Add attachment','请先选择项目':'Choose a project first','每条消息最多 4 个附件':'Up to 4 attachments per message','超过 10 MB':'Over 10 MB','空文件':'Empty file','已锁定，请重新解锁':'Locked. Unlock to continue',
'服务器拒绝（{0}）':'Rejected by server ({0})','网络中断，请移除后重试':'Connection lost. Remove it and try again','压缩中':'Compressing','上传中 {0}%':'Uploading {0}%','移除附件':'Remove attachment','附件：{0}':'Attachments: {0}','、':', ',
'目标会话不可用':'This session isn’t available','会话信息':'Session info','正在核对待办…':'Checking for requests…','仅可查看，请检查 Mac 上的发送权限':'View only. Check the sending permission on your Mac','仅显示对话文字':'Text only','刷新':'Refresh',
'唤醒并继续对话':'Wake up and continue','将在 Mac 打开此会话，不会自动发送消息':'Opens this session on the Mac. Nothing is sent.','正在唤醒…':'Waking up…','连接中断，请刷新确认会话状态':'Connection lost. Refresh to check the session',
'已唤醒，正在刷新…':'Awake. Refreshing…','请刷新确认会话状态':'Refresh to check the session','刷新会话状态':'Refresh session','会话未运行，请在 Mac 侧栏打开后刷新':'Not running. Open it from the sidebar on the Mac, then refresh','仅可查看':'View only',
'部分操作会直接执行，不再询问':'Some actions run without asking','消息':'Message','回复当前会话…':'Reply…','发送':'Send','工具记录 · {0} 条':n=>n1(n,'tool call'),
'连接中断，消息可能已送达，请在 Mac 查看':'Connection lost. The message may have arrived. Check on the Mac','发送失败':'Couldn’t send',
'正在连接 Codex…':'Connecting to Codex…','已送达，等待处理…':'Sent. Waiting to start…','连接中断，正在重新核对原任务…':'Connection lost. Checking the original task…','连接中断，请稍后重新打开本会话':'Connection lost. Open this session again later',
'无法确认结果，请在 Mac 查看':'Can’t confirm the result. Check on the Mac','正在回答…':'Replying…','正在处理…':'Working…',
'连接中断，以下为上次状态':'Connection lost. Showing the last known status.','未取得运行状态':'Couldn’t get the running status','部分索引无法读取':'Some sessions couldn’t be read','重新连接':'Reconnect',
'Codex 暂不可用，请稍后刷新':'Codex isn’t available right now. Refresh later.','暂时无法加载项目，请刷新重试':'Couldn’t load projects. Refresh to try again.','未连接，请使用本机服务启动时提供的完整链接':'Not connected. Use the full link shown when the local service started.',
'连接失败':'Connection failed','松开刷新':'Release to refresh','下拉刷新':'Pull to refresh','正在刷新…':'Refreshing…','正在读取本机项目…':'Loading projects on this Mac…',
// Codex 队列
'这是同一会话里的另一轮任务。':'This is a different task in the same session.','查看最新消息':'View latest messages','在 Mac 打开原会话':'Open the session on the Mac','结束跟踪':'Stop tracking',
'打开原会话后，排队消息可能开始执行。若已从其他入口发过相同指令，可能重复执行。继续打开？':'Opening the session may start the queued message. If you’ve already sent the same request another way, it could run twice. Open it anyway?',
'仅停止 Agent Remote 对这条消息的跟踪，恢复输入。不会取消 Codex 任务或重新发送消息。确认结束跟踪？':'Agent Remote will stop tracking this message and unlock the input box. It won’t cancel the Codex task or resend anything. Stop tracking?',
'连接中断，请刷新会话核对。':'Connection lost. Refresh the session to check.','请刷新原会话核对':'Refresh the original session to check','已请求 Mac 打开原会话，仍在等待执行记录。':'Asked the Mac to open the session. Still waiting for it to run.',
// 模型
'正在读取模型…':'Loading models…','沿用当前模型':'Current model','默认模型':'Default model','模型与思考强度：{0}':'Model and effort: {0}','，暂不可更换':', can’t be changed right now','暂时不能更换模型':'Can’t change the model right now','完成':'Done',
'这个会话正在 Mac 的 Codex 中打开，由 Mac 控制模型。':'This session is open in Codex on the Mac, so the Mac controls the model.','现在仍可以发消息，会使用当前的 {0}。':'You can still send messages. They’ll use {0}.',
'现在仍可以发消息，会使用会话当前的模型。':'You can still send messages. They’ll use the session’s current model.','要更换模型，请在 Mac 上退出 Codex 后重新检查。':' To change it, quit Codex on the Mac and check again.',
'正在检查…':'Checking…','仍被占用，再次检查':'Still in use. Check again','没有读到，重试':'No answer. Try again','此强度会更快消耗额度。':'Uses up your limits faster. ','中途更换模型，可能增加本次用量。':'Switching mid-session may use more. ',
'从下一条消息起，在这个会话中生效。':'Applies to this session from the next message. ','仅用于这个新会话。':'Only for this new session. ','恢复原设置':'Restore','恢复默认':'Use default','思考强度':'Effort','模型':'Model','持续执行':'Persistent','适合需要长时间处理的任务':'For tasks that take a long time',
'低':'Low','中':'Medium','高':'High','超高':'X-high','最高':'Max',
// 新建会话
'此项目暂不可新建，请刷新或检查发送权限':'Can’t start a session in this project. Refresh, or check the sending permission.','选择项目':'Choose a project','请选择 {0} 项目':'Choose a {0} project','选择助手':'Choose an agent',
'发送第一条消息后创建独立会话。':'Send a message to start a new session.','不会带入其他会话的聊天记录。':'Other chats stay separate.','第一条消息':'First message','想让 {0} 做什么？':'What should {0} do?','发送并创建':'Send and create',
'需要审批时，可在此查看并确认':'Approval requests will appear here','已切换项目，请重新添加附件':'Project changed. Add the attachments again','正在创建会话…':'Creating session…','连接中断，请先返回项目检查是否已创建。':'Connection lost. Go back to the project and check whether it was created.','请返回项目刷新后再试':'Go back to the project, refresh, and try again',
// 解锁、配对和接续
'正在连接':'Connecting','请稍候…':'One moment…','正在核对访问权限…':'Checking access…','正在打开':'Opening','正在读取 Mac 上的项目…':'Loading projects from your Mac…',
'恢复手机访问':'Restore access','在 Mac 管理页找到这台手机，点「生成接续码」，输入显示的 12 位数字。':'On the Mac, find this phone in device management and click “Generate a handoff code”. Enter the 12 digits here.','继续':'Continue',
'也可粘贴 Safari「设备」页的接续码。首次使用请在 Mac 添加手机。':'You can also paste the handoff code from the Device tab in Safari. New here? Add this phone on the Mac first.','首次使用请在 Mac 管理页点「添加手机」，用相机扫码。':'New here? Click “Add phone” in device management on the Mac and scan the QR code.',
'接续码':'Handoff code','输入或粘贴接续码':'Enter or paste the code','主屏幕':'Home Screen','现在可通过 Safari 分享菜单添加到主屏幕。已有图标可复制接续码后在图标里粘贴。':'You can now add this page to your Home Screen from Safari’s Share menu. Already have the icon? Copy the handoff code and paste it there.',
'复制接续码':'Copy handoff code','10 分钟内有效，仅限本人使用。过期后刷新 Safari 并解锁。':'Valid for 10 minutes. Don’t share it. If it expires, refresh Safari and unlock again.','已过期，请刷新 Safari 并解锁':'Expired. Refresh Safari and unlock','已复制，请从主屏幕打开':'Copied. Open the Home Screen icon','请复制接续码':'Copy this handoff code',
'请输入 Mac 上的 12 位数字，或粘贴完整接续码。':'Enter the 12 digits shown on the Mac, or paste the full handoff code.','正在接续':'Restoring access','正在连接 Mac…':'Connecting to your Mac…','接续码有误、已使用或已过期，请在 Mac 管理页重新生成。':'That code is wrong, used, or expired. Generate a new one in device management on the Mac.',
'接续码已失效，请在 Mac 管理页重新生成。':'That code has expired. Generate a new one in device management on the Mac.','连接中断':'Connection lost','未能连接 Mac，请重试。':'Couldn’t reach your Mac. Try again.','重试':'Try again',
'可查看 Claude、Codex 和 Antigravity 的本地项目，发送权限由 Mac 管理':'See your Claude, Codex, and Antigravity projects. Sending is controlled on the Mac.','启用 Face ID':'Turn on Face ID','以后每次打开都用 Face ID 验证，手机被别人拿到也打不开。':'You’ll use Face ID each time you open Agent Remote, so no one else can get in with your phone.',
'用 Face ID 验证后查看 Mac 上的项目。':'Use Face ID to see the projects on your Mac.','用 Face ID 解锁':'Unlock with Face ID','Agent Remote 手机':'Agent Remote phone','此设备不支持':'Not supported on this device','未完成验证':'Not verified','Face ID 已取消、不可用或验证未通过。':'Face ID was canceled, unavailable, or didn’t match.',
'请求被拒绝':'Request rejected','请检查手机时间和网络，再重试。配对记录已保留。':'Check your phone’s clock and connection, then try again. Your pairing is safe.','请检查手机时间和网络。配对记录已保留。':'Check your phone’s clock and connection. Your pairing is safe.','没有收到 Mac 的确认，请检查网络后重试。':'No answer from your Mac. Check your connection and try again.',
'手机':'Phone','核对配对码':'Check the pairing code','与 Mac 管理页显示的数字一致后，在 Mac 上点“批准”。':'If it matches the number on your Mac, approve it there.','设备暂不可用':'This phone can’t connect','请检查 Mac 管理页的设备授权。如已撤销，请重新扫码。':'Check this phone in device management on the Mac. If access was revoked, scan a new QR code.',
'使用接续码恢复':'Use a handoff code','连不上 Mac':'Can’t reach your Mac','请确认 Mac 开着、没有睡眠并已联网。本页会继续尝试。':'Make sure the Mac is on, awake, and online. This page will keep trying.',
// 审批
'{0} 前处理，逾期跳过':'Auto-skips at {0}','{0} 前处理，逾期取消整轮':'Cancels the task at {0}','{0} 前处理，逾期拒绝':'Auto-denies at {0}','需要你选择':'Your choice','允许修改文件？':'Change these files?','允许执行命令？':'Run this command?','允许读取文件？':'Read this file?','允许写入文件？':'Write this file?','允许这项操作？':'Allow this action?',
'（可多选）':' (choose any)','执行目录 · {0}':'Folder · {0}','写入内容':'New content','命令':'Command','路径':'Path','不经沙盒运行':'Runs outside the sandbox','覆盖原文件':'Replaces the existing file','操作类型 · {0}':'Action · {0}','未注明':'not specified','新增':'Add','删除':'Delete','修改':'Edit','变更':'Change','（无文本差异）':'(no text changes)',
'跳过':'Skip','取消整轮':'Cancel task','拒绝':'Deny','提交选择':'Submit','仅允许这次':'Allow once','允许前将用通行密钥验证身份':'Verify with your passkey to approve.','请验证身份…':'Verify it’s you…','正在提交…':'Submitting…','已提交，正在同步…':'Submitted. Syncing…','请刷新后核对状态':'Refresh to check the status','未确认提交结果，请核对最新状态':'Couldn’t confirm it went through. Check the latest status','未完成验证，本次未授权':'Not verified. Nothing was approved',
// 额度和流量
'{0}已用':'{0} used','{0} 重置':'Resets {0}','暂无有效数据':'No recent data','上次记录 {0}':'Last seen {0}','查询于 {0}':'Checked {0}','暂时无法读取':'Unavailable right now','暂不可用':'Unavailable','5 小时':'5 hours','每周':'Weekly','Gemini 模型每周':'Gemini weekly',
'来自 Claude 桌面版的历史记录，非实时用量。':'From Claude Desktop history. May be out of date.','需要 Mac 上的 Antigravity 保持打开才能读取。':'Keep Antigravity open on the Mac to see this.','读取额度失败，请刷新重试':'Couldn’t load usage. Refresh to try again.','ngrok 用量暂不可用':'ngrok usage is unavailable',
'部分统计缺失，请重新校准':'Some counts are missing. Calibrate again','仅统计 {0} 起的用量，校准后显示余额':'Counting since {0}. Calibrate to see what’s left','约剩 {0} 次 · {1}':'About {0} requests · {1} left','按近期速度可用至重置':'At this rate it lasts until the reset','按近期速度预计不足 1 天':'At this rate, less than a day left','按近期速度预计还可用 {0} 天':n=>'At this rate, about '+n1(n,'day')+' left',
'已达参考额度':'Limit reached','额度即将用尽':'Almost used up','用量已达 70%':'Over 70% used','● 在线':'● Online','本地估算 · {0}':'Local estimate · {0}','月请求':'Requests','{0} / {1} 次':'{0} / {1}','出站流量':'Data out','{0} 重置（UTC）':'Resets {0} (UTC)','已校准':'Calibrated','校准用量':'Calibrate',
'请求上限为免费版参考值，以账户后台为准。':'Limits are for the free plan. Your ngrok dashboard has the actual figures.','校准 ngrok 用量':'Calibrate ngrok usage','从 {0} 填入本月累计已用量。保存后，所有配对设备从此数值继续累计。':'Enter this month’s totals from {0}. All paired devices count up from there.','ngrok 用量后台 ↗':'your ngrok usage page ↗','上次校准 {0}':'Last calibrated {0}',
'请求次数（Reqs）':'Requests (Reqs)','填入本月请求总数':'Total requests this month','出站流量（Transfer out，MB）':'Transfer out (MB)','填入已用 MB，支持小数':'MB used, decimals are fine','取消':'Cancel','保存校准':'Save','请求次数请填整数，流量请填非负数字（MB）':'Use a whole number for requests and a positive number for MB','未确认是否保存，请刷新后核对':'Couldn’t confirm it was saved. Refresh to check',
// 选项按钮
'快捷回复':'Quick replies','这个问题已有新进展，消息没有发送，请刷新查看':'This question has moved on. Nothing was sent. Refresh to check',
// 文件传输
'上传失败':'Upload failed','上传未完成':'Upload didn’t finish','下载失败':'Download failed','读取失败，请刷新重试':'Couldn’t load. Refresh to try again','暂无待取文件':'No files waiting','已下载':'Downloaded','保存到手机（{0} 个）':n=>'Save to phone ('+n1(n,'file')+')','正在下载…':'Downloading…','全部下载（{0} 个，{1}）':(n,size)=>'Download all ('+n1(n,'file')+', '+size+')',
'产出文件':'Artifacts','产出 {0}':'Files {0}','暂无产出文件':'No artifacts yet','查看':'View','下载':'Download','保存':'Save','返回列表':'Back to list','保存到手机':'Save to phone','无法预览此文件，请下载查看':'Preview unavailable. Download to view',
'已锁定，请重新解锁后继续':'Locked. Unlock to continue','服务器拒绝（{0}），请刷新':'Rejected by server ({0}). Refresh','网络中断，点“全部下载”继续，已下完的文件不会重下':'Connection lost. Tap “Download all” to continue. Finished files are kept','系统分享失败，请重试':'Couldn’t open the share sheet. Try again',
// Mac 管理页
'设备管理':'Device management','设备管理 · 仅限本机':'Device management · This Mac only','手机访问':'Phone access','手机入口：':'Phone address: ','。已添加的手机打开即可查看 Mac 上 Claude、Codex 和 Antigravity 的本地项目（不含 No folder），每次打开需 Face ID。Mac 须开机、不睡眠并联网。':'. Phones you’ve added can open it to see your Claude, Codex, and Antigravity projects. Sessions without a folder aren’t included. Face ID is required each time. Keep the Mac on, awake, and online.',
'当前使用 localhost.run 临时通道：网址可能变化，变化后已添加的手机会失效，需要在这里重新添加。':'You’re using a temporary localhost.run address. If it changes, phones you’ve added stop working and need to be added again here.','已添加的手机':'Your phones','添加手机':'Add phone',
'开启「允许发送」后，手机可回复 Claude 空闲会话、唤醒 Claude 历史会话，也可在本机 Codex 和 Antigravity 项目中新建会话、回复会话。工具沿用各会话的权限设置，已获准的操作可直接执行。Codex 和 Antigravity 需要确认时，支持的请求可在手机上处理，其余请在 Mac 处理。':
 'With “Allow sending” on, a phone can reply to idle Claude sessions and wake past ones, and start or reply to sessions in your Codex and Antigravity projects. Each session keeps its own permissions, so anything already allowed may run without asking. Supported Codex and Antigravity requests can be approved on the phone. Handle the rest on the Mac.',
'在 iPhone 主屏幕打开 Agent Remote，输入数字后用 Face ID 解锁。5 分钟内有效，只能用一次。':'Open Agent Remote from the iPhone’s Home Screen, enter the digits, and unlock with Face ID. Valid for 5 minutes, one use only.','用手机相机扫码':'Scan with your phone',
'用 iPhone 相机扫码，在 Safari 打开。如果先看到 ngrok 的提醒页，点 Visit Site。批准后先启用 Face ID 并解锁，再在 10 分钟内用“分享 → 添加到主屏幕”。二维码 10 分钟内有效，只能配对一台。':'Scan with the iPhone camera and open the link in Safari. If ngrok shows a warning page first, tap Visit Site. Once approved, turn on Face ID and unlock, then use “Share → Add to Home Screen” within 10 minutes. The QR code lasts 10 minutes and works for one phone.',
'确认手机上显示的数字与这里完全相同。不是你的手机就点取消。':'Make sure the number on the phone is exactly the same. If it isn’t your phone, click Cancel.','允许这台手机向所有可用的项目会话发送消息':'Let this phone send messages to every available project session','核对无误，批准':'It matches. Approve',
'正在生成二维码':'Creating QR code','从未':'never','正在建立通道…':'Connecting…','添加于 {0}':'Added {0}','最近使用 {0}':'Last used {0}','已启用 Face ID':'Face ID on','未启用 Face ID':'Face ID off','网址已变，已失效':'Address changed, no longer works','允许发送':'Allow sending','生成接续码':'Generate a handoff code','撤销':'Revoke','还没有添加手机。':'No phones added yet.','{0} 的接续码':'Handoff code for {0}',
'无法生成接续码，请检查设备授权后重试。':'Couldn’t generate a code. Check that this phone still has access and try again.','未能保存，请重试':'Couldn’t save. Try again','撤销后这台手机立即无法访问，需要重新扫码添加。确定撤销？':'This phone loses access right away and has to be added again with a QR code. Revoke it?','未连接到常驻服务':'Not connected to the Agent Remote service','已添加。回到手机按提示启用 Face ID。':'Added. Go back to the phone and turn on Face ID.','批准失败，请重新添加':'Couldn’t approve. Add the phone again',
// 服务返回：通用
'等待核对原会话':'Waiting to check the original session','会话已不可用':'This session is no longer available','验证未通过，请重试':'Not verified. Try again','设备无发送权限':'This phone isn’t allowed to send','尚未确认提交，请刷新原会话，勿重复发送':'Not confirmed yet. Refresh the original session and don’t send it again','任务不存在或已失效':'This task doesn’t exist or has expired','这条任务已失效，请刷新原会话':'This task has expired. Refresh the original session','暂未找到能确认归属的完整回答，未重新发送':'No complete reply that clearly belongs to this task yet. Nothing was resent',
'此设备未开放下载':'Downloads are off for this phone','文件已变化或不存在，请刷新':'The file changed or is gone. Refresh','此会话不允许从手机上传':'This session doesn’t accept uploads from a phone','当前设备无法校准用量':'This phone can’t calibrate usage','数据已变化或数值无效，请刷新后核对':'The data changed or the numbers aren’t valid. Refresh and check','另一台设备的任务正在处理':'A task from another device is running','此会话未开放唤醒':'This session can’t be woken from a phone',
'正在处理，请稍后刷新':'Still working. Refresh in a moment','无法确认唤醒结果，请刷新或在 Mac 查看':'Can’t confirm it woke up. Refresh, or check on the Mac','此会话不允许从手机发送':'This session doesn’t accept messages from a phone','上一条消息还在处理':'The previous message is still being handled','Mac 上的任务已中断':'The task on the Mac was stopped','Mac 上的任务执行失败':'The task on the Mac failed',
'{0}。消息可能未送达，请在 Mac 查看':'{0}. The message may not have arrived. Check on the Mac','未能确认投递结果，请刷新原会话核对，勿重复发送':'Couldn’t confirm delivery. Refresh the original session and don’t send it again','正在确认发送结果，请稍候':'Confirming that it was sent…','请重新打开网页后发送':'Reopen this page, then send','请求编号已用于不同内容，请核对原会话':'That request was already used for a different message. Check the original session',
'运行命令':'Run command','修改文件':'Edit file','搜索网页':'Search the web','调用外部工具':'Use external tool','调用工具':'Use tool','协作任务':'Subagent','生成图片':'Generate image','读取文件':'Read file','写入文件':'Write file','查找文件':'Find files','搜索内容':'Search text','读取网页':'Read web page','查看目录':'List folder','使用浏览器':'Use browser',
// 服务返回：附件
'上传目录异常':'There’s a problem with the upload folder','上传请求无效':'Invalid upload','单个文件需小于 10 MB':'Each file must be under 10 MB','同时上传的文件过多':'Too many uploads at once','上传已失效，请重新选择文件':'The upload expired. Choose the file again','上传顺序错误，请重新选择文件':'The upload got out of order. Choose the file again','文件内容与大小不符':'The file doesn’t match its size','附件无效':'Invalid attachment','附件已失效或不属于此项目，请重新上传':'The attachment expired or belongs to another project. Upload it again','附件不属于此项目':'The attachment belongs to another project','附件不属于此项目，请重新上传':'The attachment belongs to another project. Upload it again',
// 服务返回：Claude
'无法读取运行状态':'Can’t read the running status','会话未运行，需在 Mac 打开':'Not running. Open it on the Mac','运行记录不唯一或目录不符':'The running session doesn’t match this one','进程信息不可读':'Can’t read the process','进程与会话不符':'The process doesn’t match this session','等待你在 Mac 上授权':'Waiting for your approval on the Mac','等待你在 Mac 上回答':'Waiting for your answer on the Mac','正在执行':'Running',
'权限或目标会话已变化，请刷新':'Permissions or the session changed. Refresh','请先在 Mac 打开 Claude Desktop':'Open Claude Desktop on the Mac first','尚未确认会话空闲，请刷新查看':'Can’t confirm the session is idle yet. Refresh to check','未投递成功':'Not delivered','记录异常':'There’s a problem with the record','出现其他消息或归属不明':'Other messages came in, or it’s unclear which task this belongs to','回答完成前出现其他消息，无法确认归属，请在 Mac 查看':'Other messages came in before the reply finished, so it can’t be matched. Check on the Mac','回答链不匹配':'The reply doesn’t match this task',
'消息为空或过长':'The message is empty or too long','上一条还在处理':'The previous message is still being handled','设备授权或会话已变化，请刷新后重试':'Access or the session changed. Refresh and try again','暂时无法读取原记录，正在重新核对':'Can’t read the original record. Checking again','Claude 报告本轮执行失败，请查看原会话':'Claude reported that this task failed. Check the original session','Claude 已停止本轮任务':'Claude stopped this task','正在核对任务结果':'Checking the result','正在整理回答':'Getting the reply ready','等待超时，请在 Mac 查看':'Timed out. Check on the Mac','等待 Claude 恢复连接，仍在核对本次记录':'Waiting for Claude to reconnect. Still checking this task','会话进程已变化，请在 Mac 查看':'The session restarted. Check on the Mac','会话已不可用，请在 Mac 查看':'This session is no longer available. Check on the Mac','消息已送到但没有开始处理，请刷新原会话核对，未重新发送':'The message arrived but didn’t start. Refresh the original session. Nothing was resent','已送达，等待会话开始处理':'Sent. Waiting for the session to start',
// 服务返回：Codex
'Codex 执行失败，请在 Mac 查看':'Codex failed. Check on the Mac','本轮已停止，未继续执行':'This task was stopped','跟踪已超时，请查看原会话':'Tracking timed out. Check the original session','会话正在 Mac 的 Codex 中打开，手机暂时不能更换模型':'This session is open in Codex on the Mac, so the model can’t be changed from a phone','会话正在 Mac 的 Codex 中打开，手机暂时不能更换模型，消息没有发送':'This session is open in Codex on the Mac, so the model can’t be changed from a phone. The message wasn’t sent','服务中断时没有收到轮次编号，请在原会话核对，未重新投递':'The service was interrupted before Codex confirmed. Check the original session. Nothing was resent',
'这条消息还在 Mac 的 Codex 队列中，尚未开始。打开原会话可能触发执行，请勿重发。':'This message is still in the Codex queue on the Mac and hasn’t started. Opening the session may start it. Don’t send it again.','消息还在桌面队列中，等待 Codex 接收。':'Still in the desktop queue, waiting for Codex.','队列中已找不到这条消息，也没有对应的执行记录。请核对原会话，避免重复发送。':'This message is no longer in the queue and there’s no matching run. Check the original session before sending it again.','正在核对队列和原会话，暂时无法确认执行，请勿重发。':'Checking the queue and the session. Can’t confirm it ran yet. Don’t send it again.',
'会话项目已变化，停止跟踪':'The session moved to another project. Tracking stopped','Codex 申请了额外权限，可能在等你批准。请到 Mac 的原会话查看。':'Codex asked for extra permission and may be waiting for you. Check the original session on your Mac.','等待你的确认':'Waiting for your approval','请用发起任务的设备查看，或核对项目和设备权限':'Open this on the device that started the task, or check the project and device permissions','Codex 已停止本轮任务':'Codex stopped this task','Codex 报告本轮执行失败，请查看原会话':'Codex reported that this task failed. Check the original session','无法唯一确认回复，请查看原会话':'Can’t tell which reply belongs to this message. Check the original session','请在 Mac 的原会话回复，手机无法代答':'Answer in the original session on the Mac. It can’t be done from a phone','本轮由桌面版接管，请在 Mac 原会话批准或拒绝':'The desktop app has this task. Approve or deny it on the Mac',
'尚未确认执行，仍在跟踪原会话。可在 Mac 打开原会话，请勿重发。':'Can’t confirm it ran yet. Still tracking. You can open the session on the Mac. Don’t send it again.','已进入桌面队列，等待接收…':'In the desktop queue…','正在同步 Codex 任务…':'Syncing with Codex…','本轮有多条消息，请查看原会话':'This task has more than one message. Check the original session','此请求暂不支持手机确认，未授权':'This request can’t be approved from a phone. Nothing was approved','本轮没有最终文字，请在 Mac 查看':'This task ended without a text reply. Check on the Mac','本轮由 Mac 桌面版处理':'Running in the desktop app','Codex 正在处理，支持的审批会在此显示':'Codex is working. Supported approvals will appear here','正在核对原任务，重启前的审批无法恢复':'Checking the original task. Approvals from before the restart can’t be restored',
'正在同步新会话…':'Syncing the new session…','会话项目已变化，已停止发送':'The session moved to another project. Not sent','正在提交，请稍后刷新':'Submitting. Refresh in a moment','任务状态已变化，请刷新原会话':'The task changed. Refresh the original session','已请求打开，请稍后再试':'Already asked the Mac to open it. Try again in a moment','无法打开，请在 Mac 上查看原会话':'Couldn’t open it. Check the session on the Mac','已停止跟踪。未取消或重发消息，仍可重新检查原会话。':'Tracking stopped. Nothing was canceled or resent. You can still check the session again.','请重新打开会话':'Open the session again','请刷新原会话确认结果':'Refresh the original session to see the result',
'验证失败或请求已失效，请核对最新状态':'Not verified, or the request expired. Check the latest status','无法发送这条消息':'This message can’t be sent','上一条消息仍在处理，请刷新会话':'The previous message is still being handled. Refresh the session','所选模型暂不可用，消息没有发送，请重新选择':'That model isn’t available. The message wasn’t sent. Choose another','无法确认此会话原来的权限，不能更换模型，消息没有发送':'Couldn’t confirm this session’s original permissions, so the model can’t be changed. The message wasn’t sent','未能更换模型，消息没有发送，请刷新后重试':'Couldn’t change the model. The message wasn’t sent. Refresh and try again','未能启动，消息没有发送，请刷新后重试':'Couldn’t start. The message wasn’t sent. Refresh and try again','未确认是否排队，请在 Mac 查看后再试':'Couldn’t confirm it was queued. Check on the Mac before trying again',
'尚未确认启动，请刷新原会话核对，未重新投递':'Can’t confirm it started. Refresh the original session. Nothing was resent','请先在 Mac 开启允许发送':'Turn on “Allow sending” on the Mac first','请输入 1 至 1000 字':'Enter 1 to 1,000 characters','请求内容已改变，请刷新核对':'The request changed. Refresh and check','项目或设备权限已变化，请返回项目刷新':'The project or permissions changed. Go back and refresh','所选模型暂不可用，会话没有创建，请返回项目重新新建':'That model isn’t available, so no session was created. Go back and start again','暂时无法确认创建结果。请先刷新项目查看，避免重复创建。':'Can’t confirm it was created. Refresh the project before trying again.',
// 服务返回：Antigravity
'Antigravity 未打开或扩展未启用，请在 Mac 上打开后刷新':'Antigravity is closed or its extension is off. Open it on the Mac, then refresh','有一项操作等待你授权':'An action needs your approval','有问题等待你回答':'There’s a question for you','等待你在 Mac 上授权：{0}':'Waiting for your approval on the Mac: {0}','暂时无法读取会话记录，正在重新核对':'Can’t read the session. Checking again','会话已创建，等待开始处理':'Session created. Waiting to start','Antigravity 未打开或连接中断，恢复后会继续核对，请勿重发':'Antigravity is closed or disconnected. Checking resumes when it’s back. Don’t send it again',
'没有找到这条消息的执行记录，请在 Mac 核对，勿重复发送':'No record that this message ran. Check on the Mac and don’t send it again','Antigravity 报告本轮执行失败，请查看原会话':'Antigravity reported that this task failed. Check the original session','本轮已在 Mac 上停止':'This task was stopped on the Mac','会话状态或设备权限已变化，请刷新后重试':'The session or permissions changed. Refresh and try again','未能确认投递结果，请在 Mac 查看后再试':'Couldn’t confirm delivery. Check on the Mac before trying again','项目已变化，请返回项目刷新':'The project changed. Go back and refresh','Antigravity 没有在这个项目里建好会话，消息没有发送':'Antigravity didn’t create a session in this project. The message wasn’t sent','设备权限已变化，消息没有发送':'Permissions changed. The message wasn’t sent',
'会话已创建，但消息没有送到。{0}':'The session was created, but the message didn’t arrive. {0}','这台设备没有启用通行密钥，请在 Mac 上授权':'This phone has no passkey. Approve on the Mac','这一步已处理或内容已变化，请核对最新状态':'This was already handled, or it changed. Check the latest status','这项任务由另一台设备发起，请在那台设备上处理':'Another device started this task. Handle it there','身份验证没有通过，本次未授权':'Not verified. Nothing was approved','选择无效，请重新选择':'That choice isn’t valid. Choose again','设备权限已变化，请刷新后重试':'Permissions changed. Refresh and try again','没有确认提交结果，请核对最新状态':'Couldn’t confirm it went through. Check the latest status','Antigravity 会话暂不支持此操作':'Antigravity sessions don’t support this yet'
}
// 服务返回的提示里带有可变内容的几种，按整句匹配
const LOOSE=['{0}。消息可能未送达，请在 Mac 查看','等待你在 Mac 上授权：{0}','会话已创建，但消息没有送到。{0}']
let lang=(()=>{
 try{const s=localStorage.getItem('ar-lang');if(s==='zh'||s==='en')return s}catch{}
 return typeof navigator!=='undefined'&&/^zh/i.test(navigator.language||'')?'zh':'en'
})()
const locale=()=>lang==='zh'?'zh-CN':/^en/i.test(navigator.language)?navigator.language:'en-US'
function setLang(k){
 lang=k==='zh'?'zh':'en'
 document.documentElement.lang=lang==='zh'?'zh-CN':'en'
 try{localStorage.setItem('ar-lang',lang)}catch{}
}
// 用法：T('中文') 或 T`共 ${n} 个`。空值原样返回，方便写 T(note)||'默认'。
function T(s,...v){
 if(!s)return s
 const key=typeof s==='string'?s:s.map((x,i)=>i?'{'+(i-1)+'}'+x:x).join('')
 const put=(t,v)=>typeof t==='function'?t(...v):v.length?t.replace(/\{(\d)\}/g,(m,i)=>v[i]??m):t
 if(lang==='zh')return put(key,v)
 if(Object.hasOwn(EN,key))return put(EN[key],v)
 if(typeof s==='string')for(const k of LOOSE){
  const [a,b]=k.split('{0}')
  if(s.length>a.length+b.length&&s.startsWith(a)&&s.endsWith(b))return put(EN[k],[T(s.slice(a.length,s.length-b.length))])
 }
 return put(key,v)
}
if(typeof document!=='undefined')document.documentElement.lang=lang==='zh'?'zh-CN':'en'
