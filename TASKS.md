# Task queue

Status: todo | in-progress | review | done | blocked · Owner: claude | codex | agy

| ID | Task | Owner | Status | Branch / evidence |
|----|------|-------|--------|-------------------|
| T1 | Event schema, redaction, provider map | claude | done | packages/schema |
| T2 | Deterministic graph reducer, timeline checkpoints, projection, lanes, diff | claude | done | packages/graph |
| T3 | SQLite store, ingestion, scope, collectors, hook bridge, adapters, export | claude | done | packages/engine |
| T4 | Windows ETW + poll collector (.NET) | codex | done | native/windows-collector (18 xunit tests) |
| T5 | Marketing website with 3D hero | agy | done | apps/web |
| T6 | Cross-review collectors and core | agy | done | docs/reviews/collector-review-antigravity.md |
| T7 | E2E remote link + Expo companion app | codex | done | packages/remote, apps/mobile |
| T8 | Real-data e2e tests + benchmarks | agy | done | tests/e2e.test.ts, docs/BENCHMARKS.md |
| T9 | Electron desktop app (graph, timeline, inspector, views) | claude | done | apps/desktop |
| T10 | CI, secret scan, repo meta, architecture/privacy docs | codex | done | .github, scripts/secret-scan.mjs |
| T11 | Cross-review desktop app + hardening | agy | done | docs/reviews/desktop-review-antigravity.md |
| T12 | Real simultaneous 3-agent capture + screenshots | claude | done | scripts/live-demo.ps1, docs/screenshots/real-* |
| T13 | Flagship README, CHANGELOG, ROADMAP | claude | done | README.md (agy run blocked by sub-agent permissions) |
| T14 | Desktop ↔ remote link wiring (pairing UI) | codex | done | feat/desktop-remote |
| T15 | Website: real-capture section + refined hero | claude+agy | done | apps/web |
| T16 | Public GitHub repository + tags | claude | done | `main`, tags and the alpha.4 pre-release are on GitHub |
| T17 | Overnight report | claude | done | OVERNIGHT_REPORT.md |
| T18 | Explicit artifact importer | codex | done | feat/artifact-import |
| T19 | Windows installer + packaged launch check | claude | done | apps/desktop/electron-builder.yml |
| T20 | Symmetric correlation + session linking | codex | done | feat/correlation (reviewed by claude: agy blocked) |
| T21 | Mobile interop test + UI polish | agy | done | feat/mobile-polish |
| T22 | Timeline incremental rebuild (perf) | claude | done | 7.8 s → 1.8 s |
| T23 | Opt-in read-only diff viewer | codex | done | feat/diff-viewer (reviewed by claude) |
| T24 | Local read-only MCP server | agy | done | packages/mcp-server (reviewed by claude) |
| T25 | Real logos and program/file icons across all apps | claude | done | apps/desktop/src/icons |
| T26 | Web references with descriptions; connection owners | claude | done | tests/web-references.test.ts, live run |
| T27 | Product renamed to X-RAY, byline removed | claude | done | repo renamed to x-ray |
| T28 | OpenCode adapter (1.x and 2.x) | codex+claude | done | not verified live: no confirmed free model |
| T29 | Cross-model review round 2 | agy | done | docs/reviews/round2-review-antigravity.md |
| T30 | Clean-clone check, known gaps, roadmap refresh | claude | done | tests/known-gaps.test.ts |
| T31 | Saved appearance settings, light theme fixes | claude | done | tests/known-gaps.test.ts |
| T32 | Smooth replay of 50k-event recordings | claude | done | docs/BENCHMARKS.md |
| T33 | Browser extension (opt-in) | claude | done | apps/extension; security review by codex, docs/reviews/extension-review-codex.md |
| T34 | Website hosted on Vercel | claude | done | https://x-ray-steel.vercel.app |
| T35 | New design everywhere, simpler app, Show in Explorer, browser setup step | claude | done | v0.1.0-alpha.5 |
| T36 | Whole-computer mode (administrator helper), Steps page, site names in brackets | claude | done | alpha.6; security review by codex |
| T37 | Usage reader (Claude Code and Codex local logs) | codex | done | packages/engine/src/usage.ts |
| T38 | Usage page, stop and pause controls | claude | done | alpha.7 |
| T39 | Build pane: orchestrator, workers, goals, tasks, progress, terminal, live on the map; updates; Whole PC map | claude | done | alpha.7 |
| T40 | Phone over the internet, installable web app, Android APK | claude | done | not tried on a real phone |
| T41 | AI app detection, resume and handover in Build; signed updates | claude | done | v0.1.0-alpha.6 |
| T42 | macOS version (ps, lsof, launchctl readers; build job) | claude | done | tests/mac.test.ts, .github/workflows/mac.yml |
| T43 | Live limits, hand-over at 98% until all are used up, waiting for a reset | claude | done | tests/limits.test.ts; tried in the app with made-up limits; reviewed by codex |
| T44 | Uninstall programs, change or delete added services | claude | done | CI changes a dummy service; reviewed by codex |
| T45 | Earlier sessions of Claude Code, Codex, Antigravity, Gemini CLI | claude | done | tests/sessions.test.ts; Gemini CLI only from its documented format |
| T46 | Plan first, tour, version in the title bar | claude | done | real run with Codex: plan, change, go, built |
| T47 | Website: new message, steps for every device | claude | done | apps/web |
| T48 | Connector profiles, project detection, account checks | codex | done | packages/engine/src/connectors.ts; reviewed and merged by claude |
| T49 | Connectors page, encrypted tokens, accounts for builds, Hutch installer | claude | done | reviewed by codex; Hutch itself not run |
| T50 | Work on its own until the goal is reached | claude | done | real run with Codex: goal reached in 78 s without a question; restarts tried in the app |
| T51 | Builds on the phone, read-only | codex | done | packages/remote/src/builds.ts; reviewed by claude |
| T52 | Control builds from an allowed phone | codex | done | reviewed by claude; tried end to end with a phone-sized browser and a running build |

### Guided desktop setup and dashboard

Connector checks and guided setup depend on T48. Dashboard and integration checks complete on build/guided-setup. Live authorization remains user-operated.

U2 and U3 implemented on build/guided-setup. A real paired device is needed for the final end-to-end screen test.
| T53 | Agents map with the bots' own look; Build Manager page removed; usage out of Build | codex+claude | done | alpha.16; reviewed by agy |
| T54 | OpenBot's remote desktop through the phone link, viewer on the phone | codex+claude | done | alpha.16; reviewed by agy |
| T55 | Phone app: home, teams, channels, planning, usage, accounts | codex+claude | done | alpha.16; reviewed by agy |
| T56 | Accounts for social media and mail; Claude in Chrome in its own tab | codex+claude | done | alpha.16; reviewed by agy |
| T57 | Phones connect by scanning alone; full-screen phone app and landscape desktop | claude+codex | done | alpha.17; tried with a phone-sized browser |
| T58 | Accounts in profiles; no OpenBot links; the Claude extension during setup | claude | done | alpha.17; not tried with real accounts |
| T59 | OpenDive: engine, benchmarks, models, island (experimental) | claude | replaced by T60 | the old engine is gone |
| T60 | OpenDive on DeskDive: one continuous conversation in the island | claude | done | opendive/README.md |
| T61 | OpenDive acts while it thinks, notes on the screen, goes on after the mouse | claude, reviewed by codex | done | scripts/dive-bench.mjs |
| T61 | A build always starts and asks for accounts beside the terminal | codex, claude | done | BuildAccounts.tsx |
| T62 | Accounts connect by the service's own code, with mailed codes | claude | done | signIn.ts |
| T63 | A simpler map, pages loaded when opened, clicks that Windows kept | claude | done | |
| T60 | Short menu, one Home, two setup steps, light glass | claude | done | alpha.17 |
| T64 | One switch for goals and tasks, and who is working | claude, reviewed by agy | done | WhoWorks.tsx |
| T65 | The look from before the glass; the island unchanged | claude, reviewed by agy and codex | done | alpha.22 |
| T66 | Short commands without a model; speech written down in the pause; answers at their places | claude, reviewed by agy and codex | done | diveInstant.ts, hearing.ts |
| T67 | Less work while idle | claude, reviewed by agy and codex | done | scripts/idle-check.mjs |
| T68 | OpenDive: every request stays open, early start, watch, draw, a mode without Confirm | claude, reviewed by codex | done | diveMind.ts, docs/BENCHMARKS.md |
| T69 | Speech models compared; Cohere Transcribe 2.0 Nano for English | claude, reviewed by codex | done | scripts/speech-bench.mjs |
| T70 | Goals and tasks first in Build; names in the menu; a project's accounts and answers remembered | claude, reviewed by codex | done | buildChoices.ts, connectors.ts |
| T71 | The Mac app is today's X-RAY | claude, reviewed by agy | done | .github/workflows/mac.yml, scripts/release-mac.mjs |
| T72 | OpenDive goes on until it is stopped, also while the person uses the computer | claude, reviewed by codex | done | diveMind.ts, opendive.ts, control/mod.rs |
| T73 | Text boxes with every AI: OpenCode, own servers, live models | claude, reviewed by codex | done | diveBrains.ts |
| T74 | Three agents for videos (Video Maker, Poster, Content Checker), one film folder, every film on the Publishing page | claude+codex, reviewed by codex and claude | done | alpha.32; packages/engine/src/content.ts, content-team.ts |
