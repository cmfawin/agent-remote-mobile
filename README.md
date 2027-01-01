# Agent Remote

[简体中文](README.zh-CN.md) · [Download for Mac](https://github.com/cmfawin/agent-remote-mobile/releases/download/v1.0.0-beta.3/agent-remote-installer.zip) · [Release notes](https://github.com/cmfawin/agent-remote-mobile/releases/tag/v1.0.0-beta.3)

![Agent Remote. Start on your Mac. Pick up on your iPhone.](assets/en/hero.png)

I remember working on the login page. Was that chat in Claude, Codex, or Antigravity?

With Agent Remote I can open the project on my iPhone and see all three conversations. I can pick up where I left off, send a screenshot, or check the command that’s been holding up the tests since I left the house.

It’s a small web app you run on your Mac. Pair your iPhone once and add it to your Home Screen. Your projects, tools, and agent logins stay on the Mac.

[Demo](#a-quick-demo) · [What works](#what-works) · [Setup](#setup) · [Privacy](#privacy-and-permissions) · [Troubleshooting](#troubleshooting)

The iPhone app, Mac device manager, and installer support English and Simplified Chinese. [Change the language](#language-settings)

## Why I built it

I used to carry a MacBook Air and remote into my Mac mini. It worked, but by the time the whole desktop fit on the Air’s screen, the text was tiny. A few long replies in and my eyes hurt. The remote desktop apps I liked were getting expensive, too.

Most of the time I was opening that entire desktop just to read one chat and type a reply. I figured I could do that from my phone.

I ended up building quite a bit of Agent Remote in bed. At one point I didn’t like the border that appeared around the message box when I tapped it. So I tapped it, told Codex what bothered me, and reloaded the page after the change went live. That’s how I fixed the box I was typing in.

## A quick demo

*The screens below use sample projects, chats, and usage figures.*

Claude is checking the wording on the login page. Antigravity has tried two different sign-in flows. Codex has fixed a double submit and needs permission to run the tests.

![Opening the pending Codex task, checking the folder and command, approving once, and reading the test results](assets/en/approval.gif)

*Simulated passkey check in a direct Codex session. The command runs on the Mac.*

The project folder is how you find a conversation. Each agent still has its own history. If I want Codex to use a suggestion from Claude, I have to pass it along.

![Sessions in one project, a new Antigravity chat, a Codex command review, and usage on the Device tab](assets/en/screens.png)

- **Pick up an old thread.** A project shows the three most recent sessions plus any others that are running or waiting for you. Expand the list for older ones. Archived chats and chats without a project folder are left out.
- **Try something separately.** Tap **+** in an existing project, choose Codex or Antigravity, and send the first message. The new chat starts with no history from the others.
- **Send a screenshot.** Attach it to a message. The file uploads to your Mac for the selected agent to use.
- **Get a file back.** Ask the agent to copy the finished file to `~/.agent-remote/outbox/`. On a phone with permission to send, open **Device → Files from Mac** to download it.

## What works

| On your iPhone | Claude Desktop (Code) | Codex | Antigravity |
| --- | --- | --- | --- |
| View projects, history, and progress | Yes | Yes | Yes |
| Reply in the original session | Can wake eligible sessions | Direct or via the desktop queue | When idle |
| Start a chat in an existing project | No | Yes | Yes |
| Pick a model and reasoning effort | No | Direct sessions | Yes |
| Handle approval prompts | On the Mac | Supported requests in direct sessions | Commands, file access, and questions |
| Tap the reply buttons under an answer | Yes | No | No |
| View and download a session’s output files | No | No | Yes |

The model and effort options come from the desktop app. How often you see progress depends on the records each app makes available. Open Agent Remote to check for updates. There are no push notifications yet.

**Claude.** The installer adds a plugin called `ar-input`. It checks the incoming message and submits it as your own input. Typing “go ahead” can be enough for Claude to act. If Claude opens a separate permission dialog, you still need to handle it on the Mac. If the plugin is inactive, can’t verify the message, or the message starts with `/`, Claude receives it as a forwarded message.

**Codex.** When a session is free and Agent Remote can recover its original permissions, the phone can start a turn directly. If the desktop app already has control, a plain message may go into its queue. In that case approvals stay on the Mac. The phone can sometimes tell when the Mac is waiting for approval, but a long-running command can trigger the same hint. Check the desktop chat before resending.

**Antigravity.** You can also answer questions and review requests for tasks you started on your Mac. A passkey check lets you approve a single operation. If a new prompt doesn’t appear while you’re already in the chat, leave the chat and open it again.

### Would the official app do?

If you use just one agent, I’d try its own remote features first. Here are the ones for [Claude Code](https://code.claude.com/docs/en/remote-control), [Codex](https://openai.com/index/work-with-codex-from-anywhere/), and [Antigravity](https://antigravity.google/docs/remote-control/).

If you usually start agents in a terminal, take a look at [HAPI](https://github.com/tiann/hapi). If you need to click around in a Mac app, remote desktop is still the better fit. Agent Remote is for the chats I already have open across several desktop apps.

## Language settings

The app starts in Simplified Chinese if your browser language is Chinese, and English otherwise. You can use different languages on your phone and Mac. Each browser remembers its own choice.

- **iPhone** — Open **Device → Language**. If the screen is in Chinese, tap **设备 → 语言 → English**.
- **Mac** — Click the language button at the top right of [device management](http://127.0.0.1:8766/).

Switching languages leaves your conversations, project names, files, and commands as they are.

## Setup

[Download the installer](https://github.com/cmfawin/agent-remote-mobile/releases/download/v1.0.0-beta.3/agent-remote-installer.zip), unzip it, and open the folder containing `install.sh`. If you cloned the repository, use the [installer folder](installer/).

### What you’ll need

- A Mac that stays awake and online, and an iPhone with Face ID. Use Safari for pairing.
- At least one desktop app installed and signed in on the Mac. Claude Desktop also needs the [Claude Code CLI](https://code.claude.com/docs/en/overview) for session status and replies. Codex uses components bundled with the ChatGPT desktop app.
- [Node.js](https://nodejs.org/) 24 or newer and [ngrok](https://ngrok.com/docs/start) with a stable domain of your own.

I’d start with a personal Mac and a test project. For a work Mac, check that your organization allows remote access through a public endpoint.

### 1. Set up ngrok

Find your domain and authtoken in the [ngrok dashboard](https://dashboard.ngrok.com/). Follow the [ngrok setup instructions](https://ngrok.com/docs/start) to configure the token in Terminal on your Mac.

You can give your agent the domain. Keep the token out of chats, screenshots, and issues.

### 2. Install the Mac service

Open the folder containing `install.sh` in Claude or Codex and ask it to help. Substitute your domain below.

> Read AGENTS.md in this folder, check my setup, and install Agent Remote. My ngrok domain is xxxx.ngrok-free.dev. Stop if a secret is needed so I can enter it myself.

For manual setup, open Terminal in the folder containing `install.sh`. The installer uses Chinese if either macOS or your terminal is set to Chinese. Otherwise it uses English. You can add `--lang=en` or `--lang=zh` to any installer command. See the [English installation guide](installer/README.en.md) for details.

Check your setup first.

```bash
bash install.sh check --lang=en
```

Fix anything marked ✗, then install with your own domain.

```bash
bash install.sh install --domain=xxxx.ngrok-free.dev --lang=en
```

- **Claude** — Reopen any Code sessions that were already running so they load the plugin.
- **Antigravity** — Enable **Agent Remote** under **Scheduled Tasks** (called **Automations** in older versions). If it’s missing, switch tabs and come back.

### 3. Pair your iPhone

1. On the Mac, open [device management](http://127.0.0.1:8766/) and click **Add phone**.
2. Scan the QR code with your iPhone camera and open it in Safari. The first time, ngrok shows a warning page. Check that the address is your own domain, then tap **Visit Site**. Check that the numbers match, then approve the pairing on your Mac.
3. Leave the phone in read-only mode to look around. To send messages, enable **Allow sending** for that phone on the Mac.
4. Follow the Face ID prompts. Within ten minutes, use Safari’s **Share → Add to Home Screen**.
5. Open the Home Screen icon. Under **Projects**, check the folder, session title, and last message.

For a first test, open a throwaway conversation and ask “What did we just discuss? Text only, please.” Check the original session on the Mac for your message and the reply.

## Privacy and permissions

![An iPhone connects through ngrok to Agent Remote on your Mac. The Mac talks to each desktop app.](assets/en/architecture.png)

You run the service under your own account. Requests and replies are encrypted before they travel through ngrok. Each desktop app still connects to its model provider as usual. You don’t need an account with me.

Your phone stores a pairing credential that gives it access to your conversations. **A phone with sending enabled can ask an agent to change files or run commands.** Anything the session already permits may run without another prompt.

If you lose your phone, revoke it from [device management on the Mac](http://127.0.0.1:8766/). The phone doesn’t have to be online.

## Troubleshooting

**Does this work over cellular?** Yes, as long as your phone can reach your ngrok domain and the Mac is awake, online, and running the service.

**Safari paired, but the Home Screen app wants a code.** Keep the icon. On the Mac, find your phone in device management, click **Generate a handoff code**, and enter it in the Home Screen app.

**Codex still says queued. Should I send it again?** Wait. After 90 seconds, check the status.

- **Still queued** — Opening the original session on the Mac may start the task. Check for duplicates first.
- **No receipt** — The message is no longer in the queue and there’s no matching run on record. Check the original chat. **Stop tracking** restores the input box without canceling or resending anything.
- **Checking** — Agent Remote can’t tell yet. A different task finishing in the same chat doesn’t confirm that your message ran.

**What counts toward my limits?** Messages and tools use your existing agent plans. The Device tab estimates ngrok requests and traffic locally. Check the ngrok dashboard for actual usage. Claude figures come from desktop history and can lag.

**What about Android and Windows?** I’ve been testing on iPhone. Android hasn’t had much testing, and the host needs to be a Mac.

**Something broke after an update.** Some features rely on local records and private desktop APIs. Check that the apps are running, then run this from the installer folder.

```bash
bash install.sh status
```

## Updates and removal

To update, unzip the new installer and run the following from the new folder. Your domain and paired devices carry over.

```bash
bash install.sh install
```

To uninstall, first disable the Antigravity extension if you use it. Then run this from the installer folder.

```bash
bash install.sh uninstall
```

This removes the service and its startup entry and attempts to remove the Claude plugin. Pairing and task records remain in `~/.agent-remote`. Check the installer output for any Antigravity files that need manual removal.

## What I’m working on next

I want to take my MacBook Air out with me and work as comfortably as I do at the Mac mini. Approving a test run is easy enough on my phone. For a longer session, I want the file open next to the chat so I can see what changed as we go.

I have a desktop version working with Claude Desktop. It handles live chat, file previews, uploads, downloads, and some approvals. I’d like to add Codex and Antigravity next. This repository covers the mobile app.

## Feedback

If you get stuck or have an idea, head to [Issues](https://github.com/cmfawin/agent-remote-mobile/issues) at the top of this repository. Add a comment to an existing thread or click [New issue](https://github.com/cmfawin/agent-remote-mobile/issues/new/choose).

Tell me which agent you were using, what you tried, and where you got stuck. Screenshots help. Please hide private messages, file paths, domains, QR codes, and pairing codes.

## Source and tests

The mobile web app and Mac service live in [installer/app](installer/app/). Run `node --test test/*.test.mjs` from the repository root on macOS with Node.js 24 or newer.

## License

Agent Remote for mobile is available under the [MIT License](LICENSE). See the [third-party notices](installer/app/vendor/NOTICE.txt) for bundled libraries.

This is an independent project, unaffiliated with Anthropic, OpenAI, Google, or ngrok.
