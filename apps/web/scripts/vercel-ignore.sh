#!/usr/bin/env bash
# Vercel ignoreCommand (apps/web/vercel.json). Exit 0 = skip the build, 1 = build.
# Lives in a file because Vercel caps ignoreCommand at 256 characters.

# Only production builds are gated; previews always skip (no preview deploys).
[ "$VERCEL_ENV" = production ] || exit 0

# A redeploy (e.g. after changing env vars) reuses the same commit, so the
# diff below is empty and would skip it. Always build that case.
if [ -n "$VERCEL_GIT_PREVIOUS_SHA" ] && [ "$VERCEL_GIT_PREVIOUS_SHA" = "$VERCEL_GIT_COMMIT_SHA" ]; then
  exit 1
fi

B=${VERCEL_GIT_PREVIOUS_SHA:-HEAD^}
git merge-base --is-ancestor "$B" HEAD || B=HEAD^
git diff --quiet "$B" HEAD -- . ../../packages ../../package*.json ../../server.json ../../supabase/functions/mcp-server/search-translate.ts ../../supabase/functions/mcp-server/inbox-surface.ts ../../supabase/functions/mcp-server/inbox-catalog.ts ../../supabase/functions/mcp-server/directory-inbox.ts ../../supabase/functions/mcp-server/file-limits.ts
