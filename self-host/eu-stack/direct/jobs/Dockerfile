ARG IMAGE
FROM ${IMAGE}
ARG BASE_ID
LABEL eu.jobs.base=$BASE_ID
USER root
RUN cp /app/mcp-server/host-guard.ts /app/mcp-server/base-guard.ts
COPY --chmod=644 mail/import-map.json mail/fixture-only.ts direct/jobs/*.ts /app/
USER deno
ENTRYPOINT ["deno","run","--cached-only","--no-prompt","--import-map=import-map.json","--allow-env","--allow-net=backend:8080,fixture.invalid:3993,fixture.invalid:3465","--allow-read=/tls/ca.crt,/run/mcp.key,/tmp","--allow-write=/tmp","jobs.ts"]
