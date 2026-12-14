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
ARG NEXT_PUBLIC_APP_URL
ARG NEXT_PUBLIC_SUPABASE_ANON_KEY
# Only public browser settings enter the build. Runtime secrets come from web.env.
ENV NEXT_PUBLIC_SUPABASE_URL=${NEXT_PUBLIC_APP_URL} APP_ENV=staging NEXT_PUBLIC_APP_ENV=staging EU_SELF_HOSTED=1
RUN --network=none CI=1 STRIPE_SECRET_KEY=sk_test_placeholder npm run build -w apps/web

FROM node:24-bookworm-slim
WORKDIR /app
COPY --from=build /app/apps/web/.next/standalone ./
COPY --from=build /app/apps/web/.next/static ./apps/web/.next/static
COPY --from=build /app/apps/web/public ./apps/web/public
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1
USER node
CMD ["node", "apps/web/server.js"]
