# OpenDive (experimental)

OpenDive uses a Windows computer for you. You say what to do, and it finds the controls, presses and types, and proves each step. It is a program of its own, written in Rust, 3.7 MB, and X-RAY shows it in the island at the top of the screen.

> **Experimental. It can click the wrong thing or change something you did not mean.** Save your work first and stay at the computer. To stop it, click or type anywhere, or press Esc twice.

```
cargo build --release
target/release/opendive run "open Calculator then press 7"
target/release/opendive run --dry-run "open Settings then click Bluetooth & devices"
target/release/opendive doctor
target/release/opendive bench clicks
```

## Why it is fast

- **It reads, it does not look.** Programs describe their own controls to Windows (UI Automation). OpenDive takes the whole window in one call, and afterwards only what Windows says has changed.
- **It waits for events, never for time.** The next step begins when its control appears.
- **No model where none is needed.** "Click Save, then press Ctrl+S" is understood by a small grammar. What a model worked out once is kept as a way and repeated without it.
- **Short answers.** A model writes `click 7`, not a page of JSON, and can only name controls that exist and fit. Each finished line is carried out while the next is being written.
- **Pixels last.** Where a program describes nothing, the graphics card says which part of the screen changed, and only that part is read, by the text recognition in Windows.

Numbers and how they were measured: [docs/performance.md](docs/performance.md).

## Speaking with it

The app around OpenDive hears the person; OpenDive itself only gets text. In X-RAY the speech is written down by a model on this computer. The first program is opened while the person still speaks, a pause of about half a second ends a whole sentence, and "stop" stops. What is said while it works changes the request. A yes to a question has to be pressed.

With `"show": true` a run points at each control and waits until the person has used it. It opens programs and websites itself.

## Models are parts

| Kind | For | Settings |
|---|---|---|
| `local` | a model file, run by llama.cpp that OpenDive starts itself | `{"kind":"local","server":"…/llama-server.exe","model":"…/model.gguf"}` |
| `http` | Ollama, LM Studio, vLLM or any server with the common chat format | `{"kind":"http","url":"http://localhost:11434/v1","model":"qwen3"}` |
| `command` | any program that reads a question and prints an answer. X-RAY uses it for the subscriptions of Claude Code, Codex, Gemini (Antigravity) and OpenCode, each with its models and effort | `{"kind":"command","program":"codex","args":["exec","-"]}` |

A server that is not on this computer needs `"remote": true` and https, because names and texts from your screen go there. To add another kind, write a type with the `Planner` trait and one line in `connect` ([crates/models](crates/models/src/lib.rs)). Each model has to pass a small test before it is used.

## What it may not do

The rules are plain code that no model and no text on the screen can change ([policy.rs](crates/core/src/policy.rs)).

- It asks before a control whose name sends, buys, pays, deletes, installs and the like. **It knows such controls by their names, so it can miss one.** An answer counts for that one action in that state of the window.
- Passwords, sign-in, consent and password programs are left to you. Values of password fields are never read.
- It opens only https addresses. One that a model thought of needs a yes, unless the person named exactly that place, or it is a search made only of the words of the request.
- It asks before any text or click in a command line, and has no way of its own to run commands.
- It works only in the program it began in and those it opened. When another comes to the front, it stops.
- After a stop nothing more is sent, also when a model or a window hangs.
- It listens to mouse and keys only while a task runs, and keeps nothing of it.

## Parts

`protocol` what crosses a boundary · `core` gate, rules, matcher, grammar, recipes, the loop, and a made-up screen for tests · `windows` UI Automation, events, input, capture, text recognition · `models` connections · `cli` the program, the practice window and the benchmarks.

What is done and what is not: [ROADMAP.md](ROADMAP.md). Why it is built like this: [docs/adr/0001-shape.md](docs/adr/0001-shape.md). MIT licence; packages inside the program: [THIRD-PARTY.txt](THIRD-PARTY.txt).
