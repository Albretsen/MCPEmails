# MCPEmails

Read the tracked [CLAUDE.md](CLAUDE.md) for layout, test commands, and release procedures. Before editing, also read the nearest tracked `CLAUDE.md` governing the files you touch, such as those in `apps/web` and `supabase/functions/mcp-server`. Do not follow references to private notes, local credentials, or other sessions unless the task specifically requires and authorizes that access.

- Keep the primary checkout untouched. Use a separate Git worktree, check for overlapping work before editing, and stage only the files you changed.
- Use offline fixtures or local services for tests. Use staging accounts and credentials for live integration checks. Local development is not automatically isolated: the primary checkout's `apps/web/.env.local` can point at production. Do not copy it to a worktree, use production credentials for tests, or print secrets.
- A code change or feature-branch push does not authorize a merge, deployment, release workflow, migration, or production write. Treat release procedures as reference until the current task explicitly authorizes the relevant release step.
- For Codex Desktop, the [local environment](.codex/environments/environment.toml) installs locked dependencies in fresh worktrees and provides **Test staging safeguards** as an offline check. Use the relevant subsystem checks from the playbook for code changes.
