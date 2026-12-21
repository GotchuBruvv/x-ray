# Cross-Model Review, Round 2 (Antigravity)

Scope reviewed on branch `review/ui-round2` from saved diffs in `.task/diff/*.patch` and full source files:
- Electron main / IPC / local file helpers: `apps/desktop/electron/{programIcon,fileDiff,main,preload}.ts`
- Renderer icons, canvas, timeline, diff UI, and styles: `apps/desktop/src/lib/{icons,iconKey,diff,api}.ts`, `apps/desktop/src/components/{Icon,GraphCanvas,Timeline,DiffButton,Inspector,Chrome,Views}.tsx`, `apps/desktop/src/App.tsx`, `apps/desktop/src/styles/app.css`
- Graph & engine correlation/attribution: `packages/graph/src/index.ts`, `packages/engine/src/{collectors,ingest,export,integrations}.ts`, `packages/schema/src/index.ts`
- MCP server read-only tools reviewed for context: `packages/mcp-server/src/{db,tools}.ts`

---

## Summary

| Area | High | Medium | Low | Fixed | Not Fixed / Report-Only |
|---|---:|---:|---:|---:|---:|
| Electron / IPC / Path & Command Safety | 0 | 2 | 2 | 2 | 2 |
| UI / Icons / Canvas / Timeline / Diff / Theme | 0 | 5 | 4 | 6 | 3 |
| Graph Attribution / Timeline Rebuild / Correlation Eviction | 0 | 2 | 2 | 3 | 1 |

No critical or high-severity security vulnerabilities were found in the round 2 diffs. Existing guards (IPC sender/frame checks, `isSensitivePath`, `MAX_BYTES` bounded reads, `--literal-pathspecs`, `--no-ext-diff`, `--no-textconv`, `core.fsmonitor=false`, `GIT_OPTIONAL_LOCKS=0`, `GIT_TERMINAL_PROMPT=0`, and strict `programIcon` image-name regex) are sound.

---

## 1. Electron / IPC / Path & Command Safety

### E1. [MEDIUM] `diffTarget` aborted on first invalid/missing authorized root — **FIXED**
- **Location:** `apps/desktop/electron/main.ts:226-240`
- **Issue:** In `diffTarget`, `authorizedRoot(configured)` and `realpathSync.native(candidate)` ran outside a `try/catch`. If an earlier entry in `service.settings.roots` was deleted/inaccessible or non-canonical (symlink/junction or casing mismatch), it could throw out of the loop before checking later valid roots, or fail `isSubPath(candidate, configured)` when `candidate` matched the canonical path.
- **Fix:** Wrapped each loop iteration in `try/catch` with `continue`, canonicalized `configured` via `authorizedRoot(configured)`, and matched `candidate` against both `configured` and canonical `root` before checking `realpathSync.native(candidate)`.

### E2. [MEDIUM] `readDiff` lacked direct containment guard, `isFile()` re-check, and pager disabling — **FIXED**
- **Location:** `apps/desktop/electron/fileDiff.ts:23-55`
- **Issue:** `readDiff(root, path)` relied exclusively on callers to reject `path === root` or paths outside `root`, did not re-check `stat.isFile()` after `open()`, compared `realpathSync.native(path) !== path` case-sensitively on Windows, and did not explicitly pass `-c core.pager=cat` / `GIT_PAGER=cat`.
- **Fix:** Added `if (!rel || rel.startsWith("..") || isAbsolute(rel)) throw new Error("Unavailable file")`, added `!stat.isFile()` and platform-aware `samePath` comparison after `open()`, and added `-c core.pager=cat` and `GIT_PAGER: "cat"`.

### E3. [LOW] `programIcon` caches negative results and timeouts until cache exceeds 500 entries — **NOT FIXED (Report-Only)**
- **Location:** `apps/desktop/electron/programIcon.ts:6-25`
- **Issue:** A transient `where.exe` timeout or newly installed program remains cached as `Promise<null>` until `cache.size > 500`, at which point `cache.clear()` evicts all entries at once instead of LRU/oldest eviction.
- **Why not fixed:** Low impact and avoids repeated `where.exe` spawns for missing system binaries.

### E4. [LOW] `readDiff` leaves `core.attributesFile` / `GIT_CONFIG_NOSYSTEM` defaults — **NOT FIXED (Report-Only)**
- **Location:** `apps/desktop/electron/fileDiff.ts:29-33`
- **Issue:** Although `--no-ext-diff`, `--no-textconv`, `core.fsmonitor=false`, and `core.pager=cat` are set, repo-local `diff.*` options (e.g., `diff.orderFile`) are still read from `.git/config`. Setting `GIT_CONFIG_NOSYSTEM=1` is safe, though `diff.orderFile` does not execute commands on its own when ext-diff/textconv/fsmonitor/pager are disabled.

---

## 2. UI, Icons, Canvas, Timeline, Diff Dialog & Theme

### U1. [MEDIUM] Every `<Icon>` subscribed to global `onIconsChanged` (app-wide re-renders) — **FIXED**
- **Location:** `apps/desktop/src/lib/icons.ts:13-50`, `apps/desktop/src/components/Icon.tsx:1-14`
- **Issue:** Every DOM `<Icon>` subscribed to the single global `onIconsChanged` set. Resolving any unrelated `win/*.exe` icon — or rasterizing any canvas bitmap via `iconBitmap()` — forced every `<Icon>` in the UI to re-render, even for static bundled `brand/*`, `program/*`, and `glyph/*` SVGs.
- **Fix:** Added key-scoped `onIconChanged(key, fn)` in `icons.ts` (auto-deleted after resolving or failing). Updated `Icon.tsx` to subscribe only when `name?.startsWith("win/")`, with a render-to-effect guard in case the promise settled before passive effect commit.

### U2. [MEDIUM] `fileIcon` matched extensionless filenames and bare dotfiles against `EXT` — **FIXED**
- **Location:** `apps/desktop/src/lib/iconKey.ts:37-39`
- **Issue:** `n.slice(n.lastIndexOf(".") + 1)` returns the entire filename when no `.` exists. Files named `go`, `c`, `h`, `json`, `md`, `py`, `rs`, `ts`, `css`, `html`, `yaml`, `toml`, or `sql` (with no extension) and bare dotfiles like `.ts` or `.json` received language icons instead of `program/file`.
- **Fix:** Used `const dot = n.lastIndexOf("."); const ext = dot > 0 ? n.slice(dot + 1) : "";`.

### U3. [MEDIUM] `Timeline` never redrew on icon load, resize, or theme change, and used dark-only colors — **FIXED**
- **Location:** `apps/desktop/src/components/Timeline.tsx:1, 41-125`
- **Issue:**
  1. `Timeline` called `iconBitmap(...)` without subscribing to `onIconsChanged`, so brand logos stayed missing on paused/static views until another prop change triggered a redraw.
  2. No `ResizeObserver` triggered redraws when the pane resized.
  3. Grid ticks, lane labels, rails, ghost segments, and the playhead were hardcoded dark-theme light inks (`#D5D9E3`, `#FFFFFF`, `rgba(255,255,255,0.06)`), making light theme illegible.
  4. Monochrome brand SVGs (baked with `INK = "#E8EAF0"`) were drawn directly onto the light canvas with no dark tile behind them.
  5. `l.provider === "unknown"` was passed to `iconBitmap("brand/unknown")`.
- **Fix:** Subscribed to `onIconsChanged`, `ResizeObserver`, and `MutationObserver` on `data-theme`/`data-contrast`; used exact original hex values for dark theme and readable equivalents for light/high-contrast; drew a `#0D0F14` backing tile behind logos in light theme; skipped `l.provider === "unknown"`.

### U4. [MEDIUM] `GraphCanvas` fallback shapes lost the modified-file dot, used `ICON_HALF` for spacing/conflict rings, and had undersized hitboxes when zoomed out — **FIXED**
- **Location:** `apps/desktop/src/components/GraphCanvas.tsx:225-296`
- **Issue:**
  1. When `iconBitmap` returned `undefined`, the fallback shape drew at radius `n.r`, but the conflict ring, warning glyph, and label offset still used `ICON_HALF`, and the orange modified-file indicator dot was omitted entirely.
  2. `hit()` used `n.r * shapeScale` even when zoomed out icons were drawn at `iconHalf(k)` (up to 15 graph units), causing clicks on outer icon edges to miss.
  3. Node labels, selection ring, and error label colors were hardcoded for dark backgrounds, making light theme unreadable.
- **Fix:** Computed `const s = icon ? ICON_HALF : n.r;` for fallback positioning/rings and drew the modified-file dot in both branches; updated `hit()` to include `iconHalf(k) + 2` when `nodeIcon(n)` is non-null; applied light-theme label/stroke colors while preserving exact dark-theme values.

### U5. [MEDIUM] Light theme + high contrast turned borders and text white on white — **FIXED**
- **Location:** `apps/desktop/src/styles/app.css:38-39`
- **Issue:** `:root[data-contrast="high"]` unconditionally set light `--line`, `--line-2`, `--muted`, and `--text-2`, overriding `:root[data-theme="light"]` when both attributes were active.
- **Fix:** Added `:root[data-theme="light"][data-contrast="high"]` immediately after with high-contrast dark values.

### U6. [LOW] `DiffButton` stale `allowed` state on `path` change and unguarded `showModal()` — **FIXED**
- **Location:** `apps/desktop/src/components/DiffButton.tsx:11-26`, `apps/desktop/src/components/Inspector.tsx:182`
- **Issue:** `useEffect` did not reset `allowed` to `false` when `path` changed, and `show()` called `dialog.current?.showModal()` without guarding `dialog.current?.open` or resetting `setDiff(undefined)`. In `Inspector.tsx`, `key={rec.id + n.id}` lacked a separator.
- **Fix:** Reset `setAllowed(false)` on `[path]` change, reset `setDiff(undefined)` and guard `if (!dialog.current?.open)` in `show()`, and changed Inspector key to `` `${rec.id}:${n.id}` ``.

### U7. [LOW] `GraphCanvas` runs an unconditional 60fps `requestAnimationFrame` loop with per-frame allocations — **NOT FIXED (Report-Only)**
- **Location:** `apps/desktop/src/components/GraphCanvas.tsx:90-149`
- **Issue:** `draw()` schedules `requestAnimationFrame(draw)` even when idle, paused, and with `reducedMotion` enabled, and allocates `new Map` / `new Set` objects every frame.
- **Why not fixed:** Pre-existing architecture; changing it to demand-driven rendering is larger than a targeted bug fix.

### U8. [LOW] `iconBitmap` has no `img.onerror` cleanup — **NOT FIXED (Report-Only)**
- **Location:** `apps/desktop/src/lib/icons.ts:55-68`
- **Issue:** If a malformed SVG or data URL ever failed to decode, `bitmaps.get(url)` stays `null` (which safely prevents retry loops, so impact is minimal).

### U9. [LOW] `parseDiff` skips bare empty context lines (`""`) — **NOT FIXED (Report-Only)**
- **Location:** `apps/desktop/src/lib/diff.ts:34-36`
- **Issue:** Standard Git diffs prefix empty context lines with `" "`, but if trailing whitespace is stripped to `""`, `row[0]` is `undefined` and `oldNo`/`newNo` do not advance.

---

## 3. Graph Attribution, Incremental Timeline Rebuild & Correlation Eviction

### G1. [MEDIUM] `evictStaleCorrelation` could retain stale entries forever when `applyEvent` received out-of-order timestamps — **FIXED**
- **Location:** `packages/graph/src/index.ts:103-124, 307-325`
- **Issue:** `evictStaleCorrelation` always broke out of iteration on the first entry with `ts(ev) >= cutoff`, assuming replay order. If a direct caller passed `applyEvent` out-of-order timestamps (e.g., `t = 120s`, then `t = 100s` or `t = 10s`, then `t = 140s`), `t = 10s` was still inserted (because eviction ran before insertion) and `t = 100s`/`10s` stayed stuck behind `t = 120s`. Also, overwriting an existing key in `s.pendingLinks` did not refresh `Map` insertion order.
- **Fix:** Added `putCorrelation` (skips inserting already-expired entries unless a partner exists, refreshes `Map` insertion order via `delete`/`set`, and marks a private `WeakSet<GraphState>` `unsortedCorrelation` when `t < s.lastAt`, propagated by `cloneState`). When `unsortedCorrelation.has(s)` is true, `evictStaleCorrelation` scans the full map instead of breaking early. Sorted `Timeline` replays remain O(1) amortized.

### G2. [LOW] `resolveLaunches` overwrote `s.lastEdge` and lacked deterministic `pid` tie-breaking — **FIXED**
- **Location:** `packages/graph/src/index.ts:227-276`
- **Issue:** `resolveLaunches` called `upsertEdge(..., "OBSERVED_IN", ...)`, overwriting `s.lastEdge` for a `process.start` event's `SPAWNS` edge, and sorted roots only by `a.at - b.at`.
- **Fix:** Added `pid` tie-breaking to the root sort and saved/restored `s.lastEdge` around `resolveLaunches`.

### G3. [LOW] Host sublabel regex could falsely match an IPv6 segment — **NOT FIXED (Report-Only)**
- **Location:** `packages/graph/src/index.ts:404`
- **Issue:** `!new RegExp(\`:${e.links.remote_port}\\b\`).test(host)` works for `1.2.3.4:443`, `127.0.0.1:443 (loopback)`, and `[::1]:443`, but could skip appending `:1` if a bare unbracketed IPv6 literal `::1` appeared with `remote_port: 1`. (Round 2 `ProcessSampler` now brackets IPv6 addresses, mitigating this.)

### Verified Sound (No Bug Found)
- **Per-agent line attribution (`linesAdded`, `linesRemoved`, `linesKnown`):** `upsertEdge` accumulates only the edge actor's lines; `sessionStats` sums only `WRITES`/`MODIFIES` edges for each agent, sets `linesKnown = true` when any write reports a count (including explicit `0`/`0`), and leaves `linesKnown = false` otherwise. `Views.tsx`, `export.ts`, and `mcp-server/src/tools.ts` handle `linesKnown: false` consistently (`"not reported"` / `null`).
- **Incremental `Timeline.rebuildFrom`:** Filters checkpoints strictly before `firstChanged` (`c.index < firstChanged`), clones the preceding checkpoint, and replays forward. All correlation maps (`mutations`, `watchers`, `pendingLinks`, `roots`, `sessions`, `launchEdges`) are copied cleanly in `cloneState`.
- **MCP server scoping (`packages/mcp-server/src/{db,tools}.ts`):** Read-only `DatabaseSync`, newest-first SQL `LIMIT` reversed to chronological order, identical error message for missing vs foreign captures in `--only-session` mode, and `redactHome` / `redactString` applied to overlap results.

---

## 4. Verification & What Could Not Be Verified

### Commands Run
- `pnpm install` — exit 0 (already up to date)
- `npx vitest run` (sandboxed) — 14/16 files passed (117 passed, 1 skipped); 2 failed strictly due to sandbox restrictions (`tests/review.test.ts`: `EPERM` creating Windows junction; `tests/e2e.test.ts`: PowerShell host process enumeration isolated in sandbox).
- `npx vitest run tests/review.test.ts tests/e2e.test.ts` (outside sandbox) — 2/2 files passed (18/18 passed).
- `npx tsc -p tsconfig.json --noEmit` — exit 0.
- `pnpm --filter @xray/desktop build` — exit 0 (`vite build` + `build-main.mjs`).

### What Could Not Be Verified
- Live Electron rendering and visual inspection of light theme, dark theme, high contrast, `win/*.exe` native icons via `where.exe` + `app.getFileIcon`, and the `<dialog>` working-tree diff modal.
- Real-world `GraphCanvas` hit-testing, resize behavior, and `Timeline` icon/theme repainting in a running Chromium/Electron window (no GUI/Playwright run performed).
- `fileDiff.ts` behavior against repositories with non-ASCII paths, nested Git repos, unborn `HEAD`, or symlink/hardlink race attempts under live concurrent edits.
