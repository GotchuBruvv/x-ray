# Roadmap

These are the next ten issues, each with its exact blocker or open question. The order reflects value against risk.

1. **Verify elevated ETW capture end to end.**
   - Today: `native/windows-collector` etw mode is implemented and returns `permission_required` when not elevated.
   - Next: run it elevated on a test VM to verify file reads (FileIO), per-process TCP, session cleanup on crash, and dropped-event accounting.
   - Then: add an explicit "Enable native collector" flow in the desktop app with a UAC prompt and a status badge.
   - Blocker: needs an approved elevated test environment.

2. **Link OS process trees to provider sessions.**
   - Today: a hook session and the `claude.exe` tree that runs it appear as separate actors.
   - Plan: link them as `probable` using the launch time window, plus cwd once a supported source for a process's cwd exists (ETW or a provider field). Show the link reason in the inspector.

3. **Symmetric watcher ↔ provider correlation.**
   - Today: a watcher change is merged only if the provider event arrived *first*.
   - Plan: add a 3 s look-back so a late provider event (for example a Codex `file_change` emitted at item completion) re-attributes the earlier watcher observation through an `inferred` link event, without mutating stored events.

4. **Signed installer, clean uninstall and packaged startup verification.**
   - Plan: electron-builder NSIS installer, code signing, and a verified per-user `openAtLogin` round trip (today it is registered only in packaged builds).
   - Blocker: needs a signing certificate.

5. **Mobile companion on real devices.**
   - Plan: test iOS and Android builds on hardware, check LAN discovery UX, background reconnection and battery impact, and run an external review of the pairing protocol.
   - Blocker: needs physical devices and EAS build credentials.

6. **Monaco diff viewer, opt-in.**
   - Plan: show Git baseline vs working tree for files in authorized roots, read-only, with explicit per-file consent and size, extension and secret limits.

7. **Browser integration, opt-in.**
   - Plan: a user-installed extension limited to explicitly enabled tabs or profiles, which reports visited URLs and search queries only for AI sessions. It excludes private windows, credential pages, form content and cookies.

8. **Local read-only SDK / MCP server.**
   - Plan: let user-authorized agent sessions query *their own* observed actions over a scoped local API.

9. **More provider adapters.**
   - Gemini CLI and OpenCode hook or event interfaces, once their current documented schemas are verified.
   - A manifest-driven adapter SDK with version gating.

10. **Cross-platform collectors.**
    - Linux eBPF with correct capabilities; macOS Endpoint Security, which needs entitlements.
    - These would not be equivalent to the Windows collectors.

## Known gaps (tracked)
- Per-session coloring uses a process-lifetime index, so colors can shift between app restarts.
- Split panes share one fit signal. Modals do not trap focus yet.
- `hookCommand()` quoting is mitigated in `main.ts` (`safeHookTarget`) but should be hardened at the source.
