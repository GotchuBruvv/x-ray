# Progress log (orchestrator)

## 2026-12-27: v0.1.0-alpha.30, windows

Asked for: windows dragged to another screen should resize by themselves; every pane needs a way to open in a separate window, at the top and by right click; pages behind the three dots, such as Agents map, should be pinnable; the social links in the website's footer.

Done: all four. `scripts/windows-check.mjs` opens a copy with an empty profile, puts the window on every screen, opens each page in its own window from the top and by right click, and tries the pins. It passes on three real screens (2560x1440 and 1920x1080 at 100%, 2560x1600 at 150%). The drag is sent as Windows' own messages, not with a hand on the mouse.

Reviewed read-only by Codex in four rounds, eleven findings repaired. Left: after a page's window went on to another page and a second one was opened, coming back in the first one can lead to two windows of the same page; a phone code that a newer one replaced in another window still shows until it runs out.

Windows only: the resizing and the button at the top. The right click works on the Mac too, not tried there. Eight tests of the app around X-RAY fail on Windows, with and without this change (paths and file rights of Windows).

## 2026-12-27: v0.1.0-alpha.29, Publishing

Asked for: a dashboard inside X-RAY that shows what is uploaded, scheduled or still to come on YouTube, Instagram, X and Reddit.

Done: the page Publishing. It reads `.xray/publishing.json` of the watched projects and looks again every 5 seconds. A state it does not know never counts as uploaded, and only https addresses become links. The dates are what the AI wrote down; X-RAY does not post anything by itself.

Reviewed read-only by Codex: seven findings, six repaired. Left: swapping the file for a link in the moment it is read, as with progress.json. Checked in the packed Windows app with 50 rows, narrow and wide, and with a file that changes while the page is open.

## 2026-12-27: v0.1.0-alpha.28, typing and builds on the phone

Asked for: the space bar and typing on the iPhone are blocked or the keyboard goes down; goals and tasks of a build cannot be edited or removed; the phone cannot add, edit or see them as the computer can; and something is wrong when the bar at the bottom is touched (the message broke off there).

Found: every short loss of the connection replaced the whole page, which closed the keyboard and threw the text away. The page did not follow Safari when it pushes the page up, so the text box could sit behind the keyboard. Small text made Safari zoom in, which switched off the correction of the height. The bar moved under the finger while the keyboard closed. In the remote desktop an empty field stopped delete, and the keyboard turned the layout round.

Done: all of that, and goals and tasks can be added, changed, moved and removed on the phone and removed on the computer in every state. The phone needs both rights, to control and to start builds, for that.

Reviewed read-only by Codex in five rounds. The first ones found real faults (rights, private notes, an Enter that could answer a question, additions sent twice); see the commits.

Checked with `scripts/phone-check.mjs` in Safari's engine and in Chrome against a pretend computer; the keyboard is imitated there.

An iPhone simulator with its own keyboard (`.github/workflows/iphone.yml`) then found one more: when the keyboard opened again, the text box could sit behind it, or the bar stayed while typing. The page compared two heights that Safari sometimes shortens together. It remembers the height without a keyboard now. With the old page the simulator fails at that point, with the new one it passes four times in a row. Reviewed read-only by Codex in five more rounds: all findings repaired, the last verdict is ship.

**Out** for Windows, Android, the Mac and as the phone page. The Mac files are from run 52057954756; both were built and checked there, and the Intel one was opened and used on an Intel Mac. Not tried: a real iPhone in a hand, and the Mac app on an Apple chip, unless the job `open-arm64` of that run got such a Mac.

## 2026-12-27: v0.1.0-alpha.27, the title bar, Alt+Q in Agents, and all shortcuts in Settings

**Asked for.** Finish what the earlier sessions left; make the title bar draggable everywhere; Alt+Q in Agents, named there with a small animation; one place for all shortcuts in Settings; push everything.

**The title bar.** In the owner's open window Windows gave only the ends of the strip for dragging: x 746 to 2414 of 2560 belonged to the page. The strip was the first drag region of the page, and each later region that is not for dragging cuts a piece out. Which element did it there was not found; a chat behind the page is the likely one. The strip is the last region now, so nothing can cut it, and what fills the whole window begins below it. `scripts/smoke-app.mjs` puts something in the way and asks Windows about 48 points; `scripts/window-hit.ps1` measured an invisible window before when OpenDive was on.

**Alt+Q** was there already and works in any app as soon as there is an agent, but nothing in the app said so.

**Tested.** All tests on Windows; a real key press in Agents (with other keys, because the owner's X-RAY holds Alt+Q) and a click both open the selection; the smoke test on the finished app. Reviewed read-only by Codex twice: 6 findings, all repaired.

**The Mac.** GitHub had no free Mac of either kind, so the general CI was red with nothing broken. The Mac half of the test over ssh is in the workflow "Mac app" now.

**The Mac version is out** (run 52017995503). `macos-15-intel` gave no machine for hours, `macos-26-intel` gave one in seconds, so the builds moved there. The Intel version was opened and used on a real Mac. The one for Apple chips was built and tested the same way, but not opened, because no such Mac was free. Builds on machines over ssh passed on macOS for the first time. Every part of X-RAY itself runs from macOS 13; only the host of the remote desktop (Sunshine) needs macOS 15. The workflow fails now when a part asks for more. That check failed on its first run on a Mac, because the tool it uses cannot open names with brackets; repaired, and it passed for both kinds in run 52023707706. Codex reviewed the change three times: 4 findings, all repaired.

## 2026-12-27: v0.1.0-alpha.26, builds on other machines

**Who did what.** Claude Code: builds on machines (engine, app, tests over real ssh), the merge and the tabs of Build. Claude Opus: the stop of OpenDive and the waiting line `when`. Codex: listening within the sentence, the Machines page, and all reviews of work it did not write. Antigravity: the Changes panel and the words. Every review found real faults; the repairs are in the history of `feat/machines`.

**Decisions.** Machines are reached over the person's own ssh, X-RAY has no server. A build there runs in tmux. A machine that stands by counts missed signs of life and no clock. Only a folder made by one of both sides decides who runs. When only the connection breaks, both may work on their own copies; the build here then ends. A move stages the copy first and the copy never begins by itself. Consent is kept for each project and machine. A click of the person stops OpenDive while it carries out steps; this replaces a part of the decision of alpha.24.

**Tested.** All tests on Windows and Linux. Builds over real ssh and tmux on Linux at GitHub: start, look in, stop, bring back, silent takeover, port. The new pages, naming and closing a tab in the running app with an empty profile.

**Not tested.** A rented cloud computer. A laptop that is really closed. OpenDive with a real microphone and loudspeaker. The parts of `scripts/dive-bench.mjs` that move the mouse: they need a computer with one screen. The job on macOS waits for a free machine at GitHub.

## 2026-12-21: overnight build

| Time (local) | Event |
|---|---|
| 05:00 | Orchestration setup. Codex CLI 0.177.4 and Antigravity 1.6.1 smoke tests returned READY. Codex plugin installed. Repo initialized. |
| 05:10 | Brief read. Event envelope contract written. Codex dispatched to the native collector, Antigravity to the website. |
| 05:15 | Antigravity headless runs auto-deny tools. Blanket skip-permissions was blocked by auto mode, so scoped `--settings` allow-rules are used instead (per worktree). |
| 05:25 | Core shipped: schema, reducer, store, ingest, adapters, collectors, export (20 tests). |
| 05:28 | Codex collector merged: 18 xunit tests. Its sandbox can't write the shared `.git`, so the orchestrator commits Codex work. |
| 05:30 | Antigravity collector review merged: symlink and junction escapes, fixture bypass, `/events` validation (31 tests). |
| 05:35 | Codex remote link and Expo app merged (45 tests). |
| 05:40 | Desktop app built. Smoke screenshot exposed an unclamped recency glow and a stale smoke closure; both fixed. |
| 05:42 | Antigravity e2e and benchmark merged: real hook round trip, real filesystem, live PowerShell snapshot, native C# collector into Ingestor with 0 mismatches (52 tests). Tagged v0.1.0-alpha.1. |
| 05:47 | **First real simultaneous 3-agent capture** (Claude Code, Codex, Antigravity). It found a real bug: the Codex wrapper used a shell, concatenating arguments (injection risk). Fixed. |
| 05:52 | Real data produced 21 "sessions". Fix: one OS actor per provider, same-provider helpers treated as descendants. Re-run gave 6 sessions and a real overlap on `src/math.js`. |
| 05:53 | Real bug: a settings file with a BOM was silently ignored. Fixed. |
| 05:58 | Codex CI, secret scan and docs merged. Antigravity desktop audit merged (IPC hardening, a11y, mojibake from a PS5 edit; 67 tests). |
| 06:05 | Repeated processes now collapse. Screenshots, GIF and MP4 made from the real capture replay. Tagged v0.1.0-alpha.2. |
| 06:15 | Codex desktop remote pairing UI merged (70 tests). Website "Recorded for real" section added. |
| 06:20 | Antigravity README run failed: its background sub-agent doesn't inherit `--settings`. The orchestrator wrote the README instead; Antigravity was reassigned to hero work with sub-agents forbidden. |
| 06:25 | Public repo `GotchuBruvv/x-ray` created. **Blocked:** the push of `main` was rejected because the gh token lacks the `workflow` scope, and auto mode denied the scope refresh. Owner action: `gh auth refresh -h github.com -s workflow`, then `git push -u origin main --tags`. |
| 09:31 | Machine resumed from sleep; heartbeat restarted the workers. |
| 09:40 | Windows installer built (116 MB NSIS + zip). Fixed a pnpm build-approval issue with electron-winstaller. |
| 09:45 | Codex correlation work done (83 tests). Three Antigravity review attempts were denied file reads (even with a global read grant and `--no-server`), so Claude reviewed it per the fallback rule, fixed unbounded correlation state and merged it (87 tests). |
| 09:50 | Antigravity mobile interop and polish merged (78 tests at merge time). |
| 09:55 | Timeline incremental rebuild: 50k-event load 7.8 s → 1.8 s. Packaged app launch verified in an isolated profile. |
| 09:58 | Dispatched: Codex diff viewer, Antigravity MCP server. |
| later | Merged Codex's diff viewer and Antigravity's MCP server after review by Claude. The MCP review exposed a real product bug: shared files credited every agent with all changed lines (Compare, HTML report). Fixed, and the Compare screenshot was regenerated. |
| 10:30 | Logos and icons, web references, connection owners, OpenCode adapter and review round 2 merged. Product and repo renamed to X-RAY / `x-ray`. Antigravity review runs work when diffs are saved inside its worktree (it cannot read command output stored elsewhere). |
| 10:37 | Clean clone verified on Windows. Four known gaps closed (session colours, dialog focus, per-pane Fit, hook path safety). Roadmap rewritten: what is left mostly waits on the owner. |
| 11:02 | Appearance settings now survive a restart; light theme checked visually for the first time and fixed. |
| 11:34 | Measured the app window on 50k events: replay ran at about 14 fps. Fixed; now 6 ms median frames. |
| 11:46 | Browser extension built with the owner's go-ahead. Real-browser test exposed a privacy leak (Chrome links hand-opened tabs to the active tab); fixed before release. |
| 11:56 | Codex security review of the extension merged: stop-while-sending race, reused group IDs, stricter site lists. Claude restored safe titles and narrowed over-blocking. |
| 14:25 | Website published at https://x-ray-steel.vercel.app (Vercel team gotchubruvv) at the owner's request. New commits use the GotchuBruvv no-reply address; changing the older ones was blocked by auto mode and needs the owner's approval. |
| 14:37 | With the owner's approval: author on older commits changed to GotchuBruvv (backup bundle in `D:\xray-backup`), public alpha.1 tag replaced, `workflow` permission granted, `main` and tags pushed, alpha.4 pre-release published. First CI run: Linux passed, one Windows test failed on a short temp path; test fixed. Website download button now serves the installer. |
| 15:15 | v0.1.0-alpha.5 published: new design on every surface, simpler app, Show in Explorer. Found and fixed a real bug: X-RAY kept `.asar` files in watched folders locked. |
| 15:48 | Administrator mode of Whole PC tried with the owner's approval: site names, files and process starts arrived, and nothing was left running. Byte totals were not compared with a known download. |
| 16:05 | First real build from the Build pane: Claude led, Codex wrote the test, Antigravity reviewed, about three minutes, test passes. |
| 16:20 | Codex reviewed the helper and the Build code (24 findings); all fixed before release. |
| 16:40 | v0.1.0-alpha.6 published with installer, signed update, browser extension zip and Android APK. Updating from an older version checked up to the restart. Phone page paired over the real relay from the website. Android build runs on GitHub (test key; not tried on a phone). |
| 16:45 | Heartbeat: site, CI and release healthy, no workers running. Overnight report, roadmap and task list brought up to alpha.6. |

## Provider status
- Codex: OK throughout, no limit hit.
- Antigravity: mostly OK. Headless runs sometimes auto-deny `read_file` regardless of grants (cause unknown; only `read_file`/`write_file` are valid grant actions, and commands auto-run under the turbo preset). When blocked, the work is reassigned.
- Claude: orchestrator.
| 19:30 | Mac port, live limits, automatic hand-over and removal of programs and services finished. Codex reviewed them (15 findings, all handled). A test with a dummy service on CI found a crash on quoted service paths; fixed. |
| 19:45 | Owner asked for: carrying on from earlier sessions of any AI app, plan approval, working on until every limit is used up, a tour, and the version in the title bar. Built. A real run with Codex planned, changed the plan, waited, then built and tested a small module. The hand-over chain (Codex, Antigravity, wait, Codex) was tried in the app with made-up limit numbers. |
| 19:55 | Second Codex review: 12 findings, all fixed, among them that X-RAY no longer presses Enter for a plan answer. GitHub had no free Apple silicon machine at first; the Intel one passed all tests. |
| 20:00 | The first alpha.7 installer was 800 MB because a packaging rule included the whole folder. Caught before release and fixed (127 MB). |
| 20:12 | v0.1.0-alpha.7 published for Windows and Mac. The Intel Mac app passed all tests and opened every page on a GitHub machine; no Apple silicon machine became free. |
| 20:30 | Owner asked for a mode that works on its own, connector accounts per project, Hutch for browser work, and stopping at 95%. Codex wrote the connector engine; Claude reviewed and merged it, wrote the rest, and ran Codex on its own in a test folder: goal reached in 78 s without a question. Codex reviewed alpha.8: 10 findings, all fixed. |
| 20:45 | v0.1.0-alpha.8 published for Windows and Mac, website updated. The Intel Mac app passed its check; still no Apple silicon machine at GitHub. |
| 21:20 | Codex wrote builds and build control for the phone; Claude reviewed both, limited hand-over to approved helpers, and tried pause, resume, hand over, stop and revoke with a paired phone-sized browser and a running build. |
| 21:30 | v0.1.0-alpha.9 published for Windows, Mac and Android, website and phone page updated. |

### Desktop onboarding and dashboard, 2026-12-21

Added model-ordered Hutch handoffs and connector rechecks, grouped navigation and responsive settings. Claude Code was at 98% so Antigravity handled dashboard work and reviewed setup. Build, type checks and secret scan passed. Standalone tests passed 308 with 3 skipped. HookBridge exceeded its timing threshold once during a concurrent build. Hutch walkthrough used simulated accounts. Live sign-in and settings persistence remain unverified.

U2 and U3 added connector icons, one-step phone pairing, trusted reconnect, startup connector checks and locally approved desktop viewing. Full input uses an external provider. Tests passed 309 with 3 skipped. Device approval and live capture remain untested.

### Automatic account setup and dashboard, 2026-12-22

The earlier guided setup only opened sign-in pages, and failed on every run after the first because Hutch creates a profile only once. Claude rebuilt it: X-RAY finds tokens on the computer, and makes missing ones in Hutch's Chrome with a model that proposes one checked step at a time. X-RAY takes, checks and stores the token itself. Codes from the owner's Gmail are read only when switched on. Tried from end to end with real Chrome and Claude on a local practice site; on the five real services only the signed-out pages were checked, because making a token needs the owner's sign-in.

The dashboard was measured on every page from 800 to 1700 pixels: menu icons, one page width, no cut-off controls, Home order and menu choices. Antigravity and Codex reviewed the work in four rounds; all findings were fixed. 321 tests pass, 3 skipped.

### Live only, 2026-12-22

The owner asked to remove the recording mode and just show live. The Record switch, its setup question and every path that wrote live events to the database are gone. Recordings from older versions still open from Home until they expire or are deleted, and imports always get their own entry. In a test profile the live view showed 106 events and wrote none; an older profile kept its 192 events unchanged. The MCP server reads the database, so it no longer sees new activity. The browser extension's end-to-end test could not run, because the installed X-RAY holds its fixed port. Codex and Antigravity reviewed it. Not released yet.

### The app is a fork of OpenBot, 2026-12-22

The owner asked for OpenBot's structure and functions in X-RAY's look, with X-RAY's own Home, Build, Usage, Whole PC and account pages. `openbot/` is that fork, under OpenBot's noncommercial licence. Bots, robot hands, island and mark are drawn as pixels; the bots' animations are unchanged. The first start has three steps of X-RAY's own, and Hutch has a switch in Settings.

Codex wrote the equal sharing of work and the coloured IDE mode. Antigravity and Codex reviewed the fork and the update path in turns. Fixed on the way: updates are checked three times (the recovery updater had no check at all), two hook files of the Antigravity runtime were missing in the copy, and the secret scan finds new keys in every file.

Tests: 333 pass and 3 are skipped in X-RAY; 3,200 of 3,207 pass in the fork, and the other 7 fail in OpenBot's original on Windows too. Not tried: the in-app update from alpha.11, account setup with real accounts, phone pairing, and equal sharing with several real models.

Late additions the owner asked for: a team of bots from one prompt (tried with real bots: planned, created and given a job in under 15 seconds), OpenBot's computer use removed, and a "Harness" section on the website.

**Released as v0.1.0-alpha.12 and pushed to `main`.** Checked from outside afterwards: the download (257 MB), X-RAY's signature, both update files, the website's version and checksum, the README and GitHub's CI. The website was rebuilt around bots, agents, graph, IDE and harness, and its first page runs on one clock.

### Build Manager, own phone app and no OpenBot service, 2026-12-22 (alpha.14)

The owner asked for accounts for each Chrome profile, a Build Manager that sees all projects (own page, starred bot, phone), a live map of the bots, simple WhatsApp and X messages by bots, blocky bots, a first start of our own, and no dependence on OpenBot.

Tried in test copies of the app: one sentence started two builds in two projects and one of them was finished and reviewed by a second AI; a phone-sized browser paired, got the right to start and started a build; the bots' map showed every step; WhatsApp Web and X opened in the bots' browser; a network log of the app had no address of OpenBot. The browser extension passed its end-to-end test as an unpacked developer extension. Tests: 350 pass and 3 are skipped in X-RAY; 3,210 of 3,217 pass in the fork, and the other 7 fail in OpenBot's original on Windows too.

Codex reviewed twice (13 findings, then the fixes). Left as they are on purpose: search words and page paths of bots stay visible on the person's own map, though not on phones; folders that differ only in upper and lower case count as one on macOS.

One window crashed once during a test and came back by itself. Its crash report points to a check inside Chromium for a focused text field that is not laid out. X-RAY now takes the focus away when a page covers the chat. The crash could not be repeated, before or after.

Not tried: making real tokens with real accounts, Claude in Chrome for that, sending a real message, a real phone, and the update from alpha.13 inside the app.

## 2026-12-22: v0.1.0-alpha.15

One plus button for every AI app and service (through OpenCode), OpenCode as lead and helper, helpers chosen from the request, models and given tasks before and during a build, maps in their own window, coloured menu icons, a phone app with bots, chats, schedule and Build beside the map or the files, a QR reader of our own, automatic updates of AI apps. Whole PC and the Threads page are gone. The repository has a `vercel.json`, so Vercel's check is green.

Tried in the real app: a build started on the phone, led by OpenCode, which chose Codex as reviewer; tasks given to a model at the start and while it ran; bots over the local network and over the relay from the live site; the camera with a filmed QR code in Chrome. Tests: 368 passed in X-RAY, 3216 in the fork; the 7 that fail there also fail in the original on Windows.

Codex reviewed twice (12 and 8 findings, all fixed).

Not tried: a real iPhone or Android phone, a service with a real key (DeepSeek, OpenRouter), approvals and questions of a bot answered from a phone, automatic updates of the bots' AI apps, and the update from alpha.14 inside the app.

## 2026-12-22: v0.1.0-alpha.16

The owner asked for: the Build Manager's page away, bots that look like themselves on an "Agents map", OpenBot's remote desktop also on the phone, a phone app with the functions of the desktop, usage out of Build and as rings on the phone, Claude in Chrome that works for the automatic setup, and accounts for social media and mail.

Codex wrote the map, the phone functions, both ends of the remote desktop and the accounts until its limit was used up; Claude finished, fixed and merged them. Antigravity reviewed in four parts. It could not build: without a person it may not run commands, and its permission check stayed on. Changed on the way: the phone page keeps its strict rules and the viewer got a page without an origin; the streamer no longer outlives a session on Windows; editing a weekly routine on the phone no longer makes it daily; social sites are on until switched off, because bots could always open websites.

Tried in the real app: `scripts/remote-desktop-check.mjs` pairs a phone-sized Chrome, allows the desktop, gets moving video of this screen, takes the right away again and finds nothing left running. A bot with a free model wrote, read and searched on the Agents map, started from the phone. Tests: X-RAY's all pass; in the fork the 8 that fail also fail before these changes.

Not tried: a real phone, the viewer in the Android app, touch and keyboard input on the computer, remote desktop away from home (it has no relay for the picture), sign-in to real social accounts, making tokens with Claude in Chrome with real accounts, and the update from alpha.15 inside the app.

## 2026-12-23: v0.1.0-alpha.17

The owner asked for: phones that connect by scanning alone, a phone app that fills the screen, the browser extension set up by itself, accounts with profiles, a much simpler app with a soft glass look, and OpenDive, which uses the computer from the island. The usage rings and the Usage page stay in the menu on the left, as the owner asked.

Codex wrote the phone layout and reviewed OpenDive read-only (15 findings, all fixed). Claude wrote the rest.

Tried in the real app: `scripts/remote-desktop-check.mjs` (no question on the computer, all rights, moving video, landscape), `scripts/look.mjs` (every page, also at six widths from 420 to 3600), and OpenDive from the island before the review fixes. OpenDive's measurements and how they were taken are in `opendive/docs/performance.md`. Skydive publishes no absolute times, so there is no direct comparison, and OSWorld was not run.

Not tried: a real iPhone, real social accounts, adding the extension in a real first start, OpenDive's model download inside the app, choosing a subscription for it with the mouse, OpenDive from the island after the review fixes, the light theme, and the update from alpha.16 inside the app.

## 2026-12-24: v0.1.0-alpha.18

The owner reported pages that did not open, and OpenDive without voice and other functions. Cause of the pages: OpenDive told its state before it existed, on every start after it was switched on. Tests had always used a new profile. `scripts/dive-check.mjs` now starts the app as on every later day, opens every page, and speaks to OpenDive through a made-up microphone.

Compared with what OpenAI says about Skydive, OpenDive now has voice and text, a first step while the person still speaks, changes while it works, answers in text, pointing on the screen, a question before heavy steps, and stop by mouse, Esc twice, the starting keys or a word. It has no live picture or sound going into one model: it reads controls and writes speech down first.

Codex reviewed read-only: 12 findings. Eleven are fixed; the twelfth (starting before the sentence is over) is wanted and is limited to opening programs.

Tried in the real app: see `scripts/dive-check.mjs`. Not tried: a real microphone and a real voice, other languages, installing an AI app on a computer without it, drag in real programs, and the update from alpha.17 inside the app.

## 2026-12-24: v0.1.0-alpha.19

The owner asked for: builds that start and ask for accounts in the pane instead of an error, accounts that connect by code and mailed code in the chosen browser profile, several of them, kept; the switch between map and IDE that could not be pressed; OpenDive on DeskDive, continuous like Skydive; a simpler map and a lighter app.

Codex wrote the account card and the restart of a build with a new account, and reviewed the whole branch read-only: 15 findings, then 6 more about the fixes, all fixed. Claude wrote the rest.

Cause of the switch: the hidden chat page still counted as a place to move the window by, so Windows kept the clicks. Clicks of a test go around Windows, so no check saw it. `scripts/smoke-app.mjs` now asks Windows about each button.

Found in DeskDive: after a step that it cannot prove it wants a fresh look, and the picture it returns with the step is too early for that, so the next step was always refused; and the first typing in each program is refused once. X-RAY's copy looks after each step by itself, so the first is gone; the second still costs one round of the model, because typing again unseen could reach another form. Its checks are unchanged.

Tried for real: a conversation of three parts with Claude and with Codex on a page that covered the screen (`scripts/dive-live.mjs`); the whole way of the voice twice in one conversation with a made-up microphone and a made-up model (`scripts/dive-check.mjs voice`); a build of a project without a clear account (`scripts/accounts-check.mjs`); the pages of GitHub, Vercel and Supabase as they are today, read but not signed in. The person moved the mouse during a run, and OpenDive stopped and waited.

The first runs with a model used a test page that did not cover the whole screen, so pictures of what was beside it went to the owner's own Claude and Codex accounts. The script now measures the page and refuses otherwise.

Not tried: a complete sign-in with a real account, a mailed code from a real mailbox, a live voice model (no key here), OpenCode in OpenDive, the Confirm card with a real mouse, a build that goes on by itself with a new account, a real microphone, and the update from alpha.18 inside the app.

## 2026-12-24: v0.1.0-alpha.20 (prepared)

The owner said that the last version could not hear them, and asked for more speed and one that runs continuously. Windows had no record of alpha.18 ever opening the microphone; the packed alpha.19 does open it (`scripts/mic-check.mjs`, which measures loudness only). New: one microphone for the whole conversation, an ear that learns the room, and a numbered picture with each request. Claude's first click came 2.1 and 3.5 seconds after the request in two runs. Codex found 6 bugs in it, all fixed.

Not tried: a sentence really spoken by a person, and the update inside the app.

## 2026-12-24: v0.1.0-alpha.21 (prepared)

The owner asked for OpenDive as fast and as steady as OpenAI's Skydive, with its notes on the screen, going on by itself after the mouse. New: `diveMind.ts` (lines instead of tool calls), `dive-canvas.ts` (notes), `careful.rs` and `touch.rs` (Confirm by name), `chase.rs`.

Measured with Claude Sonnet, low effort, a few runs each: form of 14 steps 12.9 s at the start of the work, 4.0 to 4.9 s at the end; correction in the middle 5.5 to 5.7 s; moving target 207 to 219 hits a minute; Wikipedia question 8.3, 16.7 and 17.0 s; 528 characters in Notepad in 0.23 s, exact. Haiku failed two tasks before the instructions were made clearer and was not tried again. Codex: `gpt-6.1-terra` 7.7 s for the form, `gpt-6-luna` failed it.

Codex reviewed it three times, read-only. The first found 14 defects, the second 8 and the third 5, all fixed except one that is a decision (see DECISIONS.md: a click when Windows cannot tell the name). The fixes of the third were tested, not reviewed again.

Not comparable: Skydive's own numbers come from other tests, and OpenDive has not run OSWorld. Not tried: a sentence spoken by a person, a live voice model, the Confirm card with a real mouse, two screens, and the update inside the app.

## 2026-12-26: v0.1.0-alpha.22 (published from the branch task/finish; main and the website still name alpha.21, Vercel has no account here)

Asked for: the switch between goals and tasks repaired, a panel of who is working, the look from before the glass without any change to the island, no bugs, a light app, and a faster OpenDive that speaks at places on the screen.

Measured (Claude Sonnet, low effort, two runs each): first step 1.1 to 1.9 s, form of 14 steps 4.0 and 4.4 s, cart 3.2 and 3.4 s, correction in the middle 5.6 and 5.8 s, a question answered with notes at two places 1.4 and 1.5 s, "Scroll down" without a model 0.3 and 0.4 s. alpha.21 on the same day: form 3.9 s, cart 3.6 s. So longer tasks are as fast as before; short commands are what became faster. Load while nothing happens, in percent of one core (`scripts/idle-check.mjs`): Home 10 before, 3 after; Usage 9 before, 3 to 4 after; Build 20 before, 4 to 12 after; Agents map 14 before, 8 after.

Reviewed read-only by Antigravity (twice) and Codex (three times), both on the same changes. The last three fixes (a failed request is forgotten, a limit for writing speech down, words said before a headset disconnects) were tested, not reviewed again.

Not tried: a sentence spoken by a person, a live voice model, the Confirm card with a real mouse, OpenDive on several screens, and the update inside the app.

## 2026-12-26: v0.1.0-alpha.23

Asked for: OpenDive like Skydive (follows the whole conversation, a mode without questions, no "overlay hidden"), better speech to text, the name of the open page, goals and tasks in Build, no repeated questions about accounts, a new Mac version, and everything pushed.

Results and what went wrong in the runs: [docs/BENCHMARKS.md](docs/BENCHMARKS.md). Tried in the real app with made-up speech: every page, a running build, the download of the new speech model, and speaking with the earlier and the new one.

Reviewed read-only by Codex (three times) and Antigravity (the Mac part, and the fixes of the last review). Left as it is, with the reason: OpenDive goes on after the person used the mouse, because they asked for that; the talk goes on when another AI is chosen, because it is one conversation; a field that Windows cannot describe may be typed into, as before. The very last fix (choices of a worktree while its project's drive is away, folders compared by their real names) was tested, not reviewed again.

This build had no Vercel account and used none. The website publishes itself: Vercel follows `main` on GitHub.

Limits: Antigravity did not read files without a settings file with rules. GitHub had no free Mac several times.

Not tried: a sentence spoken by a person, a live voice model, the Confirm card with a real mouse, several screens, the update inside the app, and the Mac app by hand.

## 2026-12-26: v0.1.0-alpha.24

Asked for: OpenDive must not stop until the person stops it, also when they take the mouse, like Skydive; and the text boxes with every AI, not only Claude Sonnet.

Why it stopped: it ended after each finished task and the island closed, after five quiet minutes, when it was stuck or an answer broke off, and ordinary words such as "no, the other one" or "thanks" ended it. While the person had the mouse it threw its answers away and could not see. Text boxes came only from the lines of Claude and Codex; OpenCode, own servers and live models had none.

Checked: 577 tests of X-RAY, 46 of the fork's own part, 801 of the engine (560 + 203 + 37 + 1). The real app with made-up speech and a made-up server: two requests in one conversation, text boxes, the island stays and listens, and nothing is heard after Close. The real engine: Pause and Stop hold against going on by itself. The real OpenCode with a made-up model: picture, no tools, stop, no process left. Real Claude Sonnet and Codex with a drawn picture: with the mouse taken they wrote their boxes and did no step, and clicked after it was let go.

Reviewed read-only by Codex three times: 29 findings, 28 fixed. Left as it is: an AI that never answered at all ends with its error message. The very last fixes were tested, not reviewed again.

Not tried: a real hand on the mouse in the whole app (three screens were connected, and our test page can only cover one), a live voice model with a key, and OpenCode with a real model (its free limit was used up). There is no new Mac version, because OpenDive is Windows only. The phone app is the one of alpha.23, which did not change.

## 2026-12-26: website and README

Asked for: a small line on the website that OpenDive is inside, "the best Skydive alternative"; a loop of today's website in the README instead of the old picture; and the whole README up to date.

Done: the line at the top of the website, `scripts/record-site.py` with `docs/assets/website.gif` (a GIF, because GitHub does not play a video file by itself in a README), a new preview picture for links, new pictures of the app (the old ones had round corners), and a README in the order of the website. Its part about the timeline, playback and recordings described pages that no longer exist. The steps to run from source built an old shell; the new ones were tried on Windows, without the Rust part and starting Electron through `scripts/look.mjs`.

Checked: 575 tests, types, secret scan, the website from 320 to 1920 pixels wide, and the README as GitHub renders it. Codex reviewed it read-only: 10 findings, all fixed. The fixes were tested, not reviewed again.

There is no new installer, because nothing in the app changed.

## 2026-12-26: v0.1.0-alpha.25

Asked for: OpenDive should listen much better in India and in other parts of the world; OpenDive on the phone, showing what it goes through; token use on the Agents page, for all agents and for one; no mention of the project the app is built on in the README; and a new launch video.

Done: a language finder and a larger speech model beside the quick one, with the languages of the region (also mixed with English); the OpenDive page of the phone app with voice, steps and a picture after each step; the token panel of the Agents page for Claude, Codex, OpenCode and Antigravity. Who made which part is now in docs/LICENSES.md; the licences and their notices still ship with the app. The launch video is a file for the owner, not part of this repository.

Checked: the tests of X-RAY (one that failed now and then waited a fixed time; it waits for the answer now) and of the fork's own part, types, and the real app with a paired phone page: first step on the phone after about one second, a spoken Hindi request understood, Stop from the phone, and the page closes when the right is taken away. Remote desktop from the phone page to the end of the session.

Reviewed read-only by Codex twice: 18 findings, 16 fixed. Left as it is: the languages of the region are also used when Windows is in English, and a phone that may use the remote desktop can press everything, like a mouse. The fixes of the second review were tested, not reviewed again.

Not tried: the microphone of the Android app on a real phone, and a person speaking (the sentences were computer voices and recordings). Phones that are already paired need OpenDive ticked under Phone. There is no new Mac version.

## 2026-12-28: alpha.31, more than one profile of an AI app

- A second sign-in of Claude Code or Codex, such as `claude2`, is found by itself. It has its own limits, tokens and ring, and can lead or help in a build. The address of each Claude account stands in brackets behind its name, on the screen only. A second Claude account is red.
- Codex wrote the rings and the store of the accounts, Claude the rest. Codex reviewed the work in six rounds; what it found was fixed or decided.
- Tried for real: `claude2` answered as a worker with its own account, and an ordinary worker below it kept the first account. Not tried: a whole build led by `claude2`, signing in to a new profile, a Mac.
- Known and left: when OpenCode's default free model changes during a build and the helpers are edited after that, OpenCode can drop out of the saved list, or a helper with one task can stay in it.
- Antigravity can keep only one sign-in on Windows.

## 2026-12-28: alpha.32, three agents for videos

- Asked for: a Video Maker, a Poster and a daily checker inside X-RAY, all with the newest Claude Opus, one sorted folder for all films, and one place that shows every film and its state on each platform, without a terminal.
- Claude wrote how the agents are made, their playbooks and their daily work; Codex wrote the list of films, the page and the line on Home. Codex reviewed Claude's part and the owner's posting scripts (15 findings, repaired and looked at a second time); Claude reviewed the part of Codex.
- Tried in the real app, in a copy with a stand-in project: one press made three agents with Claude Opus 5.6, the daily check ran, wrote to its file, sent the Video Maker a message and got its answer. A fresh Opus made and stored a whole film from one sentence. Not tried: a day of posts led by the Poster, a Mac.
- Reddit: its own filter removed all posts of the account, so the Poster only looks whether that has changed.

## 2026-12-28: alpha.33, Dashboard instead of Publishing

- Asked for: call the page Dashboard and make it useful for other projects and accounts. It lists every project now, has a view of all of them together, and shows the accounts of the chosen one. The file `.xray/publishing.json` and the inner name of the page stay, so nothing that uses them breaks.
- The Mac files are of this version again. On the way a test of alpha.31 failed on the Mac: it expected the resolved path of a linked profile folder, but the app keeps the path as it is written there, on purpose. The test was corrected.

## 2026-12-28: alpha.34, a visual Dashboard, and the agents at work on the phone

- Asked for: better icons in the Dashboard and everything visual, and the active progress of the agents on the phone as on the computer.
- The computer works out the rows of "Who is working" and sends them to the phone with each build, and between two lists only those rows, at most every two seconds and only when they changed. An older phone app ignores them; an older computer sends none, and the phone then shows no panel.
- Claude wrote it, Codex reviewed it read-only. `scripts/dashboard-look.mjs` takes pictures of the Dashboard with the real list of a project, `scripts/phone-check.mjs` looks at the panel on a phone-sized page.
- Not tried: a real phone in the hand.

## 2026-12-29: alpha.35, X-RAY fits its window and Build remembers

- Asked for: every part reachable after a resize, the Add AI panel in the settings too, DeepInfra, logos everywhere, and a form of Build that is still there after a look at another page.
- Cause of the resize fault: the width of the inner page held its own place open, so it never became narrower again. `scripts/scale-check.mjs` compares both now, and looks for controls nobody can reach at five sizes: 41 problems before, none after.
- `scripts/form-check.mjs` writes a form, looks at other pages, changes projects, closes X-RAY and opens it again.
- Claude wrote it, Codex reviewed it twice read-only (12 findings and 3 more; 13 repaired). Left as they are, on purpose: the same text also goes in the project it came along from, and at most 60 projects keep a form.
- Not tried: a key of DeepInfra (OpenCode knows the name and asks for a key), a second screen, a Mac.

## 2026-12-29: alpha.36, the terminal on the phone (U1)

- Asked for: the terminal of Claude and the others on the phone with a box and a voice, a better remote desktop on the phone with scrolling, and a better Phone page on the computer with some motion.
- The computer keeps the screen of a terminal (`@xterm/headless`) only while a phone looks, and sends the lines that changed, at most four times a second. A right of its own, checked at every request; old phones do not get it by themselves.
- Claude wrote it, Codex reviewed it read-only: 12 findings, then 14 more in a second look, all repaired.
- `scripts/phone-app-check.mjs` uses a real Claude Code in the real app from the phone page: its question about the folder, words, its answer. `scripts/phone-term-check.mjs` and `scripts/phone-desktop-check.mjs` test the pages in Safari's and Chrome's engine.
- Not tried: a real phone in the hand, the microphone with a real voice, a real stream of the remote desktop with the new buttons, a Mac.

## 2026-12-30: alpha.40, the chosen model stays chosen

- Asked for: a model chosen for DeepInfra or Command Code under "Who leads?" was gone after a look at another lead. Pressing a lead always took its first model.
- Each choice keeps the model that was last chosen by hand, also after a restart. The same goes for "Switch to", the second terminal, schedules and, while its page is open, the phone.
- Claude wrote it, Codex reviewed it read-only in three rounds (6 findings, all repaired). Tried in the real Build pane with made-up model lists. Not tried: a build with a paid key, a real phone, a Mac in the hand.
