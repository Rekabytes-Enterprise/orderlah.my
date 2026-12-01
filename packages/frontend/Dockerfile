FROM node:24-bookworm-slim AS dependencies
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm install --global pnpm@11.9.0
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY packages/frontend/package.json packages/frontend/package.json
COPY packages/shop/package.json packages/shop/package.json
COPY packages/backend/package.json packages/backend/package.json
COPY packages/db/package.json packages/db/package.json
RUN pnpm install --frozen-lockfile

FROM dependencies AS development
COPY packages/frontend packages/frontend
WORKDIR /app/packages/frontend
CMD ["pnpm", "exec", "next", "dev", "--hostname", "0.0.0.0", "--port", "50211"]

FROM dependencies AS build
COPY packages/frontend packages/frontend
RUN pnpm --filter @orderlah/frontend build

FROM node:24-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=50211
COPY --from=build --chown=node:node /app/packages/frontend/.next/standalone ./
COPY --from=build --chown=node:node /app/packages/frontend/.next/static ./packages/frontend/.next/static
COPY --from=build --chown=node:node /app/packages/frontend/public ./packages/frontend/public
USER node
EXPOSE 50211
CMD ["node", "packages/frontend/server.js"]
