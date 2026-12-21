# X-RAY: product specification (summary)

**X-RAY by Pixel One: see what your AI is actually doing.**
X-RAY is a local-first, Windows-first desktop flight recorder and live activity graph for AI agents. It observes what Claude Code, Codex, Google Antigravity, Gemini CLI, OpenCode, Cursor and local model runtimes do on the computer: files, processes, tools, network destinations and plans they expose. It joins that evidence on one graph you can replay. It is not a chatbot, model router or coding assistant.

## Principles
- **Real observation is the core.** Every relation carries `classification` (provider-reported / os-observed / inferred / fixture) and `confidence` (exact / probable / ambiguous / unknown). Missing data is shown as a gap, never filled with guesses.
- **Never** private chain-of-thought, prompt text, file contents, cookies, auth headers, keystrokes or screenshots by default.
- **Local only.** No telemetry, no uploads. Capture stays off until the user chooses roots and clients. Excluded data is dropped before storage.
- **Least privilege.** Non-admin collectors by default. Elevated ETW only after explicit setup. No settings of other apps are changed without preview and consent.

## Milestones (from the engineering brief)
- **M0** scaffold, schema, fixture.
- **M1** graph, sessions, timeline, inspector, filters, replay.
- **M2** ingestion, storage, dedup, reducer, native and portable collectors, a real-data proof.
- **M3** Claude Code hook adapter, Codex `exec --json` wrapper, Antigravity OS-level detection, overlap, unknown lane.
- **M4** tray, startup, retention, purge, export with redaction preview, Git summaries, heatmap.
- **M5** tests, build, screenshots, docs, tags.

Additional requirements: deep activity visibility, real-time and historical replay at 1–20×, split live and history panes, session/time/recording comparison, an event inspector, an E2E-encrypted read-only mobile companion, and a polished UI and website.

## Acceptance criteria
Tracked in [OVERNIGHT_REPORT.md](OVERNIGHT_REPORT.md) with the exact evidence for each item.
