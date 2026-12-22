# What X-RAY changed

This folder is a changed version of [OpenBot](https://github.com/openbot-hub/openbot), made from release 0.94.0, commit `f919452356f475f61dc656ddf32f3c266c19e20e` (2026-12-21).

OpenBot is Copyright 2026 Synthetify Labs spółka z ograniczoną odpowiedzialnością, under the [PolyForm Noncommercial License 1.0.0](LICENSE). The changes below are under the same licence. X-RAY is not made or endorsed by OpenBot, and "OpenBot" is their name.

- **Look:** colours, fonts, square corners, the X-RAY mark and icons, bots drawn as pixels (`src/renderer/src/xray/`).
- **Name:** texts say X-RAY, except where they mean OpenBot's own services, offers and accounts (`packages/i18n/src/brand.ts`).
- **No account needed:** "Continue without an account" on the first screen. Without a saved session the app does not contact the account service at its start.
- **No analytics:** nothing is sent to OpenBot's analytics.
- **Updates** come from X-RAY's releases and need X-RAY's signature (`src/main/xray/update-signature.ts`).
- **X-RAY's own pages** (Home, Build, Usage, Whole PC, Accounts, Browser setup, Live view, Hutch & folders) run in a guarded webview (`src/main/xray/xray-host.ts`). Their code is in `../apps/desktop` under the MIT licence.
- **First start:** three more steps: Build, X-RAY's other pages, and the automatic account connection.
- **Left out:** pictures of OpenBot's website and app stores.
- **Teams:** one prompt creates several bots and their channel (`src/renderer/src/xray/TeamFromPrompt.tsx`, `generateTeam`).
- **No computer use:** agents get no tools for the screen, mouse and keyboard, and the driver is not in the installer. The unused code is still here.
