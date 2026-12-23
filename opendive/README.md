# OpenDive

The part of X-RAY that uses the computer. It is [DeskDive](https://github.com/lymvista/DeskDive) at commit `0baa3fe55e14b1707b11973ef3cca96ea41c6b5a` (v0.5.0, 23 December 2026), under MIT or Apache-2.0. DeskDive's own readme is [docs/DESKDIVE.md](docs/DESKDIVE.md). Its website, pictures, translated readmes and install scripts are not in this copy.

## What X-RAY changed

- `src/island.rs` (new): X-RAY's island shows what DeskDive's pill would show, over JSON lines on stdin and stdout. Nothing in it can approve an action.
- `src/main.rs`: `daemon run` joins the island when `OPENDIVE_ISLAND=1`, without an icon of its own beside the clock. `mcp` refuses to work without a running session of X-RAY.
- `src/mcp.rs`: `desktop_act` answers with a fresh look at the screen after each step. DeskDive wants one before the next step anyway; this saves a round of the model.
- `src/config/mod.rs`, `src/daemon/ipc.rs`: with `OPENDIVE_HOME` everything is in that folder and the pipe has its own name, so a DeskDive that you installed yourself is not touched.
- `src/control/owner.rs`: the microphone stays shut until the island opens it.

DeskDive's guarantees are kept as they are: moving the mouse pauses it, Esc twice stops it, its own windows are not in the pictures, and risky actions wait for a real click on its Confirm card.

## How X-RAY uses it

`apps/desktop/electron/opendive.ts` starts it. Who thinks is one of these:

- an app with your subscription (Claude Code, Codex, OpenCode), which keeps one conversation open and has only DeskDive's six tools (`diveDriver.ts`);
- a live voice model (Gemini Live, Qwen Omni) with a key, which DeskDive talks to itself, with sound and pictures all the time;
- a server with the common chat format.

## Working on it

```
cargo test --locked --lib
cargo build --release --locked
node ../scripts/dive-licences.mjs       # after Cargo.lock changed
node ../scripts/dive-live.mjs <deskdive.exe> claude-code sonnet low   # a real conversation on a page that covers the screen
```

Taking a newer DeskDive: copy its tracked files over these, then put the changes above back.
