# GotchuBruvv — Multi-model orchestration

Claude Code is the **master orchestrator**: it plans the work, hands out tasks, and checks and merges the results.
Two external workers run under their own CLI logins and subscription limits:

- **Codex** (ChatGPT subscription): implementation and complex engineering.
  - Plugin: `/codex:rescue --background <task>`, `/codex:status`, `/codex:result`, `/codex:review`
  - Headless: `codex exec --skip-git-repo-check --sandbox workspace-write -c approval_policy="never" -C <worktree> "<task>"`
    (`codex exec` cannot answer approval prompts, so set `approval_policy="never"`. The sandbox still confines writes to the worktree.)
- **Antigravity** (Google AI subscription): independent implementation, testing and verification.
  - Headless: run `agy -p "<task>"` from inside the worktree. It uses the cached login.

## Operating loop (per milestone)
1. Read the spec (`SPEC.md`) and keep the backlog in `TASKS.md` up to date, with dependencies.
2. Give independent tasks to separate workers. Each task gets its own git worktree: `git worktree add ../wt-<task> -b task/<task>`.
3. Run tasks in parallel where possible. Use background shells for `codex exec` and `agy -p`.
4. Collect the results and read every diff. Never merge unreviewed worker output.
5. Cross-review: work Codex wrote is reviewed by Antigravity and the reverse. Claude makes the final call.
6. Fix the defects that were found, then run the integration tests on `main`.
7. Commit the verified changes. Merge the task branch and remove its worktree.
8. Update `PROGRESS.md`, then go on to the next milestone.

## Rules
- If a provider reaches its usage limit or fails to authenticate, log it in `PROGRESS.md` and give its unfinished work to another provider. Never bypass limits.
- Never deploy to production, expose secrets, disable safeguards, or perform destructive operations (force-push, history rewrites, deleting data).
- Stop and report on a genuine blocker, such as a missing spec detail, credentials, or a paid action.
- Keep going until every acceptance criterion in `SPEC.md` passes.
