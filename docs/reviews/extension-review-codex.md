# X-RAY browser extension review

Branch `review/extension`. Locations refer to the reviewed worktree after edits. Severity reflects possible disclosure or incorrect attribution on a shared computer. This was a defensive source review with synthetic test data.

## Findings

| Severity | Status | Location | Evidence and action |
|---|---|---|---|
| High | Open | apps/extension/src/background.ts:8,27,44 and packages/engine/src/browserLink.ts:101 | The extension trusts a fixed HTTP listener without authenticating X-RAY. A different process occupying the port could receive the code or token and potentially visits. A copied bearer can be replayed by local software that supplies the matching Origin. The status check reduces accidental disclosure while idle but also uses the bearer. A complete fix needs authenticated desktop identity and replay protection with a pairing migration. Use trusted machines and revoke suspect pairings in the desktop. |
| High | Fixed for tested cases | packages/engine/src/browserFilter.ts:29 and packages/engine/src/browserLink.ts:132 | Titles could repeat private searches or contain names and contact information. Both ends now omit all titles. The filter rejects nondefault ports, IP literals, punycode, ambiguous encodings, selected intranet and sensitive domains, share routes, opaque identifiers and common secret patterns. It checks full inputs before accepting them and normalizes a single trailing dot. |
| High | Open | packages/engine/src/browserFilter.ts:18,46 | Hostnames and paths are user-controlled. A public-looking name may resolve privately. Lists cannot recognize every regional bank, medical portal, government service, adult site, custom file host or short secret. Search words are enabled by default and arbitrary prose can be sensitive. Turning them off covers recognized query parameters only. Use dedicated tabs. |
| High | Fixed for tested cases | apps/extension/src/background.ts:65,193 | Reports previously sent page data while capture was idle and could proceed after a stop during asynchronous reads. Check status first, require completed navigation, then recheck URL, scope, agent, settings, token and user actions. Already dispatched requests cannot be recalled. Capture can change between requests. |
| High | Fixed for tested cases | apps/extension/src/background.ts:96,126,154,171 | Empty groups retained their IDs and inherited tabs became independent watches. Store membership and parent links in session storage, expire empty groups, clear new and replaced IDs, and stop inherited descendants with their source. Reconnection clears old watches. The new storage key intentionally drops old watches. |
| Medium | Open | apps/extension/src/background.ts:136 and apps/extension/public/manifest.json:8 | A watched page can open new targets, including scripted popups. Their later browsing is in scope until stopped. Group membership also includes manually added tabs. The extension cannot distinguish the AI from a person. A paired client can supply invented public visits or agent labels. |
| Medium | Fixed | apps/extension/README.md:13, apps/extension/public/popup.html:20, apps/desktop/src/components/BrowserCard.tsx:44, docs/PRIVACY.md:15 | Removed absolute claims about private sites, titles and manually opened tabs. Documented session lifetime, inherited watches, local trust and the difference between disconnect and revocation. |
| Low | Fixed | packages/engine/src/browserLink.ts:93 and tests/browser-link.test.ts:78 | The oversized-body assertion swallowed failures. Drain excess bytes without buffering them so the client receives a testable 400 response. The 8 KiB limit remains. |
| Low | Open | apps/desktop/src/components/BrowserCard.tsx:20 and packages/engine/src/browserLink.ts:48 | Leaving the card stops polling but does not cancel a live offer. Use Cancel. A fresh desktop offer resets the five-guess budget. No cumulative cooldown across offers. |

## Controls checked

- packages/engine/src/browserLink.ts:58-77 binds IPv4 loopback, checks the literal Host and extension Origin and accepts JSON POSTs. This addresses ordinary browser requests and DNS rebinding against the listener. The HTTP routes expose no history. A different extension still needs pairing. Local programs can set their own headers.
- packages/engine/src/browserLink.ts:19,46-53,116-126 uses random eight-character codes, fixed-size digest comparisons, a two-minute lifetime and five failed attempts shared across origins. Success consumes the code. The listener has no offer creation route. Digest comparison uses timingSafeEqual. Whole-request timing was not measured. Desktop storage holds token hashes, extension local storage holds the bearer. Revocation invalidates future requests. Disconnect alone cannot revoke a copied bearer.
- apps/desktop/electron/main.ts:204,325-337 checks IPC sender and available frame, setting type and revocation ID. apps/desktop/electron/preload.ts:11-16 exports specific operations. apps/desktop/electron/service.ts:96-102,335 ties recording to ingestion and stops the listener at shutdown. No new permissions, content scripts or remote services were added.

## Public pages and tradeoffs

The original path rule blocked [MDN password input](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/input/password) and [Django admin documentation](https://docs.djangoproject.com/en/5.2/ref/contrib/admin/). Only these exact HTTPS host/path combinations bypass the reserved route rule. Descendants remain blocked. Tests also preserve Go documentation and Stack Overflow question 11227809. [Stripe API documentation](https://docs.stripe.com/api) and [NHS news](https://www.nhs.uk/news/) remain blocked because their domains are sensitive. Examples describe URL classification, not live site availability.

## Verification

Used the repository-pinned pnpm 11.22.0 through npx because pnpm was absent from PATH. Installation succeeded. Vitest passed 190 tests in 21 files. Root TypeScript, extension typecheck and both extension and desktop builds passed.

tests/browser-link.test.ts:9 uses synthetic URLs and an ephemeral loopback server. tests/browser-worker.test.ts:9 mocks Chrome events and storage, including a module reload. The Chromium executable expected by apps/extension/e2e.mjs:3 was unavailable. No real Chrome or Edge permission prompts, worker suspension, session restore, prerender activation, event ordering, badge updates, OS credential isolation or packaged desktop behavior were verified. A worker suspension can lose debounce timers. Missed lifecycle events or simultaneous tab changes may still leave inconsistent state. No live sensitive sites or real user data were used.

## Changes at merge (Claude)

- **Titles restored.** Describing each page is the purpose of the feature. A title is dropped when it contains an email address, a long number or a key-like value, and never sent for searches. Names in titles can still get through; the documentation says so.
- **Filter narrowed.** Matching words such as "token", "reset" and "health" anywhere in an address or search blocked `git-scm.com/docs/git-reset`, `npmjs.com/package/@types/node` and "jwt refresh token". Private words now have to be a whole path part, documentation sites are exempt for non-sign-in words, and secrets are found by their shape. Tests cover both directions.
- **Pairing codes** are cancelled when the settings card closes.
- **Accepted risk:** another program running as the same user could take the port while X-RAY is closed. Such a program can already read X-RAY's database and the browser's own history, so authenticating the listener would add little. Documented.
- The real-browser test was run after these changes.
