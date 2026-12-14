FROM denoland/deno:2.6.10
WORKDIR /app
COPY deno.lock .
COPY supabase/functions/mcp-server ./mcp-server
COPY supabase/functions/client-api ./client-api
COPY self-host/cli/mcpe.ts ./cli/mcpe.ts
COPY self-host/eu-stack/mail/import-map.json self-host/eu-stack/mail/fixture-only.ts ./
RUN cp mcp-server/host-guard.ts mcp-server/base-guard.ts && \
    deno cache --import-map=import-map.json mcp-server/index.ts cli/mcpe.ts
COPY self-host/eu-stack/mail/*.ts self-host/eu-stack/mail/start.sh ./
USER deno
CMD ["sh", "start.sh"]
