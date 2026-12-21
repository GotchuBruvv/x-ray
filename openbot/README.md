# X-RAY, the app

This folder is X-RAY's changed version of [OpenBot](https://github.com/openbot-hub/openbot). [X-RAY-CHANGES.md](X-RAY-CHANGES.md) lists the changes.

It is **not** under the MIT licence of the rest of this repository, but under the [PolyForm Noncommercial License 1.0.0](LICENSE).

> Required Notice: Copyright 2026 Synthetify Labs spółka z ograniczoną odpowiedzialnością.
>
> Required Notice: For a commercial license, contact licenses@openbot.run.

OpenBot's servers, website and phone apps are left out; the other documents in this folder are OpenBot's and can mention them.

## Run it

You need Node 24, [pnpm](https://pnpm.io) and [Bun](https://bun.sh) 1.4.2.

```sh
pnpm install && pnpm build          # in the folder above: X-RAY's own pages and engine
cd openbot
bun install && bun run build
bunx electron .                     # or: bunx electron . --user-data-dir=<folder> for a separate profile
```
