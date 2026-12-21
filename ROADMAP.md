# Roadmap

What's next, with the exact blocker or open question for each. Finished work is in the [changelog](CHANGELOG.md).

## Waiting on something outside the code
1. **Keep CI green.** CI runs on Linux and Windows for every push. The desktop app and extension are only tested on Windows.
2. **Check byte totals in administrator mode.** Whole PC works with administrator rights; its byte counts still need comparing with a download of known size. Then use the same feed to record file reads by agents.
3. **Signed installer.** It installs, starts and updates, but is unsigned, so Windows warns about it. Needs a code-signing certificate.
4. **Real phones.** The phone page and the Android APK need trying on real devices. The APK needs a private signing key.
5. **Live check of the OpenCode adapter.** Written against the 1.x and 2.x source. Needs a session on a model whose cost has been confirmed.

## To build
6. **Browser extension: store release.** It works when loaded by hand. Publishing to the Chrome Web Store needs a developer account and review, and it should be tried in Edge first.
7. **More provider adapters.** Gemini CLI and Copilot, once their current documented events are verified. X-RAY cannot detect Copilot today.
8. **Site names without administrator rights.** Today they need the administrator feed; otherwise X-RAY shows who owns the address.
9. **Linux and macOS collectors.** Linux eBPF and macOS Endpoint Security, which needs Apple entitlements. They will not match the Windows collectors exactly.
10. **Public-demo review of web references.** Decide how much of an agent's searches a shared recording should show by default. Public-demo exports currently hide them.

## Known limits
- In portable mode, file reads are visible only when an agent reports them.
- Links between OS process trees and agent sessions are based on start time, so they are probable or ambiguous, never exact.
- Two sessions of the same tool can occasionally share a shade; the session id is always shown.
