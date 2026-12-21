# Contributing to X-RAY

Use Git, Node 24 and pnpm 11.22.0 (pinned in package.json). From the repository root run

```sh
pnpm install --frozen-lockfile
pnpm typecheck
pnpm test
pnpm secret-scan --all
```

Run the web demo with `pnpm --filter ./apps/web dev`. Windows collector work needs Windows and the .NET 8 SDK. Run `dotnet test native/windows-collector`.

## Before committing

Enable the optional hook once per clone with `git config core.hooksPath .githooks`. The hook runs the same staged scan as `pnpm secret-scan`. The default checks complete index versions of added or changed files. Use `--all` to check tracked working copies. Neither mode checks history.

Only synthetic test credentials may use an exception. Put **fake**, **example**, **REDACTED** or **abcdefghijk** on the same line as the dummy value (case insensitive). This applies inside test, tests or __tests__ directories and to *.test.* or *.spec.* filenames. The marker exempts the entire line. Never mix real data into it. Sensitive filenames and SQLite headers remain blocked.

Use Conventional Commits such as `fix(engine): preserve gap events`. Include the reason for the change, tests and privacy impact in the pull request.

## Data handling

Never contribute real traces, even sanitized ones. Regenerate synthetic fixtures with `pnpm fixture`. Check screenshots, paths and logs for private details. Keep databases, environment files, keys and pairing information out of Git and issues. Review [privacy boundaries](docs/PRIVACY.md) and report suspected leaks [privately](SECURITY.md).
