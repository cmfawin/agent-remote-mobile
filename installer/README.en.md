# Installing Agent Remote

[简体中文](README.md)

Read and continue your own Claude, Codex, and Antigravity sessions from an iPhone.

It runs on your Mac under your own accounts. Sessions stay on the Mac and are only read when you open them. There’s no app to install on the phone. Scan a code and add the page to your Home Screen.

## Before you start

- A Mac that stays on. Windows isn’t supported, and the phone can’t connect while the Mac is asleep.
- At least one of Claude Desktop, the ChatGPT desktop app (which includes Codex), or Antigravity.
- An iPhone with Face ID.
- Your own ngrok account. ngrok relays the connection between your phone and the Mac. The free plan works and has a monthly limit.
- For a work Mac, ask IT first. This opens the Mac to the internet, and a phone can read sessions and tell an agent to do things.

## Install

**1. Sign up for ngrok (do this yourself)**

Sign up at dashboard.ngrok.com and choose **Share Localhost** on the first-run page. You need two things:

- Your authtoken. Open https://dashboard.ngrok.com/get-started/your-authtoken and click Copy. Don’t copy the `$YOUR_AUTHTOKEN` placeholder from the first-run page. Treat the token like a password: enter it in your own Terminal only, and never paste it into a chat with an agent.
- Your domain, under Network → Domains. It looks like `xxxx.ngrok-free.dev`. It’s fine to share this with your agent.

**2. Hand this folder to your agent**

Unzip it, open the folder in Claude, Codex, or Antigravity, and send this with your own domain:

> Follow AGENTS.md to install Agent Remote. My ngrok domain is xxxx.ngrok-free.dev

It will ask you to run `ngrok config add-authtoken <token>` yourself in Terminal.

You can also do it without an agent. Open Terminal in this folder and run:

```bash
bash install.sh check
```

```bash
bash install.sh install --domain=xxxx.ngrok-free.dev
```

The installer follows your system language. Add `--lang=en` or `--lang=zh` to choose.

**3. Pair your phone (do this yourself)**

1. On the Mac, open http://127.0.0.1:8766 and click **Add phone**.
2. Scan the QR code with the iPhone camera and open it in Safari. The first time, ngrok shows a warning page. Check that the address is your own domain, then tap **Visit Site**. Check that both numbers match, then approve on the Mac. Tick the sending option if you want to send messages from the phone.
3. Turn on Face ID and unlock.
4. Within 10 minutes, use **Share → Add to Home Screen** in Safari.

**4. Turn on the Antigravity extension (only if you use Antigravity)**

In Antigravity, open Scheduled Tasks on the left (the clock icon, called Automations in older versions) and turn on Agent Remote. If it’s missing, switch to another page and come back.

## What works

| | History and progress | Reply | New session | Approve on the phone |
|---|---|---|---|---|
| Claude | Yes | Yes | No | No, approve on the Mac |
| Codex | Yes | Yes | Yes | When the session isn’t open on the Mac |
| Antigravity | Yes | Yes, when idle | Yes | Yes |

- Only sessions with a project folder are shown.
- The interface comes in English and Chinese. It follows the phone’s language, and you can switch on the **Device** tab. On the Mac page, switch at the top right.
- Replying to Claude also needs the `claude` command on the Mac. See https://code.claude.com/docs.
- The installer adds a small Claude plugin called `ar-input`. It treats messages from your phone as your own input, so “go ahead” counts as your approval. Reopen Claude sessions that were already open. Messages starting with “/” are the exception and still arrive as forwarded messages.
- You can upload images and files from the phone. To get a file from the Mac, put it in `~/.agent-remote/outbox` and download it from the **Device** tab.

## Troubleshooting

Start with this:

```bash
bash install.sh status
```

- **The phone keeps saying Connecting.** Make sure the Mac is awake and online, then look at the result above.
- **It can’t be reached from the internet.** Check that the domain is on your own account and that ngrok isn’t running in another program or on another computer.
- **Projects in a folder are missing.** macOS may block access to Desktop, Documents, or Downloads. Watch for a permission prompt, or allow node under System Settings → Privacy & Security → Files & Folders.
- **Something stopped working after an agent updated.** Some of the interfaces used here aren’t public and can change. Wait for a new installer.

## Update or uninstall

To update, run this from the new installer folder. You don’t need to enter the domain or pair again.

```bash
bash install.sh install
```

To uninstall:

```bash
bash install.sh uninstall
```

Paired phones and task records stay in `~/.agent-remote`. Delete that folder yourself if you’re done with it.

Lost your phone? Open http://127.0.0.1:8766 and click **Revoke**. It loses access right away.
