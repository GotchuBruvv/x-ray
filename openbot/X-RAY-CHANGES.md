# What X-RAY changed

This folder is a changed version of [OpenBot](https://github.com/openbot-hub/openbot), made from release 0.94.0, commit `f919452356f475f61dc656ddf32f3c266c19e20e` (2026-12-21).

OpenBot is Copyright 2026 Synthetify Labs spółka z ograniczoną odpowiedzialnością, under the [PolyForm Noncommercial License 1.0.0](LICENSE). The changes below are under the same licence. X-RAY is not made or endorsed by OpenBot, and "OpenBot" is their name.

- **Look:** colours, fonts, square corners, the X-RAY mark and icons, bots drawn as pixels (`src/renderer/src/xray/`).
- **Name:** texts say X-RAY, except where they mean OpenBot's own services, offers and accounts (`packages/i18n/src/brand.ts`).
- **No account needed:** "Continue without an account" on the first screen. Without a saved session the app does not contact the account service at its start.
- **No account service:** `account-service-access.ts` points to a name that cannot exist, and the app always runs for the person of this computer. Sign-in, billing, invitations, hosted servers, OpenBot's phone app and OpenBot's OAuth registrations are not used. All links about the app lead to X-RAY.
- **Build and the live map for bots:** `src/backend/xray-link.ts`, `src/backend/xray-tools.ts`, `src/main/xray/build-manager.ts`.
- **Bots made of blocks:** `packages/ui/src/block-bot.tsx` draws them instead of the bloub library.
- Claude and Codex profiles found on this computer appear in provider settings and usage rings. Removing one leaves its folder and sign-in alone.
- **First start:** `src/renderer/src/xray/Welcome.tsx` and a list of steps.
- **No analytics:** nothing is sent to OpenBot's analytics.
- **Updates** come from X-RAY's releases and need X-RAY's signature (`src/main/xray/update-signature.ts`).
- **X-RAY's own pages** (Home, Build, Usage, Accounts, Browser setup, Live view, Hutch & folders) run in a guarded webview (`src/main/xray/xray-host.ts`). Their code is in `../apps/desktop` under the MIT licence.
- **First start:** three more steps: Build, X-RAY's other pages, and the automatic account connection.
- **Left out:** pictures of OpenBot's website and app stores.
- **Teams:** one prompt creates several bots and their channel (`src/renderer/src/xray/TeamFromPrompt.tsx`, `generateTeam`).
- **OpenDive in the island:** `src/renderer/src/xray/DiveIsland.tsx`. The engine is DeskDive with small changes, in `../opendive` (MIT or Apache-2.0).
- **Title bar and the square, flat look:** `window-appearance.ts`, `skin.css`.
- **No links to OpenBot:** `src/main/xray/own-page.ts`. The `openbot://` links are not used and are given back.
- **No computer use for agents:** they get no tools for the screen, mouse and keyboard, and the driver is not in the installer. The unused code is still here.

## Remote desktop

The desktop gateway uses public Cloudflare and Google STUN servers outside private mode and no ICE servers in private mode. It no longer requests ICE servers from an OpenBot account.

X-RAY connects paired phones through `src/main/xray/phone-screen.ts` and the existing screen gateway. A phone gets a loopback session tied to its encrypted link for up to 12 hours. HostService uses the phone name for confirmation. The phone policy uses its own preference file and does not ask by default. The local server panel remains under **Server settings > Remote desktop**. The phone link works without team membership, publication or sign-in.

## Social and mail

The embedded Accounts page uses the guarded social bridge in xray-host. Main is the shared browser; every other account profile is one of the named browser profiles. BrowserHost.profileSession uses the same partition and proxy as a bot tab. The tool `use_account_profile` sets the profile for the tabs that a chat opens next; bots with a browser of their own cannot use it. main/xray/social.ts handles personal sign-in windows, name-only session checks and local permission settings. backend/xray-accounts.ts supplies the site rules for requests, existing tool tabs and list_accounts. The account tool excludes external chats. No browser session is copied between profiles.

## Speech to text

`cohere-transcribe-2.0-nano` is new in the list of models and the usual one for English. Who has the earlier model and never chose one goes on with it until the new one is there (`voice-transcription-service.ts`).

## Mac

Sealed on the build machine, not by Apple. An update is announced and opens its page (`openReleasePage`, `onlyAnnounces`); nothing is installed by itself.
