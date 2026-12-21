# X-RAY overnight development report: 2026-12-21

**Machine:** Windows 11 Home 10.0.26300, i7-13700HX (24 threads), 16 GB RAM. Node 26.8.1, pnpm 11.22, Electron 45.8.2 (Node 24.24), a user-local .NET 8 SDK (for the collector).
**Team:** Claude Code (orchestrator) + Codex CLI 0.177.4 + Google Antigravity CLI 1.6.1. Each model's commits carry co-author trailers.

## TL;DR
- **Runnable desktop app.** A live graph, a 1–20× flight recorder, split live and history panes, an inspector, files, network, compare, integrations, hardware and settings views, tray and startup, export, and an encrypted mobile link.
- **Real telemetry, verified with real agents.** Claude Code, Codex and Antigravity ran simultaneously on one project. X-RAY recorded 1,072 events from provider hooks, the Codex JSON stream, and OS process, TCP, file and resource sources, and **detected a real write overlap** (Claude Code and Codex both wrote `src/math.js`). The screenshots, GIF and MP4 in `docs/screenshots/real-*` come from that recording. You can reproduce it with `scripts/live-demo.ps1`.
- **Tests:** 192 passing (vitest, 21 files) plus 18 xunit tests (native collector). The e2e suite runs real processes, a real filesystem, live PowerShell snapshots and the real C# collector.
- **GitHub:** public repo `GotchuBruvv/x-ray` created. Only tag `v0.1.0-alpha.1` is pushed. **The `main` push was rejected** because the gh token lacks the `workflow` scope, and auto mode denied refreshing it. One owner action is needed (see below).

## Launch
```powershell
cd D:\GotchuBruvv
pnpm install
pnpm --filter @xray/desktop build
pnpm --filter @xray/desktop start                      # desktop app (first run: choose roots, or "Explore the demo first")
powershell -ExecutionPolicy Bypass -File scripts/live-demo.ps1   # real 3-agent demo (uses your subscriptions for 3 small tasks)
pnpm test                                              # vitest
dotnet test native/windows-collector                   # needs the .NET 8 SDK (user-local copy at D:\xray-tools\dotnet)
pnpm --filter ./apps/web dev                           # website
cd apps/mobile; npx expo start                         # mobile companion
```

## Tests actually executed (last full run)
| Suite | Result | Notes |
|---|---|---|
| `npx vitest run` (root) | **287 passed**, 3 for Macs only skipped on Windows | core, review, e2e (real data), desktop playback, remote, remote-desktop, importer, correlation, mobile-protocol, secret-scan |
| `dotnet test native/windows-collector` | **18 / 18 passed** (Codex run; re-run by Antigravity's e2e via Release build) | poll integration: process, file, loopback IPv4/IPv6; ETW non-elevated → `permission_required` |
| `tsc --noEmit` (root, all packages + desktop) | pass | |
| `pnpm --filter @xray/desktop build` | pass | |
| `pnpm --filter ./apps/web build` | pass (bundle-size warning only) | |
| Mobile `tsc`, `expo export` web + android | pass (Codex) | no device test |
| `node scripts/secret-scan.mjs --all` | 0 findings | also a personal-data grep: none |
| Desktop smoke (`apps/desktop/scripts/smoke.mjs`) | pass + screenshot | |
| Real 3-agent live capture | pass | Claude hook events (session, 8 tool starts, file read/write), Codex thread + commands + file changes + usage, OS process trees, TCP and CPU for all three |

## Acceptance criteria (brief §9)
| Requirement | Status | Evidence |
|---|---|---|
| Desktop works | ✅ | smoke test + screenshots; launch from a clean checkout as above |
| Multiple agents | ✅ fixture **and real** | fixture: 3 sessions + unattributed + gap + unknown model; real: `real-graph.png`, lanes per session |
| Real data path | ✅ | helper process → collector → reducer → inspector (e2e tests), and the real capture |
| File visibility | ✅ partial | create/write/rename/delete observed (watcher + native poll); **reads only via provider reports** (labelled); ETW reads unverified |
| Network visibility | ✅ partial | loopback + real TCP per process (sampled); no payloads; hostnames not resolved |
| Evidence/source confidence | ✅ | Unattributed lane; weakest-confidence edges; filters |
| Provider integration | ✅ | Claude Code hook and Codex `exec --json` verified with real sessions; Antigravity OS-level + artifact import |
| Internet searches and plans | ✅ conditional | only when a provider reports them (parsers tested); none invented |
| Repo changes | ✅ | read-only `git diff --numstat` summaries; exact line counts from Edit/Write/diff |
| Startup and tray | ✅ toggle / ⚠ verification | tray works; per-user `openAtLogin` is registered **only in packaged builds**, so in this dev build startup was **not enabled or verified** |
| Replay | ✅ | `stateAt(t)` == `reduce(events ≤ t)` tested at random times on 20k events |
| Export and privacy | ✅ | JSON/HTML with preview; public-demo sanitizer tested (no paths, sessions or hosts; no `<script>`) |
| GitHub/versioning | ✅ | `main` and tags `v0.1.0-alpha.1` to `v0.1.0-alpha.9` are on GitHub under GotchuBruvv; alpha.7 has the Windows installer and zip, the Mac apps, the browser extension and the Android APK |

## Additional requirements
- **Deep activity visibility:** tool calls, subprocesses, connections, file ops, temp-file churn (`math.js.tmp.*` seen in the real capture), plans, searches and web fetches (when reported), usage (reported), and resource samples. Observed and inferred items are distinguished everywhere.
- **Real-time and historical simulation:** live follow, 1/2/3/4/5/10/20× replay, pause, step, scrub, gap markers, split live and history panes, and comparisons across sessions, timestamps and recordings. Deterministic reconstruction, not screen recordings.
- **Event inspector:** every node, edge and timeline mark is clickable and shows files, commands, processes, URLs (reported), timestamps, results, resources and evidence.
- **Phone:** the page opens in the phone's browser from a QR code, on the same Wi-Fi or over the internet through a relay that only sees encrypted messages. Pairing needs approval on the computer, and the phone can only look. Paired over the real relay in a phone-sized browser. **Neither the page nor the Android APK has been tried on a real phone.**
- **UI:** an original graphite design system with a canvas graph, event-driven pulses, reduced-motion and high-contrast modes, and a keyboard command palette. The website has a 3D hero and a real-capture section.

## Real bugs found by running it for real
1. The Codex wrapper used `shell: true`, so prompts broke and there was an injection risk. Fixed.
2. Each helper `claude.exe`/`codex.exe` became its own session (21 sessions). Fixed: one OS actor per provider, with same-provider children as descendants.
3. A settings file with a BOM silently reset X-RAY to first-run (failing safe, with capture off). Fixed.
4. An unclamped recency glow flooded the canvas when the playhead was behind node times. Fixed.
5. ~200 process nodes from the orchestrator's own shells. Fixed by collapsing repeated processes per actor.
6. PowerShell 5 edits corrupted UTF-8 glyphs (caught by Antigravity's review). Fixed.

## Since the first report (morning)
- **Windows installer**: `pnpm --filter @xray/desktop dist` produces `release/X-RAY-<ver>-win-x64.exe` (NSIS, per-user, unsigned) and a portable zip. The packaged app was launch-verified in an isolated profile (window, SQLite store, bridge).
- **Correlation accuracy**: late provider events now re-attribute earlier watcher changes, and OS process trees are linked to provider sessions as probable, or ambiguous when there are several candidates.
- **Performance**: 50k-event timeline load went from 7.8 s to 1.8 s.
- **Mobile**: a protocol interop test proves the phone's protocol code pairs with the real desktop server.

## Since then
- **Web references:** searches, results, opened pages and the question asked, with titles and descriptions, plus who runs the network behind each connection. Verified with real Claude Code and Codex web sessions. Claude Code's page-fetch tool was checked against a recorded real payload, not in the final live run.
- **Real logos and icons** in the desktop app, website, README and mobile app. Mobile was checked by typecheck and web export only.
- **OpenCode adapter** for 1.x and 2.x. Checked against the source of both, not with a live session.
- **Fixed:** agents were credited with each other's changed lines on shared files (alpha.1 to alpha.3).
- **View diff**, a read-only **MCP server**, and a second cross-model review.
- The product is named **X-RAY**, and the repository is `x-ray`.

- **Clean clone check:** a fresh clone installs from the lockfile, typechecks, passes the tests and builds on Windows. CI also passes on Linux; its first Windows run failed on one test that assumed a long temp path (test fixed, app unaffected).
- **Browser extension:** opt-in, for Chrome and Edge. Tested end to end with the real app in a separate Chromium, and security-reviewed by Codex. The browser's permission prompt and Edge are untested.
- **Build:** Claude Code, Codex or Antigravity leads and the others help, in a real terminal beside the map, with goals, tasks and progress. One real build finished in about three minutes: Claude led, Codex wrote the test, Antigravity reviewed, and the test passes.
- **New in alpha.9:** builds on the phone, and control of them from a phone the owner allows. Checked: 287 tests and the whole chain with a paired phone-sized browser and a running build. **Not checked:** a real phone, and control over the internet relay.
- **New in alpha.8:** builds that work on their own, connector accounts for five services, accounts for builds that may push and deploy, and Hutch as a browser for builds. Checked: 271 tests, a real run with Codex on its own, restarts of a lead that quits, detection of the real GitHub and Vercel accounts on this computer, the packaged app. **Not checked:** Hutch itself (never installed or started here), a real push or deploy by a build, tokens for Cloudflare, Supabase and Hostinger against the real services, a second Vercel sign-in, and Claude Code or Antigravity leading on their own.
- **New in alpha.7:** carrying on from earlier AI sessions, plan approval, live limits, automatic hand-over, waiting for a new limit, a list of installed programs with uninstall, service controls, a tour and a Mac version. Checked: tests, a real plan-and-build run with Codex, the hand-over chain with made-up limit numbers, service changes on a dummy service on CI, the packaged Windows app, and the packaged Mac app for Intel on a GitHub machine (all tests, every page opened). **Not checked:** a hand-over caused by a real used-up limit, uninstalling a real program, stopping a service that others need, Gemini CLI sessions (none on this computer), Safari, the Apple silicon app (built, not opened: GitHub had no free machine), and a Mac used by a person.
- **Whole PC, Usage, Steps and updates** are new in alpha.6. Updating was checked from an older version up to the restart, signature included.
- **Reviews:** Codex reviewed the administrator helper and the Build code. All 24 findings were addressed before release.
- **Website:** live at https://x-ray-steel.vercel.app. The download section serves the alpha.7 files from GitHub Releases. For a new release, change the version in `apps/web/src/release.ts`. Publish with `node scripts/deploy-site.mjs`.

## Known issues / limitations
- Administrator mode (Whole PC) was run once with the owner's approval: site names and program activity arrived, and nothing kept running afterwards. Byte totals were not compared with a known download. Ordinary recordings still cannot see file reads that an agent does not report.
- OS-tree↔session links are time-based (probable or ambiguous). There is no cwd evidence for processes in portable mode.
- The installer is unsigned (no certificate), so SmartScreen will warn. Start-at-login has not been enabled or verified on this machine (needs your approval in a packaged install).
- The phone relay runs on a free plan that may pause after about a week without use.
- Handing a build to another AI was tested in parts, not with a real used-up limit. Adding goals and tasks during a live build has not been tried since it changed to waiting for the user's Enter.
- The Android APK is signed with Android's public test key.
- Antigravity headless sub-agents don't inherit the `--settings` permission rules (an orchestration note, not a product issue).

## Owner actions
1. Optional: a code-signing certificate, so Windows stops warning about the installer.
2. Back up `.xray-release\update-key.pem` from the user folder: installed copies accept only updates signed with it.
3. Decide about a private Android signing key, and try the phone page and the APK on a phone.
4. Chrome Web Store: needs the owner's developer account. The text is in `docs/STORE.md`.
5. Optional: `git config core.hooksPath .githooks` to enable the secret-scan pre-commit hook.
6. Optional: run `scripts/live-demo.ps1` yourself to watch three agents live.

## Next actions
See [ROADMAP.md](ROADMAP.md).
