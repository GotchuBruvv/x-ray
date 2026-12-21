# X-RAY architecture

This checkout contains the capture libraries, standalone Windows collector, provider adapters, mobile client and web demo. The Electron desktop host is absent. Solid arrows show implemented data transformations or interfaces. Dotted arrows show planned host connections.

```mermaid
flowchart LR
  OS[OS events] --> Win[Windows collector NDJSON]
  OS --> JS[File watcher and process sampler]
  CC[Claude Code hooks] --> Bridge[Loopback bridge]
  Codex[Codex exec wrapper] --> Bridge
  Git[Git] --> Summary[Diff summary]
  Bridge --> Map[Provider mapping or event input]
  Map --> V[Schema validation and redaction]
  Win -.-> V
  JS --> V
  Summary --> V
  V --> N[Normalized events, scope and deduplication]
  JS --> C[File correlation]
  Map -.-> C
  C --> V
  N --> B[Ingestor batches]
  Import[Imported files] --> DB[(SQLite)]
  B -.-> G[Graph reducer]
  DB -. open a saved entry .-> G
  G -.-> IPC[Planned IPC batches]
  IPC -.-> R[Planned desktop renderer]
  B -. live and recent events .-> Link[Remote link]
  Link --> Mobile[Expo mobile client]
```

## Sources and evidence

- [Windows collector](../native/windows-collector/README.md) emits newline-delimited events. Elevated ETW tracks process, file I/O and TCP activity. Explicit polling can miss short-lived activity. A process key combines device, PID and start time to distinguish reused PIDs.
- [Engine collectors](../packages/engine/src/collectors.ts) provide a process sampler and filesystem watcher. The watcher sees changes and cannot identify the writer directly. FileCorrelator compares recent provider operations with watcher paths. A match is evidence for attribution, never proof of authorship.
- The [Claude hook](../adapters/claude-code/xray-hook.mjs) posts hook JSON to /claude-hook. The [Codex wrapper](../adapters/codex/xray-codex.mjs) maps the noninteractive codex exec JSON stream and posts events to /events. Both use bridge.json for a loopback port and token. The engine includes Claude hook configuration helpers, integration discovery and a Git diff summary helper. Discovery alone does not establish a live stream.

## Processing and replay

[Provider adapters](../packages/engine/src/adapters.ts) map source-specific fields into the [event schema](EVENT_SCHEMA.md). Normalization starts at the source. [Ingestor](../packages/engine/src/ingest.ts) parses and redacts untrusted input, checks provider exclusions and file scope including rename origins, then deduplicates by source_event_id. Its bounded queue flushes to subscribers every 150 ms by default. Gap events can surface loss.

[Event storage](../packages/engine/src/store.ts) writes SQLite batches transactionally and ignores duplicates. Only imports are stored; the live view never writes to it. The independent [graph reducer](../packages/graph/src/index.ts) supports incremental updates and ordered replay to a cutoff. It derives filtered projections, agent lanes, session statistics and state differences. The engine can export JSON and standalone HTML.

## Clients

[The remote package](REMOTE.md) implements a WebSocket server and pairing protocol. A host must start it, approve devices and supply shared snapshots and live events. [Mobile](../apps/mobile/App.tsx) pairs, stores native connection data with SecureStore and requests snapshots and live updates. The [web app](../apps/web/src/App.tsx) demonstrates the product with its own demo data. Desktop IPC, renderer integration and end-to-end host orchestration remain planned in this worktree.
