# 给安装助手的说明

任务：在用户自己的 Mac 上安装 Agent Remote。所有步骤用 `install.sh` 完成，不要自己另写启动项、改端口或改程序代码。用户不一定懂技术，用对方的语言简单说明进展。

安装程序按终端和系统语言输出中文或英文，两种的符号和意思相同，下文引用的是中文。要指定语言，在命令后加 `--lang=zh` 或 `--lang=en`。英文说明见 README.en.md。

*If the user writes in English, reply in English and run the installer with `--lang=en`. Everything below applies the same way.*

## 必须遵守

- ngrok 密钥只由用户本人在自己的终端填写。不要索要、读取、显示或代填，也不要打开 ngrok 的配置文件。
- 不要读取、上传或展示 `~/.agent-remote/devices.json` 和 `tasks.sqlite`，里面有手机配对密钥和任务记录。
- 扫码、批准配对、启用 Face ID、打开 Antigravity 开关，都由用户本人操作。不要代为点击批准。
- 安装 Homebrew、Node、ngrok 或 claude 命令前，先告诉用户要装什么，得到同意再装。
- 提示已有另一套 Agent Remote，或网址会变化时，停下来问用户，不要绕过检查。

## 步骤

1. 运行 `bash install.sh check`。有 ✗ 就逐项处理后再运行，直到没有 ✗。`！` 是提醒，转告用户即可。
2. 用户还没给域名时，请用户到 dashboard.ngrok.com 左侧 Network → Domains 页面复制（首次注册引导页选 Share Localhost）。
3. 运行 `bash install.sh install --domain=<用户的域名>`。
4. 看到「外网可以访问」后，把结尾「接下来由你本人完成」的步骤转告用户，并等用户做完。若当前就在 Antigravity App 对话中且用户需开启扩展，可在回复里单独一行附上 `<automation-card sidecar-id="agent-remote"></automation-card>` 方便用户本人一键点 Enable（或到左侧 Scheduled Tasks / Automations 开启）。
5. 运行 `bash install.sh status` 确认手机已配对，用了 Antigravity 的再确认扩展已连上。
6. 如实告诉用户哪些已确认、哪些没确认。手机上的显示只能由用户确认。

## 出错时

| 提示 | 处理 |
|---|---|
| 没有找到 Node、版本过低 | `brew install node` 或 `brew upgrade node`，需要 24 或更高 |
| 没有 ngrok | `brew install ngrok` |
| ngrok 还没有填写密钥 | 请用户本人打开 https://dashboard.ngrok.com/get-started/your-authtoken 复制真密钥后运行 `ngrok config add-authtoken <密钥>`（提醒避开引导页里的 `$YOUR_AUTHTOKEN` 占位符） |
| 端口被占用 | 安装命令加 `--port=8775`，管理页地址随之变为端口加 1 |
| 本机服务没有响应 | 看 `~/.agent-remote/serve.log` 最后 30 行 |
| ngrok 密钥无效 | 请用户本人重新复制真密钥并运行 `ngrok config add-authtoken <密钥>`，完成后重新运行安装命令 |
| ngrok 报错 ERR_NGROK_… | 打开提示里的链接看原因，转告用户 |
| 外网访问不到，没有 ngrok 错误编号 | 先隔一分钟再运行 status。仍不行时，核对域名是否属于该账号、是否有其他 ngrok 在运行 |
| Antigravity 扩展没连上 | 请用户确认应用开着，在左侧 Scheduled Tasks（旧版叫 Automations）把扩展开关关掉再打开 |

处理不了时，把 `check` 和 `status` 的输出交给用户，转给提供安装包的人。这两份输出里有用户的 ngrok 域名，没有密钥。
