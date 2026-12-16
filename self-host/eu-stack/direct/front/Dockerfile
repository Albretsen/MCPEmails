FROM node:24-bookworm-slim AS deps
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY package.json package-lock.json ./
COPY apps/web/package.json apps/web/
COPY apps/client/package.json apps/client/
COPY apps/mcp-app/package.json apps/mcp-app/
RUN npm ci --ignore-scripts --no-audit --no-fund --workspace=apps/web
FROM deps AS build
COPY server.json ./
COPY apps/web apps/web
COPY supabase/functions supabase/functions
ENV NEXT_PUBLIC_APP_URL=https://staging.mcpemails.com
ARG NEXT_PUBLIC_SUPABASE_ANON_KEY
# Only public browser settings enter the build. Runtime secrets come from web.env.
ENV NEXT_PUBLIC_SUPABASE_URL=${NEXT_PUBLIC_APP_URL} APP_ENV=staging NEXT_PUBLIC_APP_ENV=staging EU_DIRECT_STAGING=1
# Keep the compiler and TypeScript within the staging builder memory limit.
RUN --network=none RAYON_NUM_THREADS=1 MALLOC_ARENA_MAX=2 NODE_OPTIONS=--max-old-space-size=1792 CI=1 STRIPE_SECRET_KEY=sk_test_placeholder npm run build -w apps/web

FROM node:24-bookworm-slim AS web
WORKDIR /app
COPY --from=build /app/apps/web/.next/standalone ./
COPY --from=build /app/apps/web/.next/static ./apps/web/.next/static
COPY --from=build /app/apps/web/public ./apps/web/public
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1
USER node
# Outlook callbacks combine a long authorization code with chunked session cookies.
# Keep the web server bounded at the ingress single-header limit (32 KiB).
CMD ["node", "--max-http-header-size=32768", "apps/web/server.js"]

FROM node:24-bookworm-slim AS client-deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/web/package.json apps/web/
COPY apps/client/package.json apps/client/
COPY apps/mcp-app/package.json apps/mcp-app/
RUN npm ci --ignore-scripts --no-audit --no-fund --workspace=apps/client
COPY apps/client apps/client
ARG VITE_SUPABASE_ANON_KEY
ENV VITE_WEB_APP_URL=https://staging.mcpemails.com VITE_SUPABASE_URL=https://staging.mcpemails.com VITE_APP_ORIGIN=https://app-staging.mcpemails.com VITE_EU_DIRECT=1
RUN --network=none test -n "$VITE_SUPABASE_ANON_KEY" && npm run build -w apps/client && find apps/client/dist -name '*.map' -delete

FROM nginx:1.28-alpine AS front
COPY --from=client-deps /app/apps/client/dist /www
