# OpenDive

The part of X-RAY that uses the computer. It is [DeskDive](https://github.com/lymvista/DeskDive) at commit `0baa3fe55e14b1707b11973ef3cca96ea41c6b5a` (v0.5.0, 23 December 2026), under MIT or Apache-2.0. DeskDive's own readme is [docs/DESKDIVE.md](docs/DESKDIVE.md). Its website, pictures, translated readmes and install scripts are not in this copy.

## What X-RAY changed

- `src/island.rs` (new): X-RAY's island shows what DeskDive's pill would show, over JSON lines on stdin and stdout. Nothing in it can approve an action.
- `src/main.rs`: `daemon run` joins the island when `OPENDIVE_ISLAND=1`, without an icon of its own beside the clock. `mcp` refuses to work without a running session of X-RAY.
- `src/mcp.rs`: `desktop_act` answers with a fresh look at the screen after each step. DeskDive wants one before the next step anyway; this saves a round of the model.
- `src/config/mod.rs`, `src/daemon/ipc.rs`: with `OPENDIVE_HOME` everything is in that folder and the pipe has its own name, so a DeskDive that you installed yourself is not touched.
- `src/control/owner.rs`: the microphone stays shut until the island opens it.

- `src/control/careful.rs`, `src/desktop/semantic/touch.rs` (new): which steps wait for Confirm. See below.
- `src/when.rs` (new): `desktop_act` can look at 1 to 4 small places, more than 30 times a second, and click as soon as one gets a colour or is not as it was. It ends on a Stop, on the person's mouse, button or key, and when another window comes to the front. These clicks are sent as `unasked`: the engine refuses them, without a card, when the person would have to confirm them, on a password field, and when Windows does not say what is there (`src/control/careful.rs`).
- `src/chase.rs` (new): `desktop_act` can follow something that moves by its colour and size and click it. It ends when another window comes to the front.
- `src/control/owner/session.rs`: after the person used the mouse, X-RAY goes on when nothing was touched for 0.9 seconds. It does not after Pause, Stop or Esc.
- `src/control/mod.rs` (`unseen`), used in `src/mcp.rs`, `src/control/owner.rs` and `owner/external.rs`: while the person uses the mouse the screen may still be looked at, so that X-RAY can answer and write notes. Nothing is clicked or typed then. After Pause, Stop, Esc twice and during a Confirm it may not be looked at. `recover` goes on after a fault, but never after one of these. A test: `tests/xray_hands.rs`.
- `src/desktop/win32.rs`, `win32/focus.rs`: long texts go in at once in the text fields of Windows, and quickly in Chromium programs. Between two pieces it asks whether the keyboard is in a field for a password.
- `src/desktop/driver.rs`: the pointer glides for a shorter time, and a drag can go through up to 200 places (`stroke` of `desktop_act`), to draw.
- `src/control/owner/admission.rs`: with `OPENDIVE_FREE=1`, which only X-RAY's switch sets, steps are not shown for Confirm. A password field, or a focus that Windows cannot name, still is.

- `src/island.rs`, `src/desktop/win32/input.rs`: a real click of the person outside X-RAY's own windows (`OPENDIVE_APP`) is told as a `state` line with `click: true`. X-RAY decides whether it means stop. Clicks that DeskDive or another program made do not count. Each stop is told exactly once. The "Stopped" pill is not shown, and marks go away 12 seconds after a request.
- `src/desktop/win32.rs`: a program that hangs while text goes into it does not keep a Stop waiting. `src/mcp.rs`: a chase ends when it was stopped.

Kept as they are: the mouse and keyboard of the person win, Esc twice stops it, its own windows are not in the pictures, and what waits for Confirm needs a real click on DeskDive's card.

### When it asks

DeskDive asks before every Enter, because it cannot know where that goes, and never before a click on a point. X-RAY asks Windows (UI Automation) for the name of the thing first:

- a click, Enter or Space on something called Send, Delete, Pay and the like waits for Confirm;
- Enter in a search field, an address bar or a text editor, deleting letters in a text, closing a tab of a browser, and ordinary text with words such as "del" in it do not wait;
- the model can also ask for Confirm by itself.

Fast typing goes in pieces of 8 letters. When a page moves the caret to a password field in the middle of a piece, up to 7 letters can still arrive there.

The limits: it goes by names, so a button without a name, with only a picture, or with a wrong name is not recognised. When Windows does not answer, DeskDive's own rule holds, so such a click does not wait.

## How X-RAY uses it

`apps/desktop/electron/opendive.ts` starts it. Who thinks is one of these:

- an app with your subscription (Claude Code, Codex, OpenCode), which keeps one conversation open. They have no tools: they write lines such as `click 500 250`, and `diveMind.ts` carries out each one while the next is being written, then sends a picture of the screen. `done` counts only after a look without a new step. OpenCode runs as a server of its own on this computer (`diveBrains.ts`);
- nobody, for short commands ("scroll down", "next tab", "open notepad"): `diveInstant.ts` turns them into one line at once. The phrases come from Open Skydive (MIT). What it does not know, or what does not work, goes to the AI;
- a live voice model (Gemini Live, Qwen Omni) with a key, which DeskDive talks to itself, with sound and pictures all the time;
- a server with the common chat format, which writes the same lines (`diveBrains.ts`).

## Working on it

```
cargo test --locked --lib
cargo build --release --locked
node ../scripts/dive-bench.mjs <deskdive.exe> claude-code sonnet low   # speed, on pages that cover the screen
node ../scripts/dive-licences.mjs       # after Cargo.lock changed
node ../scripts/dive-live.mjs <deskdive.exe> claude-code sonnet low   # a real conversation on a page that covers the screen
```

Taking a newer DeskDive: copy its tracked files over these, then put the changes above back.
