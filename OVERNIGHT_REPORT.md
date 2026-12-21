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
| `npx vitest run` (root) | **192 / 192 passed** | core, review, e2e (real data), desktop playback, remote, remote-desktop, importer, correlation, mobile-protocol, secret-scan |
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
| GitHub/versioning | ⚠ | local history: conventional commits, tags `v0.1.0-alpha.1`, `v0.1.0-alpha.2`, `v0.1.0-alpha.3`; remote exists, `main` not pushed (scope) |

## Additional requirements
- **Deep activity visibility:** tool calls, subprocesses, connections, file ops, temp-file churn (`math.js.tmp.*` seen in the real capture), plans, searches and web fetches (when reported), usage (reported), and resource samples. Observed and inferred items are distinguished everywhere.
- **Real-time and historical simulation:** live follow, 1/2/3/4/5/10/20× replay, pause, step, scrub, gap markers, split live and history panes, and comparisons across sessions, timestamps and recordings. Deterministic reconstruction, not screen recordings.
- **Event inspector:** every node, edge and timeline mark is clickable and shows files, commands, processes, URLs (reported), timestamps, results, resources and evidence.
- **Mobile companion:** Expo app with QR pairing, an E2E-encrypted (tweetnacl) link, explicit desktop approval with a fingerprint, read-only allowlist and revoke. **Not tested on a physical device.**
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

- **Clean clone check:** a fresh clone installs from the lockfile, typechecks, passes the tests and builds on Windows. The Linux CI job has never run.
- **Browser extension:** opt-in, for Chrome and Edge. Tested end to end with the real app in a separate Chromium, and security-reviewed by Codex. The browser's permission prompt and Edge are untested.
- **Website:** live at https://x-ray-steel.vercel.app. Download and clone links stay off until the code and an installer are on GitHub (`apps/web/src/release.ts`). Publish with `node scripts/deploy-site.mjs`.

## Known issues / limitations
- Elevated ETW is not verified. The portable mode cannot see file reads or process identity for file changes.
- OS-tree↔session links are time-based (probable or ambiguous). There is no cwd evidence for processes in portable mode.
- The installer is unsigned (no certificate), so SmartScreen will warn. Start-at-login has not been enabled or verified on this machine (needs your approval in a packaged install).
- The mobile app has not been tested on a device.
- Antigravity headless sub-agents don't inherit the `--settings` permission rules (an orchestration note, not a product issue).

## Owner actions in the morning
1. **Push to GitHub** (auto mode blocked the token scope change):
   ```
   gh auth refresh -h github.com -s workflow
   git -C D:\GotchuBruvv push -u origin main --tags
   ```
2. Optional: publish the installer as a pre-release (after step 1):
   ```n   pnpm --filter @xray/desktop dist
   gh release create v0.1.0-alpha.3 apps/desktop/release/X-RAY-0.1.0-alpha.3-win-x64.exe apps/desktop/release/X-RAY-0.1.0-alpha.3-win-x64.zip --prerelease --title "X-RAY 0.1.0-alpha.3" --notes-file CHANGELOG.md
   ```n3. Optional: `git config core.hooksPath .githooks` to enable the secret-scan pre-commit hook.
4. Optional: run `scripts/live-demo.ps1` yourself to watch three agents live.

## Next actions
See [ROADMAP.md](ROADMAP.md): elevated ETW verification, session↔process linking, symmetric correlation, signed installer, device testing for mobile, Monaco diff, browser extension, local MCP/SDK, more adapters, cross-platform collectors.
