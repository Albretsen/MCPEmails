FROM denoland/deno:2.6.10
WORKDIR /app
COPY deno.lock .
COPY supabase/functions/mcp-server ./mcp-server
COPY supabase/functions/client-api/errors.ts supabase/functions/client-api/imap-pool.ts supabase/functions/client-api/seam.ts ./client-api/
COPY supabase/functions/client-api/mail/thread.ts supabase/functions/client-api/mail/thread-key.ts supabase/functions/client-api/mail/roles.ts supabase/functions/client-api/mail/health.ts ./client-api/mail/
COPY self-host/cli/mcpe.ts ./cli/mcpe.ts
COPY self-host/eu-core/import-map.json self-host/eu-core/*.ts ./
# The fixture adapter exists only in this test image.
RUN cp mcp-server/host-guard.ts mcp-server/base-guard.ts && \
    deno cache --import-map=import-map.json server.ts cli/mcpe.ts
USER deno
CMD ["deno","run","--cached-only","--import-map=import-map.json","--allow-env","--allow-net=0.0.0.0:8443,127.0.0.1:1993,gateway:80","--allow-read=/tls","server.ts"]
