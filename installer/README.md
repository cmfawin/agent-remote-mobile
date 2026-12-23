# Agent Remote 安装说明

[English](README.en.md)

在 iPhone 上查看、接着聊你自己 Mac 上的 Claude、Codex 和 Antigravity 会话。

程序装在你自己的 Mac 上，用你自己的账号。会话留在 Mac，手机打开时才读取。手机不用装 App，扫码后添加到主屏幕即可。

## 先准备好

- 一台平时开着的 Mac。Windows 用不了，Mac 睡眠时手机连不上。
- Claude 桌面版、ChatGPT 桌面版（含 Codex）、Antigravity，至少装了其中一个。
- 一部能用 Face ID 的 iPhone。
- 一个自己的 ngrok 账号。ngrok 是把 Mac 安全连到外网的中转服务，免费版可用，有每月用量上限。
- 公司电脑请先问 IT 是否允许。这会给电脑开一个外网入口，手机能看会话，还能让助手执行任务。

## 安装

**1. 注册 ngrok（本人做）**

在 dashboard.ngrok.com 注册（首次引导页选 **Share Localhost**），记下两样东西：
- 密钥，打开 https://dashboard.ngrok.com/get-started/your-authtoken 点 Copy 复制真密钥（注意别复制引导页里的 `$YOUR_AUTHTOKEN` 占位符）。它等同密码，只填进自己的终端，不要发给任何人，也不要贴给 agent。
- 固定域名，在左侧 Network → Domains 页面，形如 `xxxx.ngrok-free.dev`。这个可以告诉 agent。

**2. 把这个文件夹交给你的 agent**

解压后，在 Claude、Codex 或 Antigravity 里打开这个文件夹，发这句话（换成你的域名）：

> 按 AGENTS.md 帮我安装 Agent Remote，我的 ngrok 域名是 xxxx.ngrok-free.dev

中途它会请你自己在终端运行一次 `ngrok config add-authtoken <密钥>`。

不用 agent 也可以，在终端进入这个文件夹，依次运行：

```bash
bash install.sh check
```

```bash
bash install.sh install --domain=xxxx.ngrok-free.dev
```

**3. 配对手机（本人做）**

1. 在 Mac 浏览器打开 http://127.0.0.1:8766 ，点「添加手机」。
2. 用 iPhone 相机扫码，在 Safari 打开。第一次打开会先看到 ngrok 的英文提醒页，确认网址是你自己的域名后点 **Visit Site**。核对两边数字一致后在 Mac 上批准。想从手机发消息，就勾选「允许发送」。
3. 按手机提示启用 Face ID 并解锁。
4. 10 分钟内，用 Safari 的「分享 → 添加到主屏幕」。

**4. 打开 Antigravity 扩展（用 Antigravity 的人才需要）**

打开 Antigravity 左侧的 Scheduled Tasks（时钟图标，旧版叫 Automations），打开 Agent Remote 的开关。没看到就切到别的页面再切回来。

## 能做什么

| | 看历史和进度 | 回复已有会话 | 新建会话 | 手机上批准操作 |
|---|---|---|---|---|
| Claude | 可以 | 可以 | 不支持 | 不支持，回 Mac 处理 |
| Codex | 可以 | 可以 | 可以 | 会话没在 Mac 上打开时可以 |
| Antigravity | 可以 | 可以，会话空闲时 | 可以 | 可以 |

- 只显示有项目文件夹的会话。
- 界面有中文和英文，默认跟随手机系统语言，可在手机「设备」页切换。Mac 管理页在右上角切换。
- 回复 Claude 会话还需要 Mac 上有 `claude` 命令，安装方法见 https://code.claude.com/docs 。
- 安装时会给 Claude 装一个小插件 `ar-input`，让手机发的话按你本人的输入处理，你说“批准”就算批准。已经打开的 Claude 会话要重开后才生效；以“/”开头的消息除外，仍显示为别的会话转来。
- 手机可以上传图片和文件。要从 Mac 取文件，把文件放进 `~/.agent-remote/outbox`，在手机「设备」页下载。

## 常见问题

先运行这条命令看哪里不正常：

```bash
bash install.sh status
```

- **手机一直显示正在连接：** 确认 Mac 没睡眠、已联网，再看上面命令的结果。
- **外网访问不到：** 确认域名是自己账号的，且没有在别的程序或电脑上同时使用这个 ngrok 账号。
- **看不到某个文件夹里的项目：** 项目在桌面、文稿或下载里时，macOS 可能会拦截。留意弹出的授权提示，或在「系统设置 → 隐私与安全性 → 文件与文件夹」里允许 node。
- **助手升级后某个功能失效：** 读取会话用的部分接口没有公开，升级后可能变化，请等新的安装包。

## 更新和卸载

更新：拿到新的安装包后重新运行安装，不用再填域名，手机不用重新配对。

```bash
bash install.sh install
```

卸载：

```bash
bash install.sh uninstall
```

卸载后配对和任务记录仍保留在 `~/.agent-remote`，确定不用了可以自己删除。

手机丢了：在 http://127.0.0.1:8766 点「撤销」，那台手机立即无法访问。
