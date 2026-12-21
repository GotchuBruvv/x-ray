# Correlation change review (reviewer: Claude Code; author: Codex)

Antigravity could not run this review: three headless attempts were denied file reads (including with a global read grant and `--no-server`), so the orchestrator reviewed it instead, per the provider-fallback rule.

## Findings
1. **Medium, fixed.** `watchers` and `pendingLinks` grew without bound. Every unmatched watcher observation was kept forever and copied into every Timeline checkpoint, so memory grew roughly with events²/checkpointEvery. Fix: evict entries older than `CORRELATION_RETENTION_MS` (30 s) of *event* time, keeping replay deterministic. Covered by `tests/correlation-bounds.test.ts`.
2. **Fine.** Re-attribution rebuilds only the affected file's mutation chain. Edges keep the weakest confidence, a re-attributed write carries `inferred`/`probable`, and stored events are never mutated.
3. **Fine.** Session linking: both windows are enforced ([-10 s, +2 s]), it is restricted to the same device and provider, and 2+ candidates give `ambiguous` with no link. Claimed roots can't be reused.
4. **Accepted risk.** A local client holding the bridge token could post `link.inferred` events to re-attribute watcher observations. This is the same trust level as posting any provider event, and the ingest check requires `inferred` classification, a file resource and an event-id-shaped `path_from`.
5. **Pre-existing, not a regression.** Loading a 50k-event Timeline takes ~7.8 s on both `main` and this branch. It is tracked separately (incremental out-of-order insertion).

## Verification
`npx vitest run`: 84/84. `tsc --noEmit`: pass. Bench: reducer 2.9 µs/event (main 2.2–2.9), `stateAt` p50 0.62 ms.
