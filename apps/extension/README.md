# X-RAY browser extension

Shows X-RAY which pages your AI opens in Chrome or Edge, only in the tabs you switch on.

## Set up

1. In X-RAY, open **Settings → Browser extension** and turn it on.
2. Select **Open extension folder**. (From source: `pnpm --filter @xray/extension build`, then use `apps/extension/dist`.)
3. In the browser, open `chrome://extensions` or `edge://extensions`, turn on **Developer mode**, choose **Load unpacked** and pick that folder.
4. In X-RAY select **Pair a browser**, and type the code into the extension.
5. Open the extension on a tab your AI uses, pick the AI, and select **Watch this tab**. For an agent that works in a tab group, select **Watch this tab group**. The browser asks for permission the first time.

The live view in X-RAY must be on for pages to appear.

## What is shared

The extension sends the scheme, host and path, plus optional search words on supported engines. It sends the page title unless the title contains an email address, a long number or something that looks like a key. Fragments and other query parameters are never sent. It does not read page content, forms or cookies. Private windows are disabled. Both ends skip known sensitive sites and URL patterns. **Private hosts, paths and searches can still get through.**

- A watched tab includes links and scripted windows it opens in new tabs, recursively. Stopping or closing the source ends those inherited watches.
- A watched group includes every member, even tabs you add manually. Links outside that group are excluded unless the source is individually watched.
- The green ON badge indicates watch intent. Watch state survives worker restarts and ends when the browser session ends. Closing a window may leave the browser running. Pairing and search settings persist.
- The extension checks capture status before sending a visit. Visits are not queued for retry. A request already sent cannot be recalled.

## Local connection

The extension contacts 127.0.0.1:47615. Pairing codes last two minutes with five guesses per offer. X-RAY checks Host, extension Origin and a bearer token and exposes no visit history on this port. Use a trusted computer. Local software can forge headers, replay stolen tokens or impersonate the listener when the port is free. **Remove** revokes the token in X-RAY. **Disconnect** clears local pairing and watches in the extension.

Attribution comes from your selection. X-RAY marks a selected AI as probable and an unspecified AI as unknown.

## Tests

See tests/browser-link.test.ts and e2e.mjs. The Chromium harness pre-approves optional permissions and does not cover Edge.
