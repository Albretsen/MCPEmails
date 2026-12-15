FROM denoland/deno:2.6.10
WORKDIR /app
COPY --chmod=644 deno.lock .
COPY --chmod=755 supabase/functions/ ./
COPY --chmod=644 self-host/eu-stack/direct/backend/probe.ts .
RUN deno cache mcp-server/index.ts client-api/index.ts attachment-extract/index.ts outlook-token-refresh/index.ts
USER deno
ENTRYPOINT ["deno","run","--cached-only","--no-prompt","--allow-env","--allow-net","--allow-read=/app,/deno-dir,/run/check","--allow-sys"]
