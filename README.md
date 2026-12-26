<h1 align="center">X-RAY</h1>

<p align="center"><img src="docs/assets/banner.png" width="960" alt="X-RAY: every AI, one goal, one screen" /></p>

<p align="center">
  <b>The multimodal, multi-agent, multi-bot harness for coding and automation.</b><br/>
  A team of AI bots on your computer, and a workspace where Claude Code, Codex, Antigravity and OpenCode build your project together.<br/>
  When one runs out of its limit, the next carries on. X-RAY shows everything they touch, live, on one map.
</p>

<p align="center">
  <img alt="Free for noncommercial use" src="https://img.shields.io/badge/app-free%20for%20noncommercial%20use-F2F2EE?style=flat-square&labelColor=050505">
  <img alt="Platform: Windows and macOS" src="https://img.shields.io/badge/platform-Windows%20%7C%20macOS-F2F2EE?style=flat-square&labelColor=050505">
  <img alt="Status: alpha" src="https://img.shields.io/badge/status-alpha-F2F2EE?style=flat-square&labelColor=050505">
  <img alt="Electron 45" src="https://img.shields.io/badge/Electron-45-F2F2EE?style=flat-square&labelColor=050505">
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-strict-F2F2EE?style=flat-square&labelColor=050505">
</p>

<h3 align="center">
  <a href="https://x-ray-steel.vercel.app"><ins>Website</ins></a>&nbsp;·&nbsp;
  <a href="#quick-start"><ins>Quick start</ins></a>&nbsp;·&nbsp;
  <a href="#features"><ins>Features</ins></a>&nbsp;·&nbsp;
  <a href="#evidence-model"><ins>Evidence model</ins></a>&nbsp;·&nbsp;
  <a href="docs/ARCHITECTURE.md"><ins>Architecture</ins></a>&nbsp;·&nbsp;
  <a href="docs/PRIVACY.md"><ins>Privacy</ins></a>
</h3>

<p align="center">
  <img src="docs/screenshots/app-start.png" width="960" alt="The first start of X-RAY" /><br/>
  <sub>The first start. Each bot has its own model, memory and folder.</sub>
</p>

---

## Get it

| | |
|---|---|
| **Windows** | [Installer](https://github.com/GotchuBruvv/x-ray/releases/download/v0.1.0-alpha.23/X-RAY-0.1.0-alpha.23-win-x64.exe) for 64-bit Windows 10 and 11. It isn't signed yet: choose **More info**, then **Run anyway**. |
| **Mac** | [Apple silicon](https://github.com/GotchuBruvv/x-ray/releases/download/v0.1.0-alpha.23/X-RAY-0.1.0-alpha.23-mac-arm64.dmg) or [Intel](https://github.com/GotchuBruvv/x-ray/releases/download/v0.1.0-alpha.23/X-RAY-0.1.0-alpha.23-mac-x64.dmg), macOS 13 or later, without OpenDive. Not checked by Apple: open it once, then go to **System Settings, Privacy & Security, Open Anyway**. The Intel version passed an automatic check on a real Mac, the Apple silicon version has not been opened yet. |
| **Android** | [X-RAY for Android](https://github.com/GotchuBruvv/x-ray/releases/download/v0.1.0-alpha.23/X-RAY-phone.apk), our own app. Open **Phone** in X-RAY, choose **Connect a phone**, and scan the code. The phone then connects by itself, with every right, until you untick one. No account is needed. |
| **iPhone** | The same code with the camera, then **Share, Add to Home Screen** in Safari. Works on Android too. |
| **Chrome, Edge** | [Extension](https://github.com/GotchuBruvv/x-ray/releases/download/v0.1.0-alpha.23/X-RAY-browser-extension.zip): unpack it, open `chrome://extensions`, turn on **Developer mode**, choose **Load unpacked**, then pair it in X-RAY under **Connectors, Browser automation**. |
| **Safari** | The same zip through **Settings, Developer, Add Temporary Extension**. It lasts a day at most, and hasn't been tested. |

Steps for every device are on the [website](https://x-ray-steel.vercel.app/#download). Checksums are on the [release page](https://github.com/GotchuBruvv/x-ray/releases/tag/v0.1.0-alpha.23).

## What it is

| | |
|---|---|
| **Multi-agent** | Claude Code, Codex, Antigravity and OpenCode build one project side by side, up to 12 at once, and check each other. |
| **Multi-bot** | Bots with their own names, models and memory, working together in channels. |
| **Graph** | The files, programs and websites they touch, live, with how sure X-RAY is. |
| **IDE** | The files in colour while they change, with tabs and the state in Git. |
| **Multimodal** | Type or speak, and add pictures and files. |
| **Multi-account, multi-project** | Each project uses its own accounts and browser profile. Several build at the same time. |
| **Autonomous** | Switch on **Work on its own**, and they go on until the goal is reached. Passwords and CAPTCHAs stay with you. |

## OpenDive (experimental)

**Talk to it, and it uses your computer.** Press <kbd>Ctrl</kbd> <kbd>Alt</kbd> <kbd>Space</kbd> and speak. A small island at the top of your screen stays open and goes on listening: change your mind while it works, or say the next thing when it is done. It is one long conversation.

> [!WARNING]
> **OpenDive is experimental.** It can click the wrong thing or change something you did not mean, with the accounts you are signed in to. While it works, **pictures of your screen go to the AI you chose for it**. Save your work first and stay at the computer. **It never ends by itself, and it still sees the screen while you use the mouse. To stop it, say "stop", press the square in the island, or press Esc twice.** It is off until you accept this in the app. Windows only.

- **Short commands need no AI.** "Scroll down", "next tab", "open Notepad" and the like are carried out at once.
- **It acts while it thinks.** Each step is carried out as soon as the AI has written it. Then OpenDive looks at the screen again, and corrects what went wrong.
- **It follows the whole conversation.** It listens the whole time and keeps every request in mind. What you say while it works comes first, and then it finishes the rest. It starts to think while you still speak.
- **It watches.** "Every time a mail comes, ..." or "press it when it turns green" goes on until you stop it.
- **It goes on until you stop it.** Your mouse and keyboard always win: its own clicks wait until you let go. Meanwhile it still sees the screen, answers you and writes notes.
- **It writes on the screen,** with every AI. Short notes, circles and arrows appear beside what they are about. They do not catch your clicks. Reading aloud is an option, and off at first.
- **It asks first.** Steps that it knows as risky, such as sending, buying or deleting, wait for a real click on a card on your screen. No AI can press it. It knows them by their names, so it can miss one. Passwords stay with you.
- **Or it does everything without asking,** when you switch that on. Then a mistake is a real one.
- **Or it shows you.** "Show me how to..." points at each place, and you do it yourself.
- **Who thinks:** your Claude, Codex or OpenCode plan; a live voice model with your own key (Gemini Live, Qwen Omni), which hears and sees all the time; or Ollama, LM Studio, vLLM and other servers with a model that understands pictures.
- **Your voice** is written down on this computer, except with a live voice model, which hears it itself.

The hands and eyes are [DeskDive](https://github.com/lymvista/DeskDive) (MIT or Apache-2.0). 

**How fast it is.** A few runs on one computer, on test pages of our own that copy the tasks of the videos about OpenAI's Skydive, with Claude Sonnet at low effort (`scripts/dive-bench.mjs`):

| Task | Time |
| --- | --- |
| First step after the request | 1.1 to 1.8 s |
| A form on two pages, 14 steps | 3.6 to 5.2 s |
| Eight people get a job, and "switch on dark mode" in the middle | 4.1 to 5.3 s, dark mode 2 to 3 s after the words |
| Six files dragged into three folders | 3.4 s |
| Draw a clock that shows three | 10 to 12 s |
| A button pressed each time a lamp turns green | 1.1 to 1.5 s after it |
| Clicking a moving target | 225 hits a minute |

OpenAI says that Skydive makes about 200 clicks a minute at its default speed and more than 300 at its fastest, on a test of its own. **The numbers cannot be compared directly:** ours are other pages, OpenDive follows the moving target by its colour without asking the AI, and it has not run OSWorld. [All results, also what went wrong, and the test of the speech models](docs/BENCHMARKS.md#opendive-and-the-tasks-of-the-skydive-videos-2026-12-26)

[How it works, and what X-RAY changed](opendive/README.md)

## A team of bots

X-RAY is built on [OpenBot](https://github.com/openbot-hub/openbot). Its bots and everything around them are here, in X-RAY's look:

- **Bots** with their own model, instructions, memory, files and chats. They use your Claude, ChatGPT, Gemini or Grok plan, free models, or a model on your computer.
- **They work together.** Channels, messages between bots, threads, and one owner for each task.
- **Connectors** for many apps, with skills and ready-made agents in the Marketplace, and your own MCP servers.
- **Workflows and a schedule** for work that repeats, a library for files, and an email page.
- **A whole team from one prompt.** Describe it, or paste a script, at the top of the list of agents. X-RAY names the bots, writes their instructions and puts them in one channel.
- **A browser** that a bot can drive while you watch.
- **Accounts for your bots.** Sign in once to WhatsApp, Instagram, Reddit, X, Gmail, Facebook, LinkedIn, Discord and more, or any other site, under **Accounts**. Your bots can use them when you ask for something, and one switch keeps them out of a site.
- **Messages to friends.** A bot writes on WhatsApp or X for you, in its own browser, once you signed in there.
- **See them work.** **Agents map** shows every bot as itself, live, with a small badge for the AI app that runs it: what it reads, writes, searches and asks the others.

You need no account, and X-RAY talks to none of OpenBot's servers. What needs them there (its phone app, hosted servers and sharing) is not in X-RAY; the phone has an app of our own.

<table><tr>
<td width="50%"><img src="docs/screenshots/app-bots.png" alt="Creating a bot: its face, name, purpose and model" /></td>
<td width="50%"><img src="docs/screenshots/app-agents.png" alt="The Agents map: a pink pixel bot with lines to its tools and a file" /></td>
</tr><tr>
<td width="50%"><img src="docs/screenshots/app-home.png" alt="Home: Ask a bot, Build something, Use this computer" /></td>
<td width="50%"><img src="docs/screenshots/app-accounts.png" alt="Accounts: a profile, and the apps to connect" /></td>
</tr></table>

## Build Manager

One sentence is enough: "add dark mode to the shop, and fix the sign-in of the blog". The Build Manager knows the projects in your folders, picks the right ones, or makes a new one, and starts a build in each at the same time, each led by another AI. You confirm once. You can also choose who leads and with which model. It is a starred bot in the list, and works from your phone when you allow that.

## Add any AI

One plus button, in **Usage** and **Build**, installs an AI app, signs you in, or adds a service. OpenCode brings free models at once and, with your own key, DeepSeek, OpenRouter, Grok, Gemini, Kimi, GLM, MiniMax, Mistral, Groq, GitHub Copilot and more. You type the key into OpenCode's own terminal; X-RAY does not see it. Their models can lead a build or help in one, and Usage shows the tokens and cost of each service. X-RAY keeps the AI apps on their newest version while nothing is being built; one switch turns that off.

## Your phone

Scan the code once, without an account, and the phone is connected. It may then do everything: control and start builds, use your bots, and use your desktop. On your computer you can untick any of it, for each phone. So show the code only to phones you trust.

- **Bots:** chat with every bot as on the computer, answer its questions, allow what it asks to do, make new ones, change their model.
- **Build:** one request, who leads, and the plan with the **visual map or the files in an IDE view beside it**.
- **Remote desktop:** your computer's screen on the phone, with touch, keyboard and mouse. It is OpenBot's own (Sunshine and Moonlight), and your computer asks first only if you switch that on. The picture goes straight from the computer to the phone, so away from home it depends on both networks; on the same Wi-Fi it should work.
- **Home, teams, channels, Agents map, schedule, usage, accounts** and more. Light: one page, no app store, and an Android app if you prefer.

<p align="center"><img src="docs/screenshots/phone.png" width="900" alt="The phone app: Home, the bots and Build" /></p>

## Build with several AIs

1. **Open a project.** X-RAY finds what Claude Code, Codex, Antigravity or Gemini CLI already did there, even halfway through, and you pick the sessions to carry on from. Their task lists become the progress bar.
2. **Agree on the plan.** One AI leads. It writes goals and tasks, changes nothing, and waits. Start it, add something, or ask for another plan.
3. **Let them work side by side.** The lead gives each task to the AI that suits it, and a different one checks it. Everything runs in a real terminal beside the map, on your own accounts. Add goals and tasks at any time.
4. **It passes the work on.** X-RAY checks every limit every 20 seconds, and every 5 seconds once one is 80% used. When the lead has used 95%, the helper with the most left takes over with the goals, tasks, notes and the end of the terminal. You can also switch mid-build to any installed agent or model, edit goals and tasks inline, auto-sort by status, and shift items between goals and tasks. When nobody has any left, the build waits for the first limit to start again.

**Helpers by themselves.** The lead decides from your request whom it needs: nobody for a small change, several at once for a large one. Or choose the models yourself, before the build or while it runs, and **give certain tasks to a certain model**.

**Share the work equally.** Choose any number of models, also several of one app, and switch on **Share the work equally**: the lead gives each of them about the same number of tasks and keeps up to 12 busy at once.

**Or let it work on its own.** Switch on **Work on its own** or **Yes mode** (which auto-answers ordinary interactive prompts like folder trust and plan confirmation while still stopping for passwords, sign-ins, codes, CAPTCHAs, `sudo`, or delete prompts). An explicit opt-in **Full permissions** switch is available per build behind a confirmation dialog.

**Visual map or IDE mode, always live.** A toggle in the workspace bar switches between **Visual map** and **IDE mode** (a VS Code-style project explorer, read-only file preview, and one-click **Open in VS Code**). The map shows live activity and never saves it. Panels are draggable and resizable, the sidebar collapses, and Home widgets are configurable. Each map can open in **a window of its own**, for a second screen.

**The right account for each project, in parallel.** Every project builds with its own GitHub, Vercel, Cloudflare, Supabase or Hostinger account, and in the linked browser profile you name. Several projects can build at the same time, and you never sign out of anything.

**No X-RAY account and no tracking.** X-RAY does not ask who you are. The AI services you sign in to still know the account you have with them.

**Accounts, browser and Hutch.** Four pages of their own in **Connectors**: Accounts, Automatic setup, Browser profiles, Browser automation.
- **Hutch by default:** Claude Code and Codex builds use [Hutch](https://github.com/AbuCTF/Hutch) as their default browser engine unless your goal names another tool such as Playwright. It installs automatically into X-RAY's own folder. Switch it off or on in **Settings → Live view, Hutch & folders**.
- **Accounts connect by themselves:** choose a service and a browser profile. For GitHub, Vercel and Supabase, X-RAY starts the service's own sign-in, opens it in that profile, presses Allow, takes a mailed code from the profile's Gmail, and keeps the account encrypted. You sign in to X-RAY's window for a profile once. Or open it in your own Chrome and press Allow yourself. Each profile has its own accounts, and each project remembers its choice. Passwords, codes from your phone, passkeys and CAPTCHAs stay with you.
- **A build always starts.** When a project needs an account that is not clear, X-RAY asks beside the terminal while the work goes on.
- **Browser profiles:** link Chrome, Edge, Brave or Safari profiles with X-RAY's own random token and a separate Hutch session. X-RAY reads no cookies or passwords.

**What's new in `v0.1.0-alpha.24`:** OpenDive goes on until you stop it, helps while you use the mouse, and writes its text boxes with every AI. **In alpha.23:** OpenDive keeps all your requests in mind, starts to think while you speak, watches, draws, and has a switch to do everything without asking; better speech to text for English; a project is asked about once; goals and tasks first in Build; a new Mac version. **In alpha.22:** the square look is back; OpenDive carries out short commands at once and answers beside the things it speaks about; Build shows who is working; the app does less while nothing happens. **In alpha.21:** OpenDive acts while it thinks and is much faster, writes notes on the screen, and goes on by itself after you used the mouse. **In alpha.20:** OpenDive hears you the whole time with one open microphone, quiet voices too, and starts sooner. **In alpha.19:** OpenDive is one continuous conversation, built on DeskDive; accounts connect by themselves with the service's own code; a build always starts and asks for accounts beside the terminal; Visual map and IDE mode can be pressed again; a map without timeline, playback and filters; X-RAY's pages load half as much. **In alpha.18:** you talk to OpenDive; it opens websites, drags, controls windows and sound, answers questions, and shows you how; a smaller island; a first start that installs what is missing, and that Settings can show again. It also fixes X-RAY's pages, which did not open any more once OpenDive was switched on. **In alpha.17:** OpenDive (experimental), which uses the computer for you from the island; phones that connect by scanning alone, and a remote desktop that fills the phone in both directions; several accounts for each app, in profiles; a short menu, one question on Home and a first start that shows each part in motion; light glass and round corners. **In alpha.16:** remote desktop on your phone, the Agents map with the bots themselves, accounts for social media and mail, and a phone app with the functions of the desktop. The Build Manager's page is gone; its bot stays. **In alpha.15:** a plus button for every AI, OpenCode with DeepSeek and more than 20 services, helpers chosen by themselves, a phone app with your bots and Build beside the map, maps in their own window, and colour in the menu. Whole PC and the second list of threads are gone. **In alpha.14:** the Build Manager, a live map of the bots, accounts for each Chrome profile, our own phone app again with builds from anywhere, bots made of blocks, and no connection to OpenBot's services. **In alpha.13:** all pages react to the mouse again, and half the memory. **In alpha.12:** the bots, connectors, workflows, schedule and settings of OpenBot, a whole team from one prompt, a live view that never saves, a simpler map, equal sharing of work across models, a coloured IDE mode, a switch for Hutch, and stricter update checks. OpenBot's computer use is left out. See the [changelog](CHANGELOG.md).

X-RAY never goes around a limit, never reads cookies or saved passwords from your browser profiles, and has to stay open while agents work.

## Why

Every AI client shows you *its own* activity, in its own window, in its own words. When three agents work on the same repository at once, nobody shows you the whole picture: which files each one read and wrote, which processes it spawned, which hosts it connected to, and where they collided.

X-RAY is the provider-neutral layer underneath. It joins two kinds of evidence:

- **What providers report**: Claude Code lifecycle hooks and the Codex `exec --json` event stream.
- **What the operating system observes**: AI process trees, TCP connections, workspace file changes and resource samples.

It watches both locally and draws them on one live graph. Every edge says how it is known. Gaps are shown as gaps. X-RAY never claims to show hidden model reasoning, and it never makes up activity it did not observe.

## Features

<table>
<tr>
<td width="50%" valign="middle">

### Live intelligence graph
Agents → processes, tools, plans → files, repositories → hosts and pages. The layered layout is stable and deterministic, with zoom, pan and focus-neighbourhood highlighting. Repeated processes and large directories collapse automatically; double-click to expand. Click a file to **show it in Windows Explorer** or see its changes. Edges pulse **only when a real event is recorded**: no decorative traffic.

</td>
<td width="50%"><img src="docs/screenshots/real-graph.png" alt="Live graph" /></td>
</tr>
<tr>
<td width="50%"><img src="docs/screenshots/real-overlap.png" alt="Overlap detection" /></td>
<td width="50%" valign="middle">

### Overlapping writes, caught
When two agents write the same file within the overlap window, X-RAY flags it with ownership uncertainty. It is not presented as a merge conflict. The screenshot is a real catch: Claude Code and Codex both edited `src/math.js` seconds apart.

</td>
</tr>
<tr>
<td width="50%" valign="middle">

### Look back within the live view
X-RAY doesn't save live activity, but while it is open you can go back to any moment since you opened it. Any moment is rebuilt exactly: `stateAt(t)` equals a fresh reduce of every event up to `t`, and this is tested on 20k events. Scrub, step event by event, and play back at 1, 2, 3, 4, 5, 10 or 20×. **Split view** shows an import, or a recording from an older version, beside the live map.

</td>
<td width="50%"><img src="docs/screenshots/split-replay.png" alt="Split live and history panes" /></td>
</tr>
<tr>
<td width="50%" valign="middle">

### Internet and tools on the map
Click a search or website on the map to see what the agent looked up: its searches, the pages that came back, which ones it opened and what it asked them, each with a title and short description. Connections say who runs the network at the other end. Searches and pages appear **only** when an agent reports them; X-RAY never infers a query from a connection.

</td>
<td width="50%"><img src="docs/screenshots/real-network.png" alt="Connections and web references from a real Claude Code and Codex session" /><br/><img src="docs/screenshots/real-web.png" alt="Zoomed-in graph describing each connection and page" /></td>
</tr>
<tr>
<td width="50%" valign="middle">

### Honest integrations
Each collector and AI client states what it can and cannot see: `connected`, `limited`, `permission_required`, `not_installed`. "Installed" is not "subscribed" and "running" is not "working". The Claude Code hook is installed with a full **setup preview**, never overwrites existing hooks, and removes cleanly.

</td>
<td width="50%"><img src="docs/screenshots/integrations.png" alt="Integrations" /></td>
</tr>
<tr>
<td width="50%"><img src="docs/screenshots/onboarding.png" alt="Privacy-first onboarding" /></td>
<td width="50%" valign="middle">

### Privacy first, from the first screen
Capture is **off** until you choose project folders and AI clients. Excluded data is dropped *before* storage. Credential files are always excluded. Secrets are redacted at ingest. Exports have a preview and a public-demo sanitizer.

</td>
</tr>
</table>

**Also in the box:**
- **Usage.** Tokens per model and service, every limit checked every 5 seconds while it is shown, and a way to pause or stop any running agent.
- **Event details.** Click a node or a line. A group lists what is in it, and an event shows the exact envelope: timestamps (occurred and captured), source, evidence reason, process key, exit code, bytes and lines, plus a plain-language "what happened".
- **AI activity overview.** Shows plans a provider exposed (Claude TodoWrite, Codex `todo_list`), the current tool per agent, gaps and overlaps.
- **Hardware.** Device CPU and memory, per-process CPU and working set for AI roots, and NVIDIA GPU utilization and temperature via `nvidia-smi` when present. Anything else is reported as *unavailable*, never estimated.
- **Tray and startup.** Capture on/off from the tray, a single-instance lock, and opt-in per-user start-at-login with a *verified* or *pending* status.
- **Exports.** Versioned JSON or a standalone HTML report (no scripts), always previewed before saving.
- **Mobile companion** ([apps/mobile](apps/mobile)). Expo app with QR pairing, an end-to-end-encrypted LAN link, and read-only access until you allow more. The same code is the web app for iPhone.
- **Browser extension** ([apps/extension](apps/extension)). See which pages your AI opens in Chrome or Edge, only in tabs you switch on. Addresses, titles and search words only, never page content.
- **Command palette** (`Ctrl K`), full keyboard control, reduced-motion support, and a high-contrast or light theme.

## Evidence model

Every relation carries a **classification** (where it came from) and a **confidence** (how sure the attribution is). An edge keeps the *weakest* confidence ever observed for it, so aggregation never upgrades certainty.

| | `exact` | `probable` | `ambiguous` / `unknown` |
|---|---|---|---|
| **`provider-reported`** | Claude hook: `Edit src/a.ts` | User-imported artifact | — |
| **`os-observed`** | `claude.exe` started (image identity) | Child of an AI process tree | A file changed, but no process identity |
| **`browser-observed`** | — | Page in a tab you marked for an AI | Watched tab, AI not chosen |
| **`inferred`** | — | Watcher change matched to a provider event within 3 s | — |
| **`fixture`** | Synthetic demo data, always labelled **DEMO** | | |

Edges in the graph are drawn solid for `exact`, dashed for `probable` and dotted for `ambiguous`. Events with no reliable agent link go to the **Unattributed** lane instead of being forced onto an agent.

## Supported agents

<p>
<kbd><img src="docs/assets/brand/claude-code.png" width="16" height="16" alt="" align="center"> Claude Code · hook adapter · verified live</kbd>&nbsp;
<kbd><img src="docs/assets/brand/codex.png" width="16" height="16" alt="" align="center"> Codex · exec --json wrapper · verified live</kbd>&nbsp;
<kbd><img src="docs/assets/brand/antigravity.png" width="16" height="16" alt="" align="center"> Antigravity · OS-level + artifact import · verified live</kbd>&nbsp;
<kbd><img src="docs/assets/brand/gemini-cli.png" width="16" height="16" alt="" align="center"> Gemini CLI · OS-level</kbd>&nbsp;
<kbd><img src="docs/assets/brand/opencode.png" width="16" height="16" alt="" align="center"> OpenCode · OS-level + <a href="adapters/opencode/xray-opencode.mjs">run JSON wrapper</a> · leads and helps in Build</kbd>&nbsp;
<kbd><img src="docs/assets/brand/cursor.png" width="16" height="16" alt="" align="center"> Cursor · OS-level</kbd>&nbsp;
<kbd><img src="docs/assets/brand/ollama.png" width="16" height="16" alt="" align="center"> Ollama · OS-level</kbd>&nbsp;
<kbd><img src="docs/assets/brand/lmstudio.png" width="16" height="16" alt="" align="center"> LM Studio · OS-level</kbd>
</p>

"Verified live" means a real session was watched with this build (see [`scripts/live-demo.ps1`](scripts/live-demo.ps1)). The OS-level entries are detected by executable identity and haven't been verified live yet.

## Quick start

Installers are under [Get it](#get-it).

### Run from source

**Requires:** Windows 10 or 11, or macOS 13+, Node 24+, pnpm 11. For the native helpers on Windows, also the .NET 8 SDK. You can also build the installer yourself with `pnpm --filter @xray/desktop dist`, which writes `apps/desktop/release/X-RAY-<version>-win-x64.exe`.

```powershell
git clone https://github.com/GotchuBruvv/x-ray.git
cd x-ray
pnpm install
pnpm --filter @xray/desktop build
pnpm --filter @xray/desktop start
```

On first launch, choose free models or your own AI plan, then your project folders, and connect accounts if you want. **Try the demo** on Home shows made-up activity, labelled as such.

<details>
<summary><b>Watch three agents at once (reproducible live demo)</b></summary>

```powershell
powershell -ExecutionPolicy Bypass -File scripts/live-demo.ps1
```

The script creates a throwaway project. It launches X-RAY with an isolated profile and the live view on, and installs the observer-only Claude Code hook **in that project only**. It then runs Claude Code, Codex (through the X-RAY wrapper) and Antigravity simultaneously on three small real tasks. You need `claude`, `codex` and `agy` on your PATH and signed in. It uses your subscriptions for three small tasks.
</details>

<details>
<summary><b>Connect Claude Code (hook adapter)</b></summary>

Go to **Settings → Live view, Hutch & folders → Import and Claude Code** and preview the setup. X-RAY shows the exact JSON it will append to `<project>/.claude/settings.local.json`, keeps your existing hooks and writes a backup first. The hook ([`adapters/claude-code/xray-hook.mjs`](adapters/claude-code/xray-hook.mjs)) **fails open**: it never blocks, approves or denies a tool call, makes no remote calls and exits within 1.5 s. Prompt text is never stored; only its length is.
</details>

<details>
<summary><b>Observe Codex runs (exec --json wrapper)</b></summary>

```powershell
node adapters/codex/xray-codex.mjs exec -C <project> "<task>"
```

This wraps the documented `codex exec --json` stream and preserves Codex's own exit code. Agent messages and reasoning items are dropped. Interactive Codex sessions expose no supported event stream, so for those X-RAY falls back to OS-level attribution.
</details>

<details>
<summary><b>Native Windows collector (ETW / poll)</b></summary>

```powershell
dotnet test native/windows-collector
dotnet run --project native/windows-collector/XRay.Collector -- --mode poll --roots C:\path\to\project --duration 10
```

`etw` mode uses an owned kernel session and needs elevation. When not elevated it reports `permission_required` (exit 3). `poll` mode works without admin rights. See [STATUS.md](native/windows-collector/STATUS.md).
</details>

<details>
<summary><b>Mobile companion and website</b></summary>

```powershell
cd apps/mobile; npx expo start                # pair from Phone on the desktop
pnpm --filter ./apps/web dev                  # product website with the 3D hero
```
</details>

## Architecture

```mermaid
flowchart LR
  subgraph Sources
    H[Claude Code hooks] --> B
    C[codex exec --json wrapper] --> B
    F[Workspace file watcher]
    P[AI process & TCP sampler]
    N[Native ETW / poll collector]
    G[git diff --numstat, read-only]
    I[User-imported artifacts]
  end
  B[Loopback bridge<br/>token · rate/size limits] --> V
  F --> V
  P --> V
  N --> V
  G --> V
  I --> V
  V[Validate + redact + scope filter<br/>dedup · correlate] --> S[(SQLite WAL<br/>append-only events)]
  V --> R[Graph reducer<br/>timeline checkpoints]
  S --> R
  R -->|batched IPC 200 ms| UI[Electron renderer<br/>graph · lanes · inspector]
  V -->|E2E encrypted, read-only| M[Mobile companion]
```

```text
apps/desktop          X-RAY's own pages and engine: Home, Build, Usage, accounts (they run inside openbot/)
apps/web              Product website (Vite, React, three.js)
apps/mobile           Expo companion app
apps/extension        Browser extension (Chrome, Edge)
packages/schema       Event envelope (zod), redaction, provider map
packages/graph        Pure reducer, Timeline, projection/layout, lanes, diffs
packages/engine       Store, ingest, collectors, bridge, adapters, export, fixture
packages/mcp-server   Read-only MCP server: an agent can query its own recorded activity
packages/remote       E2E-encrypted pairing + read-only protocol
adapters/             Claude Code hook script, Codex wrapper
native/               .NET ETW / poll collector + xunit tests
docs/                 Architecture, privacy, remote, benchmarks, reviews, screenshots
openbot/              The app itself: X-RAY's fork of OpenBot (own licence, see below)
```

## Privacy and security

- **Local first.** X-RAY sends no telemetry; OpenBot's analytics are switched off. Bots, chats and files stay on your computer. The AI you choose gets what you send it. The bridge listens on `127.0.0.1` with a random token and rejects browser origins.
- **Metadata only is recorded.** The optional "View diff" button reads one file from an authorized folder when you click it, redacts known secret patterns and stores nothing. Recordings contain no prompts, file contents, model output, reasoning, cookies, auth headers, keystrokes, clipboard or screenshots.
- **Redaction at ingest** for `sk-…`, `ghp_…`, JWTs, `Bearer …`, `--token=…`, `*_KEY=…` and query strings. `.env`, SSH keys and credential files are always excluded.
- **Hardened renderer.** Sandboxed renderer with context isolation and a strict CSP; every IPC handler validates its input.
- **Live activity is never saved.** Only imports are, and recordings made by alpha.11 or older: they are kept for 7 days or 500 MB by default, and you can delete them all in Settings.

More detail: [PRIVACY.md](docs/PRIVACY.md) · [SECURITY.md](SECURITY.md) · [REMOTE.md](docs/REMOTE.md)

## Benchmarks

Measured on an i7-13700HX (24 threads, 16 GB RAM) with Node 26. Full method in [BENCHMARKS.md](docs/BENCHMARKS.md).

| Measure | Result |
|---|---|
| Ingest + validate + redact | ~3,060 events/s |
| Sustained 200 ev/s × 10 s | 0 dropped · push→batch p50 80 ms / p95 151 ms |
| Burst 1,000 ev/s × 3 s | 0 dropped · p50 76 ms / p95 153 ms |
| Reducer `applyEvent` | 2.7 µs / event |
| `project()` at 400 visible nodes | p50 0.53 ms |
| `Timeline.stateAt` at 50k events | p50 0.52 ms |
| App frame time, 50k-event replay at 20× | median 6 ms, p95 11 ms |

## Built by three AI models

The project was built overnight by an orchestrated team. **Claude Code** was the orchestrator: it planned the work, built the schema, reducer, engine and the desktop app, and reviewed and integrated everything else. **Codex** built the native .NET collector, the encrypted remote link and mobile app, CI with secret scanning, and the desktop pairing UI. **Antigravity** built the website, wrote the real-data end-to-end tests and benchmarks, and audited the other models' code.

Every worker branch was reviewed by a *different* model before merging. The reviews are in [docs/reviews](docs/reviews). X-RAY recorded the final three-agent session shown above.

## Status and limitations

X-RAY is alpha. Known limits:
- Elevated **ETW** capture is implemented but not yet verified; the default real-data path is the non-admin portable collectors.
- In portable mode, **file reads** are visible only when a provider reports them, since the watcher sees changes but not reads.
- OS-observed processes are grouped **per provider** and linked to provider sessions by launch time. These links are probable or ambiguous, never exact.
- The **mobile app** passes typecheck, its exports and a protocol interop test, but hasn't been tested on a physical device. The Windows installer and the Mac app are **unsigned**.
- On a **Mac** there is no administrator view (bytes per site, site names, files in use), file changes are linked to an agent less often, services can be seen but not changed, and updates are downloaded from the release page.

See [ROADMAP.md](ROADMAP.md) for the next steps and [OVERNIGHT_REPORT.md](OVERNIGHT_REPORT.md) for exactly what was verified and how.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Enable the secret-scan hook with `git config core.hooksPath .githooks`. Fixtures must be synthetic.

## License

Two licences apply, because the app has two parts:

- **`openbot/`**, the app itself, is a changed version of [OpenBot](https://github.com/openbot-hub/openbot), Copyright 2026 Synthetify Labs spółka z ograniczoną odpowiedzialnością, under the [PolyForm Noncommercial License 1.0.0](openbot/LICENSE). You may use, change and share it for noncommercial purposes. For a commercial licence, contact licenses@openbot.run. This also applies to the installer, which contains it.
- **Everything else** in this repository is X-RAY's own code under the [MIT licence](LICENSE), © 2026 X-RAY contributors.

X-RAY is not made or endorsed by OpenBot. What was changed is listed in [openbot/X-RAY-CHANGES.md](openbot/X-RAY-CHANGES.md).

Bundled icons come from [LobeHub Icons](https://github.com/lobehub/lobe-icons) (MIT), [Material Icon Theme](https://github.com/material-extensions/vscode-material-icon-theme) (MIT) and [Lucide](https://lucide.dev) (ISC); see [NOTICE](apps/desktop/src/icons/NOTICE.txt). Product names and logos are trademarks of their owners and are used only to identify the tools X-RAY observes.
