# X-RAY Marketing Website (`apps/web`) — Status

Built as a static, responsive, developer-infrastructure marketing website for **X-RAY by Pixel One**.

## What Was Built
- **Stack**: Vite 8 + React 19 + TypeScript 7 + Three.js (`@react-three/fiber`, `@react-three/drei`, `@react-three/postprocessing`) + Framer Motion + `lucide-react` + locally bundled `@fontsource/inter` and `@fontsource/jetbrains-mono`.
- **Design System** (`src/index.css`): Dark `#07080B` canvas, `#0D0F14` surface, 1px hairline borders, subtle corner ticks, Inter UI font + JetBrains Mono data accents, amber (`#F5A35C`), cyan (`#3DD6F5`), violet (`#9B7BFF`), and live green (`#3DFFA8`) accents.
- **Sticky Navigation & Command Palette** (`Navbar.tsx`, `CommandPalette.tsx`): Blurred minimal header with `⌘K` / `Ctrl+K` quick-jump palette for sections, replay speed controls, conflict jump, and GitHub links.
- **Full-Bleed Lazy 3D Hero** (`HeroSection.tsx`, `XRayScene.tsx`): Code-split real-time Three.js wireframe lattice with three internal architectural planes, three orbiting colored agent orbs, proximity-lit file node cubes, bezier tube connections with traveling edge pulses, selective bloom, depth fog, damped mouse parallax, `prefers-reduced-motion` static-frame handling, and WebGL error/context-lost fallback SVG lattice.
- **Interactive Live Activity Graph** (`LiveGraphSection.tsx`): SVG directed graph of agents → files → processes → hosts with `READS`, `WRITES`, `SPAWNS`, and `CONNECTS_TO` edge verbs, animated active packets, clickable edges, live `schema_version: 1` normalized event envelope inspector (aligned with `docs/EVENT_SCHEMA.md`), and explicit `Illustrative demo data` badge.
- **Synced Flight Recorder** (`FlightRecorderSection.tsx`): Interactive timeline scrubber with play/pause, step back/forward, reset, `Space` keyboard shortcut, speed chips (`1x`, `2x`, `3x`, `4x`, `5x`, `10x`, `20x`), event ticks, conflict window band, and rolling event tail — directly driving both the Live Graph and Multi-Agent Lanes.
- **Evidence, Not Guesses** (`EvidenceSection.tsx`): Interactive `confidence` (`exact` / `probable` / `ambiguous` / `unknown`) × `classification` (`provider-reported` / `os-observed` / `inferred`) matrix with mono labels and schema readout.
- **Multi-Agent Lanes** (`MultiAgentLanesSection.tsx`): Three parallel swimlanes (`claude-code`, `codex`, `antigravity`) synced to the shared timeline playhead with overlapping write conflict marker on `apps/api/routes.ts`.
- **Privacy by Architecture** (`PrivacySection.tsx`): Local-first design, metadata-only rule (`content_retained: false`), ingest redaction diff example, and explicit no chain-of-thought claims.
- **Mobile Companion** (`MobileCompanionSection.tsx`): CSS-built phone hardware mockup displaying read-only live lanes and conflict alert (`encrypted pairing, read-only by default`).
- **Supported Agents** (`SupportedAgentsSection.tsx`): Text-only cards (no trademarked logos) showing honest capability levels (`hook adapter`, `JSON stream`, `import`, `OS-only`).
- **Download / Open Source CTA & Footer** (`DownloadFooterSection.tsx`): Links to GitHub (`https://github.com/GotchuBruvv/xray-ai`) and Releases, copyable `git clone` snippet, and footer `X-RAY by Pixel One`.

## Honesty Rules Verified
- No fake customer logos, testimonials, download counts, version numbers, or "trusted by" claims.
- All graph, recorder, lane, and mobile data is explicitly labeled **Illustrative demo data**.
- Supported agents use text labels only with honest capability levels.

## How to Run
```bash
cd apps/web
pnpm install
pnpm dev       # Start local Vite dev server (default http://localhost:5173)
pnpm build     # Type-check (tsc -b) and build static output to dist/
pnpm preview   # Preview production build locally
```

## Notes
- `dist/` is static output deployable to any static host.
- `XRayScene` is lazy-loaded so the main entry chunk stays small (~82 KB minified / ~23 KB gzipped).
- `git` worktree note: run build/dev strictly inside `apps/web`.
