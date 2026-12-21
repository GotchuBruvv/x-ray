# Roadmap

What's next, with the exact blocker or open question for each. Finished work is in the [changelog](CHANGELOG.md).

## Waiting on something outside the code
1. **First CI run.** A clean clone passes on Windows. The Linux job has never run, because CI starts with the first push of `main`.
2. **Verify elevated ETW capture.** The collector is implemented but only tested without administrator rights, where it reports `permission_required`. Needs an approved elevated test machine to check file reads, per-process TCP, session cleanup after a crash and dropped events. After that: an "Enable native collector" step in the app.
3. **Signed installer and startup check.** The Windows installer builds and starts but is unsigned. Needs a code-signing certificate, then a verified install, start-at-login and uninstall round trip.
4. **Mobile companion on real phones.** Protocol, typecheck and exports pass. Needs devices and build credentials, plus an outside review of the pairing protocol.
5. **Live check of the OpenCode adapter.** Written against the 1.x and 2.x source. Needs a session on a model whose cost has been confirmed.

## To build
6. **Browser integration, opt-in.** A user-installed extension limited to tabs the user enables, reporting visited addresses for AI sessions only. Never private windows, sign-in pages, form content or cookies.
7. **More provider adapters.** Gemini CLI and Copilot, once their current documented events are verified. X-RAY cannot detect Copilot today.
8. **Site names for connections.** Connections show who runs the network, not the site. Windows' DNS cache was empty on the test machine, so this probably needs ETW DNS events (after item 2).
9. **Linux and macOS collectors.** Linux eBPF and macOS Endpoint Security, which needs Apple entitlements. They will not match the Windows collectors exactly.
10. **Public-demo review of web references.** Decide how much of an agent's searches a shared recording should show by default. Public-demo exports currently hide them.

## Known limits
- In portable mode, file reads are visible only when an agent reports them.
- Links between OS process trees and agent sessions are based on start time, so they are probable or ambiguous, never exact.
- Two sessions of the same tool can occasionally share a shade; the session id is always shown.
