# Verifying product behavior

Before answering how a feature works, fetch and inspect the latest `origin/staging` implementation, including feature flags and dispatch paths. The local checkout may be behind. Use `git show` or `git grep` to inspect staging without disturbing local changes.

For MCP tools, also check the tools exposed by MCPEmails STAGING and verify behavior with a relevant read-only call when available. Distinguish what was observed live from what the staging branch implements. If either check is unavailable, say so.
