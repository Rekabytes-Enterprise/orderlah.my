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
COPY packages/shop packages/shop
WORKDIR /app/packages/shop
CMD ["pnpm", "exec", "next", "dev", "--hostname", "0.0.0.0", "--port", "50212"]

FROM dependencies AS build
COPY packages/shop packages/shop
RUN pnpm --filter @orderlah/shop build

FROM node:24-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=50212
COPY --from=build --chown=node:node /app/packages/shop/.next/standalone ./
COPY --from=build --chown=node:node /app/packages/shop/.next/static ./packages/shop/.next/static
COPY --from=build --chown=node:node /app/packages/shop/public ./packages/shop/public
USER node
EXPOSE 50212
CMD ["node", "packages/shop/server.js"]
