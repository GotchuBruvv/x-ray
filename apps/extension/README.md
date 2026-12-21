# X-RAY browser extension

Shows X-RAY which pages your AI opens in Chrome or Edge, only in the tabs you switch on.

## Set up

1. In X-RAY, open **Settings → Browser extension** and turn it on.
2. Select **Open extension folder**. (From source: `pnpm --filter @xray/extension build`, then use `apps/extension/dist`.)
3. In the browser, open `chrome://extensions` or `edge://extensions`, turn on **Developer mode**, choose **Load unpacked** and pick that folder.
4. In X-RAY select **Pair a browser**, and type the code into the extension.
5. Open the extension on a tab your AI uses, pick the AI, and select **Watch this tab**. For an agent that works in a tab group, select **Watch this tab group**. The browser asks for permission the first time.

X-RAY must be capturing for pages to be recorded.

## What it does and does not send

| Sent, only for tabs you switch on | Never sent |
|---|---|
| Page address up to the `?` | Anything after `?` or `#` (except the words of a web search) |
| Page title | Page content, forms, passwords, cookies, screenshots |
| Search words (you can turn this off) | Private windows, tabs you did not switch on |

- Common sign-in, mail, chat, banking, payment, account and local-network pages are skipped. This works from a list of known sites and address patterns, so **an unusual private page can still be recorded**. Switch on only tabs your AI uses.
- A link opened from a watched tab is followed into its new tab. A tab you open yourself is not.
- A watched **group** covers every tab in it, including ones you add.
- The green **ON** badge marks watched tabs. Everything is switched off when the browser closes.
- Pages opened while X-RAY is closed or not capturing are dropped, not saved for later.

## How it is protected

It talks only to `127.0.0.1:47615`, which X-RAY opens only while the setting is on. Pairing uses a one-time code (two minutes, five tries). X-RAY then accepts only that extension with its own key, checks the browser-set origin so web pages cannot use the link, and applies the same privacy filter again. **Remove** in X-RAY ends access.

You tell the extension which AI uses a tab, so X-RAY marks those pages *probable*, not *exact*.

## Tested

Unit tests in `tests/browser-link.test.ts`, and `e2e.mjs` with the real app and a real Chromium. The browser's own permission prompt is pre-approved in that test, and Edge has not been tried.
