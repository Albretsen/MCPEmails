# MCPEmails self-host admin page.
#
# Build context is the repo root (see ../docker-compose.yml), like the server
# image: the admin reuses the server's storage crypto
# (supabase/functions/mcp-server/storage-crypto.ts) so stored credentials are
# encrypted by the exact code that decrypts them, and shows the product's own
# wordmark and favicon (apps/web/public). Paths keep the repo layout so the
# relative imports resolve unchanged.
FROM denoland/deno:2.1.4

WORKDIR /app
COPY supabase/functions/mcp-server/storage-crypto.ts supabase/functions/mcp-server/storage-crypto.ts
COPY apps/web/public/logo-wordmark.svg apps/web/public/favicon.svg apps/web/public/
COPY self-host/admin/ self-host/admin/

WORKDIR /app/self-host/admin
# No remote dependencies: this only type-checks and caches the local modules.
RUN deno cache main.ts

USER deno
EXPOSE 8080
CMD ["deno", "run", "--allow-net", "--allow-env", "--allow-read=/app", "main.ts"]
