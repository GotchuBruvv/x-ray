# Chrome Web Store listing

Upload `X-RAY-browser-extension.zip` from the latest release at <https://chrome.google.com/webstore/devconsole>. Google asks for a developer account with a one-time fee.

**Name:** X-RAY

**Summary:** Shows X-RAY on your computer which pages your AI opens, only in the tabs you switch on.

**Description:** This extension works with the X-RAY desktop app for Windows. Switch it on for a tab or tab group that your AI uses, and the app's map shows the pages opened there. It sends the address up to the question mark, the page title and, if you allow it, search words, only to the app on the same computer. It never reads page content, forms or cookies. It does not run in private windows, and it skips known sign-in, mail and banking sites.

**Category:** Developer Tools

**Single purpose:** Report visits in tabs chosen by the user to the X-RAY app on the same computer.

**Permissions:** `storage` keeps the pairing. `tabs` and `webNavigation` are asked for only when the user first watches a tab. `http://127.0.0.1:47615/*` is the X-RAY app on the same computer.

**Data use:** Web history, only for chosen tabs, sent only to the user's own computer. Not sold, not used for anything else.

**Privacy policy:** <https://github.com/GotchuBruvv/x-ray/blob/main/docs/PRIVACY.md>
