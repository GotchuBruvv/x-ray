# X-RAY Performance Benchmarks

All measurements below were collected on this machine by running the real `@xray/schema`, `@xray/graph`, and `@xray/engine` code paths (no mocks, no external network calls, temporary local SQLite DBs in `os.tmpdir()`).

## Command

```sh
node scripts/bench.mjs --json
```

Script: [scripts/bench.mjs](../scripts/bench.mjs) (uses Node's synchronous `module.registerHooks` with the workspace `typescript` devDependency to load `@xray/*` TypeScript sources directly on Node v26).

## Machine

| Property | Value |
| --- | --- |
| CPU | 13th Gen Intel(R) Core(TM) i7-13700HX |
| Logical cores | 24 |
| RAM | 15.81 GiB (16,978,403,328 bytes) |
| OS | win32 10.0.26300 (x64) |
| Node.js | v26.8.1 |
| Timestamp (UTC) | `2026-12-21T00:12:18.747Z` |

## Results

### 1. Ingest + validate + redact throughput

Raw NDJSON strings (`generateFixture()` repeated with shifted IDs/timestamps, in-scope file paths, ~10% containing redactable `--token=` and `Bearer` secrets) pushed directly into `Ingestor.push()` with flushing held off (`maxQueue: 20100`).

| Metric | Value |
| --- | --- |
| Events | 20,000 |
| Elapsed | 6,535.16 ms |
| Throughput | **3,060 ev/s** |
| Accepted / Invalid / Scope-rejected | 20,000 / 0 / 0 |

### 2. End-to-end paced pipeline (`Ingestor` → `EventStore` SQLite file → `Timeline.add`)

Default `Ingestor` cadence (`flushMs: 150`, `maxQueue: 20_000`), WAL-mode SQLite file in temp dir.

| Scenario | Sent | Actual Rate | Accepted / Stored | Dropped (overflow) | `push → batch` latency | `push → store+timeline` latency | Batches |
| --- | ---: | ---: | ---: | ---: | --- | --- | ---: |
| Sustained 200 ev/s × 10s | 2,000 | 200.1 ev/s | 2,000 / 2,000 | **0** | p50 **79.54 ms**, p95 **151.24 ms**, p99 156.64 ms, max 174.07 ms | p50 **85.72 ms**, p95 **156.21 ms**, p99 166.36 ms, max 183.19 ms | 64 |
| Burst 1,000 ev/s × 3s | 3,000 | 1,002.2 ev/s | 3,000 / 3,000 | **0** | p50 **76.15 ms**, p95 **152.57 ms**, p99 178.02 ms, max 179.23 ms | p50 **93.01 ms**, p95 **162.27 ms**, p99 195.15 ms, max 197.23 ms | 19 |

> Note: `gapCount` reported by the script (`11` for sustained, `16` for burst) reflects the synthetic `capture.gap` events embedded in `generateFixture()`, **not** queue overflow drops. Actual queue drops (`ing.stats.dropped`) were `0` in both runs.

### 3. SQLite storage growth

Measured on the temporary WAL-mode SQLite databases created by the two paced runs above.

| Scenario | Rows | Size after `PRAGMA wal_checkpoint(TRUNCATE)` | Bytes / event (checkpointed) | Size incl. `-wal`/`-shm` before checkpoint | Bytes / event (with WAL) |
| --- | ---: | ---: | ---: | ---: | ---: |
| Sustained 200 ev/s × 10s | 2,000 | 2,506,752 bytes | **1,253.4 bytes/event** | 6,713,184 bytes | 3,356.6 bytes/event |
| Burst 1,000 ev/s × 3s | 3,000 | 3,715,072 bytes | **1,238.4 bytes/event** | 7,275,704 bytes | 2,425.2 bytes/event |

### 4. Reducer `applyEvent` time

50,000 shifted fixture events applied sequentially to `emptyState()`.

| Metric | Value |
| --- | --- |
| Events | 50,000 |
| Total elapsed | 135.69 ms |
| Time per event | **2.71 µs/event** |
| Effective rate | **368,476 ev/s** |

### 5. `project()` layout time for 400 visible nodes

Graph built with 423 total nodes across 40 directories (`maxNodes: 400`, `collapseThreshold: 1000`), producing **400 visible nodes**, **397 edges**, and `hidden: 23`. Measured over 50 runs after 5 warm-up runs.

| Metric | Value |
| --- | --- |
| Mean | **0.63 ms** |
| p50 | **0.53 ms** |
| p95 | **1.16 ms** |
| p99 / max | 1.82 ms |

### 6. `Timeline.stateAt` seek time at 50k events

50,000 shifted fixture events loaded into `new Timeline(400)` in batches of 500, then 50 deterministic random seeks across `[start, end]`.

| Metric | Value |
| --- | --- |
| Timeline load (50k events, 125 checkpoints) | 11,182.13 ms |
| Mean seek | **0.93 ms** |
| p50 seek | **0.83 ms** |
| p95 seek | **1.67 ms** |
| p99 / max seek | 4.17 ms |

## Observations

- **End-to-end latency is dominated by the 150 ms flush timer:** p50 (~76–80 ms) and p95 (~151–153 ms) match the expected uniform wait of `[0, 150]` ms; processing overhead (SQLite batch transaction + `Timeline.add`) adds ~6 ms p50 at 200 ev/s and ~17 ms p50 at 1,000 ev/s.
- **Headroom:** Single-threaded ingest+validate+redact throughput (3,060 ev/s) comfortably clears the 1,000 ev/s burst target with 0 dropped events.
- **Bottleneck worth knowing:** `Timeline` loading 50k events took 11.18 s even though `applyEvent` over the same 50k events took 135.69 ms, because `cloneState()` copies the full growing `seen` `Set` (and maps) at every checkpoint (`checkpointEvery = 400`). Random seeks themselves stay sub-millisecond (p50 0.83 ms).

## Update 2026-12-21 (incremental out-of-order rebuild)

After `Timeline.add` was changed to rebuild only from the last checkpoint before the earliest newly inserted event (instead of from scratch), the same `node scripts/bench.mjs --json` run on the same machine measured: **Timeline load (50k events) 1,835 ms** (was 7,790 ms on main immediately before), `stateAt` p50 0.52 ms / p95 1.29 ms, reducer 2.41 µs/event.

## App frame times, 2026-12-21

Measured in the real desktop window (1560×960, about 165 Hz display) over 3 seconds per row, with a synthetic recording of 50,112 events. Median / 95th percentile time between frames:

| View | Before | After |
|---|---|---|
| Replay at 20× | 72 / 161 ms | 6 / 11 ms |
| Replay at 1× | 67 / 128 ms | 6 / 6 ms |
| Files, while replaying | 22 / 22 ms | 6 / 6 ms |
| Network & tools, while replaying | 17 / 23 ms | 6 / 6 ms |

The app no longer rescans every event or redraws the whole timeline on each frame. This recording repeats the same 47 graph nodes, so it tests event volume, not a graph with many different nodes. To repeat: `XRAY_AUTO="...;play:20;perf:label"` in a development build.
