# Cross-Model Desktop Review (Antigravity)

Scope reviewed on branch `review/desktop`:
- Electron main/preload/service: `apps/desktop/electron/{main,preload,service}.ts`
- Renderer app, hooks, components & styles: `apps/desktop/src/{App.tsx,lib/usePane.ts,lib/colors.ts,lib/api.ts,components/*.tsx,styles/app.css}`
- New pure module: `apps/desktop/src/lib/playback.ts`
- Unit tests: `tests/desktop.test.ts`

Related shared contracts inspected (not modified): `packages/graph/src/index.ts`, `packages/engine/src/integrations.ts`, `packages/engine/src/export.ts`, `packages/engine/src/store.ts`.

---

## Summary

| Area | Critical/High | Medium | Low | Fixed | Not Fixed / Report-Only |
|---|---:|---:|---:|---:|---:|
| Security (Electron / IPC / paths) | 5 | 5 | 3 | 12 | 1 |
| Correctness (playback / state / canvas / timeline) | 3 | 7 | 3 | 11 | 2 |
| Accessibility (keyboard / ARIA / focus / color-independence) | 0 | 6 | 3 | 8 | 1 |

---

## 1. Security Findings

### S1. [HIGH] `XRAY_DEV_URL`, `XRAY_USER_DATA`, and `--smoke` active in packaged builds — **FIXED**
- **Location:** `apps/desktop/electron/main.ts:9-11, 49, 211, 229, 236-256`
- **Issue:** `isDev` (`!!process.env.XRAY_DEV_URL`), `XRAY_USER_DATA`, and `SMOKE` (`--smoke`) were not gated on `!app.isPackaged`. In a packaged app, environment variables could load an arbitrary remote URL with the `xray` preload bridge attached, relax CSP to `'unsafe-inline' 'unsafe-eval'`, redirect `userData`, or trigger `executeJavaScript` + screenshot capture to `XRAY_SMOKE_OUT`.
- **Fix:** Gated `XRAY_USER_DATA`, `isDev`, and `SMOKE` on `!app.isPackaged`, and validated `XRAY_DEV_URL` strictly as an HTTP loopback URL (`localhost` or `127.0.0.1`, no credentials).

### S2. [HIGH] Renderer could authorize arbitrary folders via `xray:saveSetup` without native OS folder picker — **FIXED**
- **Location:** `apps/desktop/electron/main.ts:127-138`
- **Issue:** `xray:saveSetup` accepted any existing directory path supplied by the renderer (e.g., `C:\Users\victim` or `/`). Combined with `hookPreview`/`hookInstall`, a compromised renderer could read or modify `.claude/settings.local.json` in arbitrary folders without the user selecting them in `dialog.showOpenDialog`.
- **Fix:** Maintained an `approvedRoots` set in the main process seeded from persisted `settings.roots` and expanded only by `xray:pickRoot` (native OS dialog). `xray:saveSetup` canonicalizes paths with `realpathSync`, rejects non-approved roots, deduplicates, checks `isRealDirectory` inside `try/catch`, and validates `providers` against `ALLOWED_PROVIDERS`.

### S3. [HIGH] `authorizedRoot` and hook target lacked symlink/canonicalization guards — **FIXED**
- **Location:** `apps/desktop/electron/main.ts:118-123, 162-177`
- **Issue:** `authorizedRoot` used lexical `resolve(p).toLowerCase()` without canonicalizing symlinks (`realpathSync`), and `hookPreview`/`hookInstall`/`hookRemove` did not check whether `.claude` or `.claude/settings.local.json` was a symlink/junction escaping the authorized root. Case-folding unconditionally also conflated distinct paths on case-sensitive POSIX filesystems. `hookProjects` removal used raw `!==` which could leave stale case-mismatched entries on Windows.
- **Fix:** Canonicalized roots via `realpathSync.native` (fallback `realpathSync`), made path comparisons platform-aware, and added `safeHookTarget()` rejecting symlinked `.claude` directories or `settings.local.json` files and verifying canonical containment inside the authorized root. Also rejected shell metacharacters (`"`, `$`, `` ` ``, NUL, CR/LF) in `hookScript`. Normalized `hookProjects` comparisons on install and remove.

### S4. [HIGH] `xray:setRetention(NaN)` bypassed validation and crashed `Date.toISOString()` — **FIXED**
- **Location:** `apps/desktop/electron/main.ts:200-204`
- **Issue:** `typeof days !== "number" || days < 1 || days > 90` evaluates to `false` for `NaN`, allowing `NaN` through into `settings.json` and causing `new Date(Date.now() - NaN * 86400_000).toISOString()` to throw `RangeError`. Fractional numbers also passed.
- **Fix:** Added `isValidRetentionDays()` requiring `typeof x === "number" && Number.isInteger(x) && x >= 1 && x <= 90` in both `xray:saveSetup` and `xray:setRetention`.

### S5. [HIGH] `xray:exportSave` wrote arbitrary renderer content to unvalidated extensions & without preview verification — **FIXED**
- **Location:** `apps/desktop/electron/main.ts:178-192`
- **Issue:**
  1. `o.format` silently coerced invalid values to `"json"`.
  2. `showSaveDialog` result path did not verify the final extension matched `.json`/`.html` (a user typing a quoted executable extension like `"out.ps1"` would write renderer-controlled text there), nor did it reject existing symlinks.
  3. `exportPreview` did not validate individual event items with `parseEvent()`, risking crashes or unredacted data on tampered event objects.
  4. `exportSave` accepted arbitrary `content` up to 200M UTF-16 chars (~400 MB) without verifying it came from `exportPreview`.
- **Fix:** Strictly validated `format === "html" || format === "json"` in both handlers; validated and re-redacted every event in `exportPreview` via `parseEvent()`; cached a bounded ring of recent preview SHA-256 digests (`MAX_RECENT_EXPORTS = 10`) and enforced that `exportSave` only writes recently previewed content (max `64 * 1024 * 1024` chars); verified `extname(r.filePath).toLowerCase() === "." + ext`; refused overwriting symlinks; passed explicit `"utf8"`.

### S6. [MEDIUM] Electron navigation, webPreferences, permissions, and CSP hardening gaps — **FIXED**
- **Location:** `apps/desktop/electron/main.ts:34-49, 209-213`
- **Issue:** Missing `will-redirect` and `will-attach-webview` prevention; missing explicit `nodeIntegrationInWorker: false`, `nodeIntegrationInSubFrames: false`, `allowRunningInsecureContent: false`, `navigateOnDragDrop: false`, `webviewTag: false`; missing `setPermissionCheckHandler(() => false)`; CSP header did not strip existing lowercase `content-security-policy` headers and lacked `script-src 'self'; object-src 'none'; base-uri 'self'; form-action 'none'; frame-ancestors 'none'`.
- **Fix:** Added all explicit `webPreferences`, `will-redirect`, `will-attach-webview`, `setPermissionCheckHandler`, and tightened production/dev CSP headers with case-insensitive replacement.

### S7. [MEDIUM] Weak HTTPS URL validation in `setWindowOpenHandler` and `xray:openExternal` — **FIXED**
- **Location:** `apps/desktop/electron/main.ts:47, 205`
- **Issue:** `/^https:\/\//.test(url)` accepted malformed URLs and credential-bearing URLs (`https://user:pass@host`). `xray:openExternal` silently ignored invalid URLs instead of failing validation.
- **Fix:** Added `isSafeHttpsUrl()` using `new URL()`, enforcing `protocol === "https:"`, non-empty `hostname`, and no `username`/`password`. `xray:openExternal` throws on invalid URLs.

### S8. [MEDIUM] IPC `handle()` checked `event.sender.id` without checking `win.isDestroyed()` or `event.senderFrame` — **FIXED**
- **Location:** `apps/desktop/electron/main.ts:111-116`
- **Issue:** Subframe/destroyed-window edge cases were not rejected explicitly.
- **Fix:** Verified `!win || win.isDestroyed() || event.sender.id !== win.webContents.id` and `event.senderFrame === win.webContents.mainFrame` (when present).

### S9. [MEDIUM] `loadCapture` / `deleteCapture` ID validation allowed arbitrary strings — **FIXED**
- **Location:** `apps/desktop/electron/main.ts:146-152`
- **Issue:** `isStr(id, 64)` allowed arbitrary whitespace/punctuation (not SQL-injectable since `EventStore` uses prepared statements, but overly permissive).
- **Fix:** Added `isCaptureId()` matching `/^[a-zA-Z0-9_-]{1,64}$/`.

### S10. [MEDIUM] `service.ts` `loadSettings()` spread untrusted `settings.json` directly onto `DEFAULTS` — **FIXED**
- **Location:** `apps/desktop/electron/service.ts:59-61`
- **Issue:** Corrupted/tampered types (e.g., `roots: "bad"`, `providers: null`) would crash downstream `.filter()`/`.map()`/`.includes()` calls.
- **Fix:** Added `sanitizeSettings()` validating every field type, bounds, and `ALLOWED_PROVIDERS`.

### S11. [LOW] `preload.ts` `onEvents`/`onStatus` did not validate callback type — **FIXED**
- **Location:** `apps/desktop/electron/preload.ts:26-35`
- **Fix:** Added `if (typeof fn !== "function") throw new TypeError(...)`.

### S12. [LOW] `main.ts` `pendingBatch` grew unboundedly when headless (`--hidden` with `captureOnLaunch`) — **FIXED**
- **Location:** `apps/desktop/electron/main.ts:216-221`
- **Fix:** Do not enqueue renderer live batches when `!win || win.isDestroyed()`, cap queue at 10,000 events, and clear on destroyed window. Events remain persisted in SQLite.

### S13. [LOW] `packages/engine/src/integrations.ts` `hookCommand()` double-quote shell interpolation — **NOT FIXED (outside allowed scope)**
- **Location:** `packages/engine/src/integrations.ts:72-74`
- **Issue:** `node "${hookScript.replace(/\\/g, "/")}"` interpolates `hookScript` inside double quotes without escaping `"`, `$`, or `` ` ``. Mitigated in `apps/desktop/electron/main.ts` via `safeHookTarget()` rejecting those characters before calling preview/install/remove.

---

## 2. Correctness Findings

### C1. [CRITICAL] Out-of-order arrivals silently dropped from graph state in `usePane.ts` — **FIXED**
- **Location:** `apps/desktop/src/lib/usePane.ts:76-82`
- **Issue:** When `evs = [e1(100), e2(200), e3(300)]` were applied (`c.idx = 2`) and an earlier event `e0(50)` arrived, re-sorting shifted `e2(200)` into `evs[2]`. Because `300 >= 200` and `e2` was already in `c.state.seen`, the rebuild condition failed and `e0` was permanently dropped until a manual backward seek.
- **Fix:** Extracted `advanceCursor()` into `apps/desktop/src/lib/playback.ts`, tracked `orderVersion` on `Recording` for any out-of-order insertion, and tracked `lastEventId` on `PlaybackCursor` so any shift at `cursor.idx` (including same-timestamp ties and external `Timeline` mutations) deterministically triggers a checkpoint rebuild.

### C2. [HIGH] Checkpoint `seen` omission caused rebuild thrashing at checkpoint boundaries — **FIXED**
- **Location:** `apps/desktop/src/lib/usePane.ts:76` (interacting with `packages/graph/src/index.ts:88-93`)
- **Issue:** `Timeline`'s `checkpointClone` replaces `s.seen` with an empty `Set`. Seeking to a checkpoint boundary returned a state where `c.state.seen.has(lastApplied.source_event_id)` was `false`, causing `usePane` to erroneously detect a re-sort and rebuild on the next forward step.
- **Fix:** Removed the `c.state.seen.has(...)` check in favor of `orderVersion` and `lastEventId` comparison in `advanceCursor()`.

### C3. [HIGH] Concurrent `start()` race & active-capture deletion/purge corruption — **FIXED**
- **Location:** `apps/desktop/electron/service.ts:73-103`, `apps/desktop/electron/main.ts:148-159`
- **Issue:**
  1. `XRayService.start()` set `this.state = "limited"` only after `await this.startBridge()`, allowing two rapid `xray:startCapture` calls to spawn duplicate `Ingestor`/`FsWatchCollector`/`ProcessSampler` instances.
  2. `xray:deleteCapture` allowed deleting the currently active capture row, orphaning subsequent inserts.
  3. `xray:purge` deleted all `captures` rows while capture stayed running with a dangling `captureId`.
- **Fix:** Added a `starting` guard (`try/finally`) in `service.start()`, refused deleting `service.captureId` while capturing, and cleanly stopped capture before `store.purgeAll()`.

### C4. [MEDIUM] Corrupted UTF-8 mojibake rendered on `GraphCanvas` & tooltip — **FIXED**
- **Location:** `apps/desktop/src/components/GraphCanvas.tsx:122, 211, 217, 221, 293` and `apps/desktop/src/styles/app.css:1`
- **Issue:** Literal mojibake strings (`" Ã—"`, `"âš\u00a0"`, `"â€¦"`, `"Â·"`, `"â€”"`) appeared directly in canvas edge labels, conflict warnings, truncated labels, and tooltips.
- **Fix:** Restored proper UTF-8 characters (`×`, `⚠`, `…`, `·`, `—`).

### C5. [MEDIUM] Missing `win.on("closed")` handler and destroyed-window guards in `main.ts` — **FIXED**
- **Location:** `apps/desktop/electron/main.ts:51, 87, 217-221, 232-233`
- **Issue:** Closing the window when capture was stopped left `win` as a dangling destroyed reference, breaking tray `Show window` and `second-instance` handlers. `window-all-closed` referenced `service.state` without checking `service`. Tray click handler lacked `try/catch`. `batchTimer` was never cleared in `before-quit`, and `gpuTimer` was never cleared in `service.shutdown()`.
- **Fix:** Added `win.on("closed", () => { win = null; })`, `!win.isDestroyed()` / `!win.webContents.isDestroyed()` guards, `try/catch` in tray click, `service?.state`, and timer cleanup in `stop()`/`shutdown()`/`before-quit`.

### C6. [MEDIUM] `FsWatchCollector` project lookup matched prefix siblings — **FIXED**
- **Location:** `apps/desktop/electron/service.ts:85`
- **Issue:** `p.toLowerCase().startsWith(r.toLowerCase())` matched `C:\proj-other\file.ts` against root `C:\proj`.
- **Fix:** Added `isWithinRoot()` requiring a path separator boundary (or exact match).

### C7. [MEDIUM] `nvidia-smi` parsing could populate `gpu` metrics with `NaN` — **FIXED**
- **Location:** `apps/desktop/electron/service.ts:157-162`
- **Fix:** Verified `parts.length >= 4`, non-empty `name`, and `Number.isFinite(...)` for util/memUsed/memTotal/temp before storing `this.gpu`.

### C8. [MEDIUM] `usePane.ts` did not render `t0` on reset, did not clear pulses on rebuild, and did not clamp background-tab `dt` — **FIXED**
- **Location:** `apps/desktop/src/lib/usePane.ts:62-68, 76-83, 117-124, 154-166`
- **Issue:** Non-autoplay recordings opened to an empty canvas until manually scrubbed; pulses from the future kept playing after backward seek; background tabs jumped ahead on resume; `setPlaying(true)` at end did not immediately render `start`; `[...evs].reverse()` copied the whole array per ArrowLeft; huge live-follow jumps emitted 60 pulses; pulse cap ran before expiring old pulses.
- **Fix:** Called `advanceTo(t0, false)` on recording reset and restart-from-end; cleared pulses on rebuild and filtered expired pulses before capping; added `nextPlaybackTime()` clamping `dt` to `[0, 250] ms`; replaced `[...evs].reverse()` with reverse loop `stepEventTime()`; guarded live-follow animation to `delta >= 0 && delta < 2000`; delivered per-event edge IDs via O(1) `onApplied` callback in `advanceCursor()`.

### C9. [MEDIUM] `GraphCanvas.tsx` edge dimming, edge hover, `fit()`, `hit()`, pointer guards, and tooltip clamping — **FIXED**
- **Location:** `apps/desktop/src/components/GraphCanvas.tsx:46-54, 104, 128, 221-241, 271-298`
- **Issue:** Focusing an edge or node left unrelated edges between two neighbors bright; hovering edges never set `hover.current`; `fit()` divided/centered on zero-sized canvas and used `Math.min(...xs)`; pulse lookup was O(edges) per pulse; `hit()` didn't guard null ref or scale hit radius for diamond/hex/square shapes; `onPointerDown` accepted non-primary buttons and lacked `onPointerCancel`; tooltips could overflow canvas edges.
- **Fix:** Extracted `fitCamera()` to `src/lib/playback.ts`; changed edge dimming to `e.id === focus || e.from === focus || e.to === focus`; enabled edge hover; used per-frame `edgeById` `Map` when pulses exist; scaled hit radii by shape; guarded primary button and `setPointerCapture`; clamped tooltip coordinates inside canvas bounds.

### C10. [MEDIUM] `Timeline.tsx` scrub math, right padding mismatch, label-click false selection, and drag-to-select — **FIXED**
- **Location:** `apps/desktop/src/components/Timeline.tsx:93-97, 135-149`
- **Issue:** Narrow containers (`width <= LABEL_W + 14`) divided by zero/`<= 0`, returning `NaN` or flipped times; `onPointerUp` used `r.width - LABEL_W` instead of `W = r.width - LABEL_W - 14`; clicking lane labels selected segments at `start`; finishing a scrub drag triggered segment selection; missing `onPointerCancel` and zero-width canvas guard.
- **Fix:** Extracted `scrubTimeFromX()` and `segmentTolerance()` to `src/lib/playback.ts`; tracked drag movement (`moved > 3px`); ignored clicks where `clientX < rect.left + LABEL_W`; added `onPointerCancel` and `width <= 0` guard.

### C11. [LOW] `App.tsx` keyboard double-step, stale `eventsUpTo` (250ms bucket), and `useMemo` deps — **FIXED**
- **Location:** `apps/desktop/src/App.tsx:99-102, 114-127, 157, 161, 249, 271`
- **Issue:** Global `window` listener intercepted `Space` on focused buttons/checkboxes and double-stepped `ArrowLeft`/`ArrowRight` with `Timeline`'s slider; `eventsUpTo` floored `playhead` to 250ms buckets (stale exports/views after stepping); `filters` and `commands` `useMemo` omitted state/recording ID dependencies; `refresh()` lacked `try/catch`; split-pane demo button passed `[]` in non-bridge mode; `SourcePicker` had dead `hasDemo` ternary.
- **Fix:** Guarded global hotkeys on `defaultPrevented`, form controls, interactive roles, and modifier keys; used exact `fp.playhead` in `eventsUpTo`; updated `filters`/`commands` deps; wrapped `refresh()` in `try/catch`; dynamically imported fixture in split-pane fallback; removed dead ternary.

### C12. [LOW] `colors.ts` unbounded `sessionIndex` map — **NOT FIXED (kept to preserve palette ordering)**
- **Location:** `apps/desktop/src/lib/colors.ts:31`
- **Issue:** Module-level `sessionIndex` grows across recordings and assigns hues by first-seen order rather than session ID hash. Preserved to keep current visual appearance consistent across existing demo sessions.

### C13. [LOW] `App.tsx` shared `fitSignal` across split panes — **NOT FIXED (minor UX)**
- **Location:** `apps/desktop/src/App.tsx:241-251`
- **Issue:** Clicking `Fit` inside one pane fits both panes when split view is active. Acceptable for synchronized exploration.

---

## 3. Accessibility Findings

### A1. [MEDIUM] Sidebar agent rows, type checkboxes, projects, and recordings lacked keyboard activation — **FIXED**
- **Location:** `apps/desktop/src/App.tsx:194, 203, 207, 218`
- **Fix:** Added `role="button"`/`tabIndex={0}` and Enter/Space `onKeyDown` handlers across all four lists, plus `aria-pressed` on project filters and `aria-hidden="true"` on decorative checkbox squares.

### A2. [MEDIUM] `Timeline` slider double-handled arrows and lacked `Home`/`End` — **FIXED**
- **Location:** `apps/desktop/src/components/Timeline.tsx:135`
- **Fix:** Added `e.preventDefault(); e.stopPropagation();` for `ArrowLeft`/`ArrowRight` and added `Home`/`End` jump-to-bounds support.

### A3. [MEDIUM] Fake checkboxes in `Setup` and `SettingsView` were unreachable by keyboard — **FIXED**
- **Location:** `apps/desktop/src/components/Chrome.tsx:47, 62`, `apps/desktop/src/components/Views.tsx:411`, `apps/desktop/src/styles/app.css`
- **Fix:** Replaced clickable `<label><span className="check" /></label>` with real `<input type="checkbox" className="sr-only" />` inside `<label>` with `input:focus-visible + .check` outline styling; added `e.preventDefault()` on Space/Enter for provider checkboxes.

### A4. [MEDIUM] `FilesView` and `NetworkView` interactive rows/treemap cells lacked keyboard access and color-independent swatch labels — **FIXED**
- **Location:** `apps/desktop/src/components/Views.tsx:52, 62, 68-69, 97, 100, 113, 129, 131`
- **Fix:** Added `tabIndex={0}`, Enter/Space handlers, treemap `aria-label`, and `role="img" aria-label={a.label}` on writer/reader/actor color swatches so attribution is never color-only.

### A5. [MEDIUM] `Inspector` clickable relations, agent cards, conflicts, and gaps lacked keyboard access — **FIXED**
- **Location:** `apps/desktop/src/components/Inspector.tsx:39, 182, 271, 287, 294`
- **Fix:** Added `role="button"`, `tabIndex={0}`, and Enter/Space `onKeyDown` handlers (with `preventDefault()` on Space).

### A6. [MEDIUM] Dialogs lacked ARIA modal roles, Escape-to-close, and `CommandPalette` empty-list index guard — **FIXED**
- **Location:** `apps/desktop/src/components/Chrome.tsx:26, 86-98`, `apps/desktop/src/components/Views.tsx:264, 421`
- **Fix:** Added `role="dialog" aria-modal="true"` and descriptive `aria-label` to Setup, hook preview, and export preview modals; added Escape-to-close listeners for preview modals; added `aria-modal="true"` and `if (list.length)` guard on `ArrowDown` in `CommandPalette` (previously set `i = -1` on empty results).

### A7. [LOW] Missing `aria-label` on selects/groups/tabs and `aria-pressed` on Settings toggles — **FIXED**
- **Location:** `apps/desktop/src/App.tsx:212, 228`, `apps/desktop/src/components/Views.tsx:183, 209, 333, 375-377, 396`
- **Fix:** Added `aria-label` on Evidence filter buttons (full words instead of truncated 5-char text), tablist, Compare selects, and Retention select; added `aria-pressed` state tracking for Theme/Contrast/Motion controls; marked sparkline SVGs `aria-hidden="true"`.

### A8. [LOW] `Setup` and `IntegrationsView`/`SettingsView` async actions lacked error feedback — **FIXED**
- **Location:** `apps/desktop/src/components/Chrome.tsx:70`, `apps/desktop/src/components/Views.tsx:271, 414-427`
- **Fix:** Added `try/catch/finally` around `saveSetup` (preventing permanently stuck `busy` button) and `try/catch` around hook install/remove and export preview/save.

### A9. [LOW] Focus trap inside modal overlays — **NOT FIXED**
- **Location:** `apps/desktop/src/components/Chrome.tsx`, `apps/desktop/src/components/Views.tsx`
- **Issue:** Tabbing inside modals/palette can still move focus behind the backdrop. Adding a focus trap and restoring previous focus on close is recommended as a follow-up.

---

## Verification

- `tests/desktop.test.ts` covers `advanceCursor` (forward incremental determinism, checkpoint boundary non-thrashing, out-of-order late arrival silent-drop regression, same-timestamp/external mutation shift detection, recording switch), `stepEventTime`, `clampPlayhead`, `nextPlaybackTime`, `scrubTimeFromX`, `segmentTolerance`, and `fitCamera`.
- Desktop build (`pnpm --filter @xray/desktop build`), TypeScript check (`pnpm --filter @xray/desktop typecheck`), and root test suite (`npx vitest run`) pass.
