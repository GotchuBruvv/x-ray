# Cross-Model Collector & Core Review (Antigravity)

Scope reviewed on branch `review/collector`:
- C# (report only, **not modified**): `native/windows-collector/XRay.Collector/{Program,Etw,Events,Poll}.cs` and `native/windows-collector/XRay.Collector.Tests/Tests.cs`
- TypeScript: `packages/schema/src/index.ts`, `packages/engine/src/ingest.ts`, `packages/engine/src/collectors.ts`

Reference contract: `docs/EVENT_SCHEMA.md`.

---

## Findings

### 1. [CRITICAL] Cross-component schema mismatch rejects 100% of C# collector events
- **Location:** `packages/schema/src/index.ts:73-84` and `native/windows-collector/XRay.Collector/Events.cs:88-90`
- **Failure scenario:** `Events.Emit` always serializes all 9 `links` properties, emitting explicit JSON `null` for `pid`, `ppid`, `image`, `remote_addr`, `remote_port`, and `local_port` whenever absent (e.g., `process.start` emits `"remote_addr":null,"remote_port":null,"local_port":null`; `fallback.fs`, `adapter.status`, and `capture.gap` emit `null` for all six). `EventSchema.links` uses `.optional()` (accepting `undefined`, **not** `null`) for those six fields. As a result, `parseEvent()` and `Ingestor.push()` reject **every single event** from `native/windows-collector` as `rejectedInvalid`.
- **Suggested fix:**
  - **TypeScript (fixed):** Update `EventSchema.links` numeric and string fields to `.nullable().optional()` (using `nstr.optional()` for `image`/`remote_addr` and `z.number().int().nullable().optional()` for `pid`/`ppid`/`remote_port`/`local_port`).
  - **C# (recommended):** Consider omitting null optional `links` properties (`JsonIgnoreCondition.WhenWritingNull`) if `EVENT_SCHEMA.md` expects omission, or document nullable `links` fields explicitly in `docs/EVENT_SCHEMA.md`.

### 2. [CRITICAL] `HookBridge` `/events` bypasses validation & redaction, emits partial batches on error, and returns `204` for unknown routes
- **Location:** `packages/engine/src/collectors.ts:278-295`
- **Failure scenario:**
  1. `POST /events` casts arbitrary parsed JSON via `(Array.isArray(payload) ? payload : [payload]) as XEvent[]` without calling `parseEvent()`. An unredacted event (containing bearer tokens, API keys, or `.env` paths) is forwarded straight to `this.emit(e)` and inserted into `this.correlator`.
  2. If a batch contains `[validEvent, null]`, `validEvent` is emitted before `this.correlator.remember(null)` throws `TypeError`, causing a `400` response after partial side effects.
  3. Prefix matching (`route.startsWith("/events")`, `route.startsWith("/claude-hook")`) accepts `/eventsfoo` and silently returns `204 No Content` for unknown paths like `/wrong`.
  4. `body.length > 256 * 1024` measures UTF-16 code units rather than UTF-8 bytes (allowing ~1 MB payloads of 4-byte characters), and `req.destroy()` drops the connection instead of sending `413`. No batch-count limit exists.
- **Suggested fix (fixed in TypeScript):** Parse the URL pathname for exact matching (`/claude-hook` and `/events`, else `404`), track incoming body size in UTF-8 bytes and respond `413` on overflow, cap batch size (1000 events), validate and redact every `/events` item via `parseEvent()` before emitting any item (return `400` if any item is invalid so no partial batch escapes).

### 3. [HIGH] `Etw.cs` leaks kernel ETW sessions on crash/force-kill and collides on PID reuse
- **Location:** `native/windows-collector/XRay.Collector/Etw.cs:11-24, 27, 86`
- **Failure scenario:** Cleanup relies on `AppDomain.CurrentDomain.ProcessExit` and `finally`. If the collector is killed via `TerminateProcess` / `taskkill /F` / Node `ChildProcess.kill()`, receives `CTRL_CLOSE_EVENT`, or suffers a native crash / `FailFast`, `ProcessExit` never executes. The `XRay-Collector-<pid>` kernel session stays active in the OS until reboot or manual `logman stop`, exhausting Windows' finite concurrent system logger limit (8 sessions on Win10/11). On restart, no stale `XRay-Collector-*` sessions are reaped; if the OS reuses the crashed process's PID, `NoRestartOnCreate` causes startup to fail with `ERROR_ALREADY_EXISTS`. Setting `StopOnDispose = false` initially and toggling it based on `session.IsActive` is also fragile if `IsActive` reports false for a partially initialized kernel session.
- **Suggested fix (C# report only):** Add a startup reaper that stops orphaned `XRay-Collector-*` sessions whose owning PID no longer exists (or is not `xray-collector`), include a nonce/instance suffix in the session name alongside the PID, register a native `SetConsoleCtrlHandler` for `CTRL_CLOSE_EVENT`/`CTRL_SHUTDOWN_EVENT`, and consider `StopOnDispose = true` (or explicit `session.Stop(noThrow: true)`) since `NoRestartOnCreate` never attaches to another live session. Note: a supervisor process or Windows Job Object / watchdog is required to clean up after an outright `TerminateProcess`.

### 4. [HIGH] `Etw.cs` `ProcessStop`, `FileOp`, and `Tcp` mishandle PID reuse and drop kernel timestamps
- **Location:** `native/windows-collector/XRay.Collector/Etw.cs:54-77`
- **Failure scenario:**
  1. In `k.ProcessStop`, `all.Remove(e.ProcessID, out var p)` removes whichever process currently occupies `e.ProcessID`. If process A (pid 500) stops and its `ProcessStop` is delayed/dropped while process B (pid 500) starts and overwrites `all[500]`, A's delayed `ProcessStop` deletes **B** and emits a bogus `process.exit` for **B**.
  2. Real-time ETW events are delivered in delayed batches. `FileOp` and `Tcp` call `Find(e.ProcessID)` against the *current* `all` table at dispatch time, misattributing late events from exited process A to newly spawned PID-reused process B (wrong `provider` and `process_key`).
  3. Neither `FileOp` nor `Tcp` passes `occurred: e.TimeStamp`, so `occurred_at` records `DateTime.UtcNow` (dispatch time) instead of the actual kernel event time, worsening cross-stream ordering and PID-reuse diagnostics.
- **Suggested fix (C# report only):** Keep a bounded recently-exited list keyed by PID with `[start, exit]` intervals, match `ProcessStop` by `UniqueProcessKey`/image/start-time (`p.Start <= stopTime`), resolve `FileOp`/`Tcp` PIDs against the event's `e.TimeStamp`, and pass `occurred: e.TimeStamp` (explicitly treated as UTC or converted safely) to `Emit`/`FileEvent`.

### 5. [HIGH] `Etw.cs` file events break on NT device paths, risk null dereference, and mislabel `FILE_OVERWRITE`
- **Location:** `native/windows-collector/XRay.Collector/Etw.cs:58-63` and `Events.cs:45-52`
- **Failure scenario:** Kernel `FileIO`/`FileIOInit` events frequently emit NT device paths (`\Device\HarddiskVolume3\...`) rather than Win32 drive paths (`C:\...`). `Path.IsPathFullyQualified(@"\Device\HarddiskVolume3\...")` returns `false`, silently dropping valid in-root file events. If `e.FileName` is ever `null`, `Path.IsPathFullyQualified(null)` throws `ArgumentNullException`, terminating the collector. Additionally, `(int)e.CreateDisposition is 1 or 4 ? "open" : "create"` maps `FILE_OVERWRITE` (`4`) to `"open"` instead of `"write"`/`"create"`, and emits `FileIOCreate` (a pre-completion request) as `status: "observed"` with `confidence: "exact"` even when the open fails with `ACCESS_DENIED` or `NAME_NOT_FOUND`.
- **Suggested fix (C# report only):** Guard `string.IsNullOrEmpty(path)`, build a startup volume-map via `QueryDosDevice` to translate `\Device\HarddiskVolumeN\...` to Win32 paths before `Allowed()`, map `CreateDisposition == 4` (`FILE_OVERWRITE`) to `"write"` (and `0`/`3`/`5` honestly), and mark pre-completion requests as `status: "attempted"` (or correlate with `FileIOOpEnd`).

### 6. [HIGH] C# `Events.cs` lacks sensitive-path filtering, has weak secret redaction, and hardcodes `privacy.redacted = true`
- **Location:** `native/windows-collector/XRay.Collector/Events.cs:40-44, 54-61, 87`
- **Failure scenario:**
  1. `Events.FileEvent` has no sensitive-path check (`isSensitivePath` equivalent). Paths to `.env`, `.ssh/id_rsa`, `credentials.json`, `.npmrc`, `*.pem`, `*.key`, etc. inside an authorized root are emitted verbatim in `resource.id`, `resource.display`, and `links.path_from`.
  2. `Events.Secrets` only matches `Bearer <tok>`, `sk-...`, `ghp_...`, and `(--token|\w*KEY)=...`. It leaks `gho_`/`ghu_`/`ghs_`/`ghr_`/`github_pat_`, AWS keys (`AKIA...`), Slack tokens (`xox*-...`), JWTs (`eyJ...`), `PASSWORD=`/`SECRET=`/`TOKEN=`/`PASS=`/`PWD=`, space-separated `--token <val>`, `--password`/`--secret`/`--api-key`, URL query parameters (`?token=`, `?api_key=`, `?sig=`, `?q=`), and URL userinfo (`https://user:pass@host`).
  3. Only `detail` passes through `Redact()`; `resource.id` and `links.path_from` are unredacted, yet `privacy.redacted` is hardcoded `true`.
- **Suggested fix (C# report only):** Mirror the TypeScript `SENSITIVE_PATH` and `SECRET_PATTERNS` rules in `Events.cs`, redact/suppress sensitive paths before emitting (including `links.path_from`), and run `Redact()` on `resource.id`/`display`/`links.path_from` as well.

### 7. [HIGH] C# `Events.Allowed` is purely lexical (symlink/junction escape, 8.3 and `\\?\` mismatches)
- **Location:** `native/windows-collector/XRay.Collector/Events.cs:45-52`
- **Failure scenario:** A directory junction or symlink at `C:\authorized\link` pointing to `C:\Users\victim\.ssh` passes `Path.GetFullPath()` and leaks file events outside the authorized root (acknowledged as a known limitation in `README.md`). Additionally, 8.3 short paths (`C:\USERS\ABCDEF~1\...`) and `\\?\` extended-length prefixes are not normalized, causing both missed matches (dropped valid events) and prefix mismatches.
- **Suggested fix (C# report only):** Resolve the final path via `GetFinalPathNameByHandle` / `FileSystemInfo.ResolveLinkTarget(returnFinalTarget: true)` (walking up to the deepest existing ancestor for deleted files), normalize `\\?\` prefixes and expand 8.3 names, and verify containment against similarly canonicalized roots.

### 8. [HIGH] C# `Events.Emit` violates dedup contract and overstates `evidence.confidence`
- **Location:** `native/windows-collector/XRay.Collector/Events.cs:78, 85-86`
- **Failure scenario:**
  1. `source_event_id = $"{source}:{uuid}"` assigns a random GUID on every event instead of a stable deduplication key (`docs/EVENT_SCHEMA.md`: `"<source>:<stable id for dedup>"`). Restarting the collector or replaying snapshots duplicates every running process and established connection in `EventStore`.
  2. `confidence = p?.Provider == null ? "unknown" : p.Inherited != null ? "probable" : "exact"` claims `"exact"` for heuristic image-name matching (`codex.exe`, `cursor.exe`, `gemini.exe`, etc.) and for 1-second polled snapshots (`Poll.cs`), directly contradicting `README.md` ("Image names identify providers heuristically... Neither image names nor parentage prove which agent initiated an action").
- **Suggested fix (C# report only):** Derive deterministic `source_event_id` values (e.g., `process_key:start`, `process_key:exit`, or stable connection/sequence keys) and downgrade heuristic image-name matches and polled interval transitions to `"probable"` (or reserve `"exact"` for verified binary signature / kernel process identity only).

### 9. [HIGH] `Poll.cs` PID-reuse TOCTOU race when resolving parent PID
- **Location:** `native/windows-collector/XRay.Collector/Poll.cs:54-62`
- **Failure scenario:** `Snapshot` reads `proc.StartTime` (line 55), then calls `OpenProcess(0x1000, false, proc.Id)` (line 61). If `proc.Id` exits and is immediately reused by another process between those two calls, `NtQueryInformationProcess` queries the **new** process's `InheritedFromUniqueProcessId` and pairs it with the **old** process's `StartTime` and `ProcessName`, poisoning the process tree and inherited provider attribution.
- **Suggested fix (C# report only):** Open the process handle first and query both creation time (`GetProcessTimes`) and parent PID (`NtQueryInformationProcess`) from that single handle (or re-verify `StartTime` matches after querying the parent).

### 10. [HIGH] `Ingestor` allows sensitive paths, relative paths, symlink escapes, out-of-scope `links.path_from`, and spoofed `source: "fixture"`
- **Location:** `packages/engine/src/ingest.ts:20-30, 58-87`
- **Failure scenario:**
  1. **Sensitive-path bypass when `cwd` is in `roots`:** `Ingestor.push` calls `parseEvent()` (which runs `redactEvent()`) *before* `this.allowed()`. `redactEvent()` rewrites `C:/outside/.env` to `"sensitive:<hash>"`. Then `allowed()` tests `isSensitivePath("sensitive:<hash>")` (`false`) and `inScope("sensitive:<hash>", [process.cwd()])`. On both POSIX and Windows, `path.resolve("sensitive:<hash>")` resolves inside `process.cwd()` (verified on Windows: `D:\xray-wt\review\sensitive:abc123`), so `inScope()` returns **`true`**, silently accepting and storing sensitive-file events even from outside authorized roots.
  2. **Relative-path bypass:** `inScope()` never checks `isAbsolute(path)`. Relative paths like `"foo.ts"` sneak in whenever `process.cwd()` is an authorized root.
  3. **Symlink/junction escape:** `inScope()` uses purely lexical `path.resolve()` without resolving real paths via `realpathSync`. A symlink or Windows junction `<root>/link -> /etc` (or `C:\outside`) passes `inScope("<root>/link/secret.txt", [root])`.
  4. **`links.path_from` unchecked:** A `file.rename` event with `resource.id = "<root>/ok.txt"` and `links.path_from = "C:/outside/secret.txt"` or `"<root>/.env"` passes `allowed()`, persisting the unauthorized/sensitive source path.
  5. **Spoofed `source: "fixture"` bypass:** `if (e.source === "fixture") return true;` trusts an untrusted event field, letting any collector or `/events` caller bypass both `isSensitivePath` and `inScope` completely.
- **Suggested fix (fixed in TypeScript):**
  - Require `isAbsolute(path)` in `inScope()`.
  - Canonicalize both `path` and each root in `inScope()` by walking up to the deepest existing ancestor and resolving via `realpathSync.native` (fallback `realpathSync`), handling deleted/uncreated targets while blocking symlink/junction escapes.
  - In `Ingestor.allowed()`, reject `e.resource.id.startsWith("sensitive:")`, also enforce `isSensitivePath` / `sensitive:` / `inScope` on `e.links?.path_from`, and gate fixture scope bypass behind an explicit `ScopeConfig.allowFixture?: boolean` option (default `false`) plus `e.evidence.classification === "fixture"`.

### 11. [HIGH] `redactEvent` leaks sensitive paths and secrets in `links.path_from`; `SENSITIVE_PATH` uses cross-segment `.*`
- **Location:** `packages/schema/src/index.ts:142, 148-159`
- **Failure scenario:**
  1. When a file is renamed from `.env` or `.ssh/id_rsa` to `tmp.txt`, `resource.id` is `tmp.txt` (not sensitive), so `redactEvent()` leaves the full raw path `.env` / `.ssh/id_rsa` unredacted inside `links.path_from`. Secrets embedded in `links.path_from` are likewise unredacted.
  2. `SENSITIVE_PATH` uses `.*\.pem|.*\.pfx|.*\.key` inside `(^|[\\/])(...)([\\/]|$)`. Because `.*` crosses path separators, it exhibits quadratic backtracking on long paths with many slashes and matches unrelated nested paths whose ancestor happens to end with `.key`.
- **Suggested fix (fixed in TypeScript):** Redact `out.links.path_from` via `redactString()` and hash/mask it (`"sensitive:" + hashString(...)`) when `isSensitivePath(out.links.path_from)` matches; replace `.*` with `[^\\/]*` in `SENSITIVE_PATH`.

### 12. [HIGH] `FileCorrelator.remember` stores `file.read`/`file.open` (false attribution) and can grow unbounded
- **Location:** `packages/engine/src/collectors.ts:27-43, 92`
- **Failure scenario:**
  1. `FileCorrelator.remember(e)` caches every `resource.type === "file"` event, including `file.read` and `file.open`. When an agent merely reads `foo.ts` and the user or another tool modifies `foo.ts` within 3 seconds, `FsWatchCollector` correlates the write with the read event and attributes the modification to that agent as `inferred`/`probable`.
  2. Above 5,000 entries, pruning only deletes entries older than `windowMs * 4` (12s). During heavy churn (builds, `git checkout`) touching >5,000 distinct files inside 12s, nothing is evicted, memory grows without bound, and every `remember()` performs an O(N) scan (O(N²) total).
- **Suggested fix (fixed in TypeScript):** Restrict `remember()` to mutating kinds (`file.create`, `file.write`, `file.rename`, `file.delete`), delete-before-set on refresh so `Map` insertion order reflects recency, prune expired entries when size exceeds `maxEntries` (5000), and evict oldest entries if still over the cap.

### 13. [HIGH] `ProcessSampler.onSnapshot` crashes on `null` snapshots or non-finite `CreationDate` timestamps
- **Location:** `packages/engine/src/collectors.ts:170-172, 197`
- **Failure scenario:** If `PS_LOOP` encounters an inaccessible system process with a null `CreationDate`, `t` is serialized as `null` (or missing). `onSnapshot` only checks `typeof p.ProcessId === "number"`, so `new Date(Number(key.split(":").pop())).toISOString()` throws `RangeError: Invalid time value` and crashes the collector. Valid JSON primitives like `"null"` cause `snap.procs` to throw `TypeError`.
- **Suggested fix (fixed in TypeScript):** Guard `!snap || typeof snap !== "object"` and filter process rows to require `typeof p.ProcessId === "number"`, `typeof p.ParentProcessId === "number"`, `typeof p.Name === "string"`, and `typeof p.t === "number" && Number.isFinite(p.t)`.

### 14. [MEDIUM] `Etw.cs` startup/shutdown races, missing `EventsLost` reporting, null `ImageFileName`, and unbounded `all` map
- **Location:** `native/windows-collector/XRay.Collector/Etw.cs:37, 48, 81-82`
- **Failure scenario:**
  1. `Poll.Snapshot(new())` executes *after* `EnableKernelProvider(...)`, risking duplicate `process.start` events for processes launched in the gap.
  2. `stop.Register(() => source.StopProcessing())` called right before `source.Process()` can fire before `Process()` starts its loop, leaving `Process()` blocked.
  3. `source.EventsLost` is never checked or emitted as `capture.gap`, so kernel buffer loss under system-wide `FileIO` + `FileIOInit` + `NetworkTCPIP` is silent. Lost `ProcessStop` events also leak dead entries in `all` until PID reuse.
  4. `Path.GetFileName(e.ImageFileName)` is not null-guarded (`null` causes `NullReferenceException` in `Proc.Identify`).
- **Suggested fix (C# report only):** Snapshot before/with rundown correlation, check `stop.IsCancellationRequested` after registering the callback, periodically report `source.EventsLost` deltas as `capture.gap`, null-guard `e.ImageFileName`, and prune/bound `all` or reconcile against OS processes.

### 15. [MEDIUM] `Poll.cs` IPv6 crash when disabled, unbounded `GetExtendedTcpTable` retry, noisy `FileSystemWatcher`, and `Metrics.Sample` edge cases
- **Location:** `native/windows-collector/XRay.Collector/Poll.cs:25-39, 71-80, 145-149`
- **Failure scenario:**
  1. If IPv6 is disabled on the host, `GetExtendedTcpTable(..., family: 23, ...)` throws `Win32Exception` and crashes the entire collector instead of skipping IPv6. The `while (... == 122)` loop has no retry cap, and `count * stride + 4 <= data.Length` is not checked.
  2. `FileSystemWatcher` uses the default 8 KB `InternalBufferSize` and watches `node_modules`, `.git`, `bin`, `obj`, `dist`, etc. (no ignore filter unlike TS `FsWatchCollector`), quickly overflowing and emitting `capture.gap` without identifying which root overflowed.
  3. `Metrics.Sample` divides by `Stopwatch.GetElapsedTime(...).TotalSeconds` without guarding `<= 0` (yielding `cpu_percent=NaN`/`Infinity`), and encodes working set in `operation.bytes` + CPU in `operation.detail` rather than `EventSchema`'s `operation.working_set` / `operation.cpu_pct`.
  4. An `IOException` on a broken stdout pipe inside a `FileSystemWatcher` ThreadPool callback terminates the process unhandled.
- **Suggested fix (C# report only):** Handle IPv6 unsupported errors gracefully, cap resize retries and validate buffer bounds, increase `InternalBufferSize` and skip common build/VCS dirs, include the root in `capture.gap`, guard `elapsed <= 0`, populate `operation.working_set`/`cpu_pct`, and catch pipe `IOException` to trigger clean cancellation.

### 16. [MEDIUM] `ProcessSampler` overstates `confidence: "exact"` and omits `links` on `network.close`, plus pipe/buffer hazards
- **Location:** `packages/engine/src/collectors.ts:150-160, 204, 213, 224, 227, 235`
- **Failure scenario:**
  1. Heuristic image-name matches, sampled `process.exit` (accurate only to ~2s), and `network.close` (even for descendant processes whose `network.connect` was `"probable"`) are labeled `confidence: "exact"`. `network.close` omits `links` (`pid`, `image`, `remote_addr`, `remote_port`, `local_port`).
  2. `this.timer = setInterval(() => this.ps?.stdin?.write("\n"), ...)` has no `stdin` `error` listener (risking unhandled `EPIPE`) and can queue unbounded newlines if CIM hangs. `this.buf` has no length cap for malformed lines without `\n`.
  3. `source_event_id: net:${id}` collides if the same process reconnects on the same ephemeral port, silently dropping the second `network.connect`.
- **Suggested fix:** Use `"probable"` for heuristic/descendant/sampled events, copy `links` onto `network.close`, guard `stdin` writes with an error handler and in-flight flag, bound `this.buf`, and include a connection generation or timestamp in `source_event_id`.

### 17. [MEDIUM] `FsWatchCollector` follows symlinks via `statSync`, overwrites `error` state, and drops `capture.gap`
- **Location:** `packages/engine/src/collectors.ts:62-68, 84`
- **Failure scenario:** `statSync(full)` follows symlinks inside the root, potentially leaking the existence and byte size of a target file outside authorized roots (and misclassifying broken symlinks as `file.delete`). If root #1 fails to watch (`state = "error"`) and root #2 succeeds, line 68 overwrites `state` to `"limited"`. Watcher errors do not emit `capture.gap`.
- **Suggested fix:** Use `lstatSync(full)` (skip symlinks or refuse to inspect targets outside scope), preserve error status if any root fails (or track per-root state), and emit a `capture.gap` event on watcher error.

### 18. [MEDIUM] `HookBridge` leaves stale `bridge.json` on `stop()`, writes non-atomically, and relies on `chmod` no-op on Windows
- **Location:** `packages/engine/src/collectors.ts:298-316`
- **Failure scenario:** `stop()` closes the server without removing `bridge.json` or clearing `this.info`, leaving a stale token and dead port on disk. `writeFileSync` is non-atomic, and `chmodSync(p, 0o600)` is a no-op on Windows (if `appDataDir` is ever placed in a shared location, local users can read the token).
- **Suggested fix:** Write atomically (temp file + rename), verify/restrict ACLs if `appDataDir` is non-profile, and clean up `bridge.json` on `stop()` (fixed cleanup on `stop()` in this change set as part of `HookBridge` hardening).

### 19. [MEDIUM] `parseEvent` size check uses UTF-16 length and skips objects; `SECRET_PATTERNS` misses `Basic` auth and JSON secrets
- **Location:** `packages/schema/src/index.ts:95-96, 116-127`
- **Failure scenario:** A 16,384-character string of 4-byte UTF-8 characters is ~64 KB and passes `input.length > MAX_EVENT_BYTES`. Pre-parsed object inputs bypass `MAX_EVENT_BYTES` entirely. `SECRET_PATTERNS` misses `Authorization: Basic ...`, JSON-encoded `"password":"..."` / `"token":"..."`, and lowercase `api_key=...`.
- **Suggested fix:** Measure `Buffer.byteLength(input, "utf8")`, optionally cap serialized object size, and expand `SECRET_PATTERNS` to cover `Basic` headers, JSON key/value secrets, and case-insensitive `*_key`/`*_token`/`*_secret`/`*_password=` assignments.

### 20. [MEDIUM] `Ingestor.seen` eviction causes GC stalls; `pendingGap()` resets counter unconditionally
- **Location:** `packages/engine/src/ingest.ts:65, 89-105`
- **Failure scenario:** `[...this.seen].slice(-100_000)` allocates a 200k-element array and rebuilds a 100k `Set` synchronously on the hot path. In `flush()`, `reportedDrops` is incremented before calling listeners; if no listener is registered or a listener throws, the `capture.gap` notice is lost. `pendingGap()` also hardcodes `device_id: "local"`.
- **Suggested fix:** Evict oldest entries incrementally using `Map`/`Set` iteration, only mark `reportedDrops` after dispatching when at least one listener exists, and accept a configurable `deviceId`.

### 21. [LOW] Minor issues across C# and TypeScript
- `native/windows-collector/XRay.Collector/Events.cs:11-16`: `Proc.Identify` is missing `"ollama app"` (present in TS `IMAGE_PROVIDER` at `packages/schema/src/index.ts:249`).
- `native/windows-collector/XRay.Collector/Events.cs:18-35` & `Poll.cs:66`: `Proc.Resolve` mutates `Provider`/`Inherited` in place during `Dictionary.Values` iteration, making the `Inherited` reason string depend on iteration order (`descendant of cmd.exe` vs `descendant of claude.exe`).
- `native/windows-collector/XRay.Collector/Program.cs:23, 33`: `--duration 2147483647` throws `OverflowException` in `TimeSpan.FromSeconds` (exits 1 instead of usage error 2); `Console.CancelKeyPress` does not catch `CTRL_CLOSE_EVENT`.
- `packages/engine/src/collectors.ts:120, 138`: Dead `PerfRow` interface and unused `lastCpu` map.
- `packages/engine/src/collectors.ts:224`: IPv6 addresses formatted as `::1:5432` instead of `[::1]:5432`.
- `packages/engine/src/collectors.ts:76`: `full.toLowerCase()` debounce key collapses distinct files on case-sensitive POSIX filesystems.
- `packages/schema/src/index.ts:77-81`: `EventSchema.links` permits negative PIDs and ports outside `0..65535`.
- `packages/schema/src/index.ts:161-169`: `hashString` is a 53-bit non-cryptographic hash; known paths can be checked offline by guessing against the hash.

---

## Summary of Direct TypeScript Fixes Applied

Per task instructions, only unambiguous **critical/high** TypeScript bugs were fixed (C# code was **not** modified). Regression tests are in `tests/review.test.ts`:
1. `packages/schema/src/index.ts`: Nullable optional `EventSchema.links` fields (Finding #1); `links.path_from` redaction & sensitive-path masking, plus `[^\\/]*` fix in `SENSITIVE_PATH` (Finding #11).
2. `packages/engine/src/ingest.ts`: `inScope()` rejects relative paths and canonicalizes symlinks/junctions via deepest-existing-ancestor `realpathSync`; `Ingestor.allowed()` rejects `sensitive:` resource IDs, validates `links.path_from`, and gates fixture bypass behind `ScopeConfig.allowFixture` (Finding #10).
3. `packages/engine/src/collectors.ts`: `HookBridge` exact routing (`404`), UTF-8 byte body cap (`413`), batch size cap, full `parseEvent()` validation/redaction before emitting `/events`, and `bridge.json` removal on `stop()` (Findings #2, #18); `FileCorrelator.remember()` ignores `file.read`/`file.open` and bounds memory with recency eviction (Finding #12); `ProcessSampler.onSnapshot()` guards against `null` snapshots and non-finite `t` timestamps (Finding #13).

---

## What Was Checked and Found Fine

- **C# `Program.cs`:** Argument parsing rejects duplicate flags, missing values, unknown flags, non-positive integers, and non-existent roots with exit code 2. Non-elevated ETW emits a single `permission_required` `adapter.status` error and exits 3 before attempting session creation. Stdin stop-command JSON parsing catches malformed JSON cleanly and cancels on EOF.
- **C# `Events.cs`:** `RegexOptions.NonBacktracking` protects `Events.Secrets` against ReDoS. `Events.Emit` locks `output` before writing and flushing, preventing interleaved NDJSON lines across `FileSystemWatcher` and main threads. `FileEvent` strips `from` when renaming from outside an authorized root into an authorized root.
- **C# `Etw.cs`:** `Cleanup` is guarded by a `gate` lock and `disposed` flag, preventing double-dispose races between `ProcessExit` and `finally`. In `ProcessStart`, `if (actual <= start) start = actual;` avoids substituting a later PID-reused process's start time.
- **C# `Poll.cs`:** `MIB_TCPROW_OWNER_PID` (stride 24, state at 0, PID at 20) and `MIB_TCP6ROW_OWNER_PID` (stride 56, state at 48, PID at 52) offsets and little-endian/network-byte-order port decoding via `ReadUInt16BigEndian` match Windows `tcpmib.h`. `PROCESS_BASIC_INFORMATION` `IntPtr[6]` layout (`info[5]` = `InheritedFromUniqueProcessId`) matches x86/x64. `Connection` record includes `Key` (`device:pid:start`), preventing false reuse collisions on identical 4-tuples. `Metrics.Sample` re-verifies `StartTime` on the opened `Process` handle before reading `WorkingSet64` and `TotalProcessorTime`. `watchers` are always disposed in `finally`.
- **TS `collectors.ts`:** `FsWatchCollector` matches `IGNORE_DIRS` against the relative path (not the root path) and cleans up all watchers and debounce timers in `stop()`. `ProcessSampler.resolveOwner` uses start-time `process_key`, rejects `parent.t > p.t` (PID reuse), and bounds recursion at `depth > 32`. `HookBridge` binds strictly to `127.0.0.1`, rejects `Origin` headers (blocking browser CSRF), rejects non-`POST` methods, and uses `timingSafeEqual` for token comparison.
- **TS `schema/src/index.ts`:** `parseEvent` never throws on malformed JSON or invalid shapes. `redactEvent` clones input (no caller mutation) and redacts `operation.detail` before slicing to 512 chars so secrets spanning the boundary are not partially exposed. `EventSchema` rejects `NaN`/`Infinity` and caps individual strings at 2048 chars.
- **TS `ingest.ts`:** `Ingestor.push` checks `excludeProviders` before persistence, enforces a bounded queue (`maxQueue`), and emits a visible `capture.gap` event on overflow rather than dropping silently.
