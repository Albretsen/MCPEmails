# MCPEmails self-hosted MCP server.
#
# This root-level Dockerfile lets MCP directories such as Glama build and
# evaluate the open-source server directly from the repository root.
FROM denoland/deno:2.1.4

WORKDIR /app

COPY supabase/functions/mcp-server/ ./mcp-server/
# The conversation reader is shared with the web client.
COPY supabase/functions/client-api/errors.ts supabase/functions/client-api/imap-pool.ts supabase/functions/client-api/seam.ts ./client-api/
COPY supabase/functions/client-api/mail/thread.ts supabase/functions/client-api/mail/thread-key.ts supabase/functions/client-api/mail/roles.ts supabase/functions/client-api/mail/health.ts ./client-api/mail/
COPY self-host/cli/ ./cli/

RUN deno cache mcp-server/index.ts ./cli/mcpe.ts || true

USER deno

EXPOSE 8000

# Serve only the static schema surface. This image exists so MCP directories
# can boot the server and read `tools/list` with no Supabase project and no
# credentials behind it. tools/call is refused in this mode.
ENV MCP_INTROSPECTION_ONLY=1

CMD ["deno", "run", "--allow-net", "--allow-env", "mcp-server/index.ts"]
