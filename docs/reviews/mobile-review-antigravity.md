# Mobile Companion Audit & Polish (Antigravity)

Scope reviewed and updated on branch `feat/mobile-polish`:
- Mobile app & views: `apps/mobile/App.tsx`, `apps/mobile/views.tsx`
- Protocol interop test: `tests/mobile-protocol.test.ts`
- Inspected (not modified): `apps/mobile/index.ts`, `apps/mobile/package.json`, `apps/mobile/README.md`, `apps/mobile/STATUS.md`, `packages/remote/src/{index,protocol}.ts`, `apps/desktop/src/styles/app.css`, `apps/desktop/src/lib/colors.ts`, `apps/desktop/src/components/{Chrome,RemoteCard,Views}.tsx`

---

## Summary

| Area | Findings | Fixed | Notes |
|---|---:|---:|---|
| Protocol interop | 1 | 1 | Added Node-based interop test using `@xray/remote/protocol` (`packages/remote/src/protocol.ts`) and `ws` |
| Design language consistency | 6 | 6 | Matched desktop graphite tokens, provider palette, semantic badges, SVG logo, mono labels, and cards |
| States (empty / loading / error / reconnect) | 6 | 6 | Added explicit connection state machine, snapshot loading indicator, semantic banners, contextual empties, offline snapshot notice |
| Demo / read-only clarity | 2 | 2 | Added unmistakable `DEMO / FIXTURE DATA` banner + per-event `DEMO` badge and persistent `READ-ONLY` header/settings labels |
| Accessibility | 6 | 6 | Added tablist/tab roles, selected/disabled states, live regions, alert roles, progressbars, descriptive labels, inline unpair confirmation |
| Correctness / edge cases | 5 | 5 | Fixed RN 0.88 `StatusBar` type error, validated restored SecureStore payload, guarded replay bounds & SVG edge indices, clamped CPU bar, prevented double QR scan |

---

## 1. Protocol Interop Test (`tests/mobile-protocol.test.ts`)

- **What was missing:** Existing tests in `packages/remote/src/remote.test.ts` and `tests/remote-desktop.test.ts` exercised the remote server directly, but no root-level test verified the exact mobile client entry point (`@xray/remote/protocol` → `packages/remote/src/protocol.ts`) with the mobile app's PRNG setup (`configureRandom`), secret round-trip (`encode`/`decode`), and injected WebSocket factory.
- **Added test coverage:**
  1. Asserts `packages/remote/package.json` exports `"./protocol": "./src/protocol.ts"` and both `apps/mobile/App.tsx` and `apps/mobile/index.ts` import `@xray/remote/protocol`.
  2. Starts `RemoteServer` on `127.0.0.1:0`, loads `ws` from `@xray/remote`'s declared dependency via `createRequire` (no changes to root `package.json` or `vitest.config.ts`), pairs using `parseOffer` and `RemoteClient`, checks the 6-digit fingerprint matches the server's `pairRequest` event, approves via `server.approve(id)`, verifies `hello`, sends `subscribe` + `snapshot_request`, verifies redacted `snapshot` excludes unredacted events, broadcasts a live event and asserts receipt of `events` batch, then sends a disallowed request (`{ t: "command.exec" }`) and verifies the server closes the socket and logs rejection.
  3. Verifies resuming a previously paired mobile identity without a pairing code returns `hello`.

---

## 2. Findings & Fixes (`apps/mobile/App.tsx`, `apps/mobile/views.tsx`)

### Design Language & Brand Consistency
- **Exact tokens aligned with desktop:** `bg #07080B`, `surface #0D0F14`, `surface2 #12151C`, `surface3 #181C25`, hairline border `rgba(255,255,255,0.08)`, `text #E8EAF0`, `muted #8A90A2`, `faint #5B6173`, `live #3DFFA8`, `warn #FFC857`, `error #FF5C7A`, `accent #7AA2FF`.
- **Provider palette completed:** Kept `claude-code #F5A35C`, `codex #3DD6F5`, `antigravity #9B7BFF`, `unattributed #8A90A2`, and added desktop's remaining provider colors (`gemini-cli`, `opencode`, `cursor`, `copilot`, `ollama`, `lmstudio`) plus display names.
- **Header & brand mark:** Replaced plain Codex-blue `X-RAY / MOBILE` text with the desktop geometric SVG `Logo`, crisp `#E8EAF0` wordmark, `MOBILE · READ-ONLY` mono label, and semantic status pill badge (`LIVE` uses `#3DFFA8` instead of Codex blue).
- **Navigation bar:** Replaced multi-row wrapping tab buttons with a compact horizontal `ScrollView` tab bar matching desktop's segmented active tab treatment, including alert count in the `Alerts` tab label.
- **Inputs & buttons:** Replaced reused `s.card` styling on the pairing link `TextInput` with a dedicated dark `#0A0C10` input style, added hairline borders to secondary buttons, added danger styling for `Unpair` / `Cancel pairing`, and styled `Alerts` cards with semantic colors (`error`, `warn`, `info`) rather than Codex blue for every level.

### DEMO Data & Read-Only Guarantees
- **Demo/fixture labeling:** Although `apps/mobile` ships no bundled sample data, a connected desktop could stream `evidence.classification === "fixture"` or demo/fixture sources/captures. Added `isDemoEvent` and `isDemoCapture` helpers that show an unmistakable amber `DEMO / FIXTURE DATA` banner and tag individual synthetic/fixture events with a `DEMO` pill badge and amber-tinted hairline border.
- **Strictly read-only:** Retained read-only protocol usage only (no write/control requests anywhere) and surfaced `READ-ONLY` prominently in the header, Replay card, pairing card, and Settings privacy card.

### Empty, Loading, Error & Reconnect States
- **Connection state machine:** Replaced boolean `online` with `restoring | offline | connecting | awaiting_approval | connected | error`. Header badge and banners reflect the exact state with `ActivityIndicator` during restoring/connecting/pairing.
- **Snapshot loading state:** Tracked `loadingSnapshot` from `hello` until the final `snapshot` page (`more === false`) so tabs show a loading card instead of flashing an empty state.
- **Offline snapshot banner:** When disconnected with cached events in memory, views display an `OFFLINE SNAPSHOT` banner alongside the `Reconnect to desktop` button (hidden while already connecting).
- **Semantic banners & cancel/dismiss:** Replaced plain white `message` text with bordered `Banner` callouts (`info`, `warn`, `error`) with Cancel (while connecting) or Dismiss actions.
- **Contextual empty states:** Upgraded bare `No <name> received yet.` text into centered surface cards with mono kickers, titles, and helpful guidance for Live, Graph, Replay, Changes, Hardware, and Alerts.
- **Settings summary & safe unpair:** Added paired desktop name (rendered as plain text), `host:port`, truncated desktop public key prefix, event/alert/cap stat boxes, privacy summary, and a cross-platform 2-step inline `Unpair` confirmation (`Confirm unpair` / `Cancel`) instead of immediate one-tap key deletion.

### Accessibility
- Added `accessibilityRole="header"` on screen titles, `accessibilityRole="tablist"` / `"tab"` with `accessibilityState={{ selected }}` on navigation tabs, and `accessibilityState={{ selected, disabled }}` + `hitSlop` on `Button`.
- Added `accessibilityRole="alert"` / `accessibilityLiveRegion` on banners and the 6-digit pairing verification code (with digit-by-digit spoken label).
- Added `accessibilityRole="progressbar"` and `accessibilityValue` on loading cards and Hardware CPU bars, plus `accessibilityRole="image"` summary on the Graph SVG.
- Added descriptive labels on Replay range/speed/play/slider controls, feed cards, file change rows, alerts, and connection status badge.

### Correctness & Edge Cases
- **RN 0.88 TypeScript fix:** Removed unsupported `backgroundColor` prop from `<StatusBar barStyle="light-content" />` (failed `tsc --noEmit` on `react-native@0.88.2`).
- **SecureStore validation:** Added `isValidSaved` runtime validation before calling `connect` on restored credentials; wrapped `keyPair.fromSecretKey` and `client.connect` in `try/catch` to show actionable errors instead of unhandled exceptions.
- **QR & link input hardening:** Added `scanLock` ref to prevent duplicate rapid QR callback fires, explicit empty-link feedback, disabled `Pair with link` when input is blank, and `returnKeyType="go"` / `onSubmitEditing`.
- **Replay & Hardware & Graph guards:** Reset/clamped Replay `pos` when frozen event bounds change, disabled Play/Slider when `duration === 0`, clamped CPU bar widths to `0..100%` with `Number.isFinite` checks, formatted timestamps with 24-hour monospace `hour12: false`, and guarded Graph SVG edge endpoint indices (`a < 0 || b < 0`).

---

## 3. Verification

All required checks passed:

| Command | Result |
|---|---|
| `pnpm install` (root) | Passed (`Done in 52.1s`, all 8 workspace projects) |
| `npx vitest run` (root, outside sandbox for symlink & real Windows process snapshot tests) | Passed — **9 test files passed (9), 78 tests passed (78)**, including `tests/mobile-protocol.test.ts` (3 tests) |
| `npx tsc --noEmit` (in `apps/mobile`) | Passed — exit code 0, no errors |
| `npx expo export --platform web` (in `apps/mobile`, with `EXPO_NO_TELEMETRY=1`) | Passed — exit code 0, web bundle exported to `apps/mobile/dist` (gitignored). Note: pre-existing Metro warning about `@noble/hashes/crypto.js` falling back to file-based resolution still appears as documented in `apps/mobile/STATUS.md`. |

### Not Verified
- No physical iOS/Android device run, camera scan, `expo-secure-store` runtime test, or interactive browser check of the web export was performed in this session.
