# Decision log

Architecture and product decisions for X-RAY, newest last. Each entry: context → decision → consequence.

### D1 — Electron + React + TypeScript + Vite (2026-12-21)
The brief mandates a pragmatic overnight stack. The renderer gets the mature web visualization ecosystem, and privileged collection stays out of it. Tauri/Rust is deferred until measurements justify a migration.

### D2 — Custom Canvas 2D graph renderer instead of Sigma.js
The graph needs event-driven pulses, confidence-styled edges (solid/dashed/dotted), overlap markers and pixel-level styling control. At the 300–500 visible-node cap a hand-written canvas renderer measured `project()` p50 0.53 ms (docs/BENCHMARKS.md), with no WebGL dependency. Sigma/Graphology remains an option if visible-node targets rise past ~2k.

### D3 — `node:sqlite` (built into Node 24 / Electron 45) for storage
It avoids native-module rebuilds against Electron's ABI. Verified inside Electron 45.8.2 (Node 24.24). It provides WAL, prepared statements, append-only events with a UNIQUE `source_event_id` for dedup, and a versioned `meta.db_version` migration.

### D4 — Two-layer observation with explicit capability states
Provider adapters (Claude Code hooks, `codex exec --json`) are `provider-reported`. The OS collectors are `os-observed`. Watcher changes matched to a provider event become `inferred`/`probable`. Every edge carries the *weakest* confidence ever observed for it, so aggregation never upgrades certainty.

### D5 — Non-admin portable collectors are the default real-data path; ETW is opt-in
Kernel ETW requires elevation. The brief forbids silent privilege escalation, so the desktop ships with:
- a workspace `fs.watch` watcher, which reports changes but not reads and has no process identity;
- a PowerShell CIM/TCP-table sampler, every 2 s, limited to AI process trees.

The .NET collector (Codex-built) supports `etw` (returns `permission_required` unelevated) and an equivalent `poll` mode. Both are covered by real-data tests.

### D6 — Processes keyed by `device:pid:start-time`, never by PID alone
This handles PID reuse (tested). Descendants of an identified AI executable inherit its provider with `probable` confidence, and only when the child started after the parent.

### D7 — The hook bridge is loopback HTTP with a random token in a user-owned file
`127.0.0.1` only, with a random port and a 24-byte token stored in `%APPDATA%/X-RAY/data/bridge.json`. Browser origins are rejected (any `Origin` header → 403). Payloads are size- and rate-limited, and every event is validated and redacted. The hook script fails open (exit 0, no stdout, ≤1.5 s) so it can never block or approve an agent action.

### D8 — Graph reconstruction is deterministic from the event log
`Timeline` keeps events sorted by (occurred_at, captured_at, event_id) with checkpoints every 300–400 events. `stateAt(t)` equals a fresh `reduce(events, t)`, which is tested at random times on 20k events. Replay is never screen recording.

### D9 — No prompt text, model output or reasoning is ever stored
`UserPromptSubmit` records only the prompt length. Codex `agent_message`/`reasoning` items are dropped. Plans appear only when the provider exposed them to the user (TodoWrite, `todo_list`).

### D10 — Remote link: E2E-encrypted, explicitly paired, read-only (Codex-built, Claude-reviewed)
The link uses tweetnacl box with a per-socket challenge, both identities bound in every frame and strict counters. Pairing needs a one-time code checked with HMAC, plus approval on the desktop with a 6-digit fingerprint. Clients may only send `subscribe`, `snapshot_request`, `replay_request` and `ping`.

### D11 — Multi-model build orchestration
Claude Code orchestrated and built the core and desktop. Codex built the native collector, the remote link and mobile app, and CI. Antigravity built the website and did cross-model reviews and end-to-end tests. Every worker branch was reviewed by a different model before merge (see `docs/reviews/`).

### D12 — Repository visibility
The brief defaults to private. The owner explicitly asked for a public repository in their own instruction, so the repository is created public only after a full secret scan of tracked files passes.

### D13 — Correlate observations without rewriting history
Provider reports can arrive after filesystem changes. A matching mutation within
3 seconds appends a probable `link.inferred` event. Replay moves the watcher
contribution once, preserving the original observation and the provider report.
Checkpoints retain pending links so either delivery order works.

Claude Code and Codex session starts can identify a unique unclaimed OS root
by launch time on the same device. Resolve sessions chronologically and reconsider
matches as roots arrive through the inclusive −10 to +2 second window. A unique
match yields a probable `OBSERVED_IN` edge with reason `launch-time proximity`.
Multiple candidates remain ambiguous. Neither inference establishes process identity.

## 2026-12-23: scanning the code is the permission, and OpenDive

- The owner asked for phones that connect without a question and with every right. The one-time code already proves that somebody saw the screen, so X-RAY approves at once and tells the computer. The six digits are gone from the phone.
- The owner asked for OpenDive, which reverses the earlier choice to have no computer use. Bots still get no tools for it: only the person starts it, in the island. It is marked experimental everywhere and is off until its warning is accepted.
- OpenDive is written for X-RAY in Rust (`opendive/`, MIT) and does not use OpenBot's computer-use driver. Its choices are in `opendive/docs/adr/0001-shape.md`.
- The boxy look became soft corners and light glass. The bots stay made of blocks.

## 2026-12-24: DeskDive as OpenDive's engine, and accounts by code

- The owner asked to replace OpenDive's own engine with DeskDive, so that it works continuously like Skydive. Its source is in `opendive/`; what X-RAY changed is listed in `opendive/README.md` and kept small, so that newer versions can be taken.
- DeskDive's Confirm card stays its own window and is not drawn in the island. It checks that the click comes from a real mouse; a button in the island could be pressed by the model itself.
- The apps with a subscription use DeskDive's tools over MCP in one process that stays open. They get no other tools.
- More leaves the computer than before (pictures instead of names of buttons), so the agreement is asked again.
- Accounts are connected with each service's own device sign-in instead of making tokens on websites. No model decides what is pressed: fixed rules, only on the sign-in pages of that service, only for a sign-in that X-RAY began. Chrome does not let programs steer a person's real profile, so the automatic way has a window of its own for each profile.
- The live-only map needs no timeline. The graph package keeps its checkpoints for reports and tests.

## 2026-12-24: OpenDive acts while the model writes

- The owner asked for the speed and the behaviour of Skydive with the models that are there. The time went into waiting for whole answers and tool calls, so the model now writes lines, and each is carried out when it is complete.
- After the mouse of the person it goes on by itself, because the owner asked for it. An explicit Pause, Stop and Esc twice still hold.
- Confirm depends on the name of what is pressed. This asks in places where DeskDive did not (a click on Send) and does not ask in others where it did (Enter in a search). If the name cannot be found out, DeskDive's rule holds; asking for every such click would stop it in every program without names.
- Behaviour and layout are like Skydive's. The icon, the name and the look are X-RAY's own.

## 2026-12-26: the square look again, and short commands without a model

- The owner asked for the look from before the glass, with today's structure, and an island that does not change in anything. `skin.css` keeps the soft values for the island and the bots' dock (`data-surface`), and the main window has the square ones. The computed style of every part of the island was compared before and after: identical.
- OpenDive's speed is mostly the time of the model (about 0.8 s to its first word). So the gain is in not asking it: a short list of exact phrases, from Open Skydive. Clicking "here" and typing by voice are left to the model, because a wrong guess would do something.
- DeskDive 0.5.1 was not taken over. It changes 200 files, and its two repairs for Windows are for a way to take pictures that X-RAY's copy does not have.
- `claude-haiku` failed two of three tasks again, so Sonnet with low effort stays the usual choice.
- An animation without an end makes Chromium draw the window on every frame of the screen, also in steps and also when it is covered. Covered pages are paused, and live dots follow one clock.

## 2026-12-26: OpenDive after the Skydive videos, a mode without Confirm, and one memory for a project
- What Skydive can do and we cannot is hear and see in one model. With the AIs people have here, the speed comes from around the model: it is asked while the person still speaks, `watch` waits without it, and a drawing is written once and drawn as one stroke per line.
- "Do everything without asking" is a setting of the person. It cannot be switched on while OpenDive works, so that no click of its own can do it. New words stop Enter and the last click of the plan, because nothing else would. Passwords stay out in both modes.
- Speech: chosen by our own test and not by published tables. English gets Cohere Transcribe 2.0 Nano. The streaming model with many languages lost clearly with Indian English. Who chose a model keeps it.
- What a person agreed to is kept as single agreements and never added up: full rights for one AI and plain rights for another do not make full rights for both.
- The Mac app for Apple chips is built on Intel, because GitHub had no free Mac with an Apple chip for hours. A job that nothing waits for opens it when there is one.

## 2026-12-26: OpenDive ends only when the person ends it
- "Done" ends a task, never the conversation. What used to end it (stuck, nothing changes, an answer that broke off, no picture) is now a wait that grows up to five minutes and uses no model while the screen stays the same. Only a used up limit, a missing sign-in and an AI that never answered still end the work, because asking again cannot help.
- While the person has the mouse, looking is allowed and acting is not. Steps planned then are never carried out later as they were: the model hears of them and plans again from the new screen.
- OpenCode and own servers write the same lines as Claude and Codex. So notes, stopping and Confirm work in one way, and OpenCode gets no tools at all.
- Only whole sentences that mean stop end the work. "No, the other one" is a correction.
