# Synthetic demo capture

Run `pnpm fixture` at the repository root to regenerate demo-capture.json from the deterministic engine generator. Display it as Demo. Only synthetic data belongs here.

## Ground truth

- Claude Code and Codex work on acme-web while Antigravity works on acme-api with an unknown model.
- Two agents write the same file during overlapping sessions.
- A loopback connection appears. A test run fails and the retry passes.
- One event is unattributed and one gap records missing coverage.
