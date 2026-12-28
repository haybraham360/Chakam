# The API, with the admin page inside it. The phone app is built by Expo instead.
FROM node:22.23.3-slim AS admin
WORKDIR /app
COPY package.json package-lock.json tsconfig.base.json ./
COPY apps/admin/package.json apps/admin/
COPY apps/api/package.json apps/api/
COPY apps/mobile/package.json apps/mobile/
COPY packages/shared/package.json packages/shared/
RUN npm ci --workspace @chakam/admin --workspace @chakam/shared
COPY packages/shared packages/shared
COPY apps/admin apps/admin
RUN npm run build --workspace @chakam/admin

FROM node:22.23.3-slim
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json tsconfig.base.json ./
COPY apps/admin/package.json apps/admin/
COPY apps/api/package.json apps/api/
COPY apps/mobile/package.json apps/mobile/
COPY packages/shared/package.json packages/shared/
RUN npm ci --omit=dev --workspace @chakam/api --workspace @chakam/shared && npm cache clean --force
COPY packages/shared packages/shared
COPY apps/api apps/api
COPY --from=admin /app/apps/admin/dist apps/admin/dist
ENV ADMIN_PAGE=/app/apps/admin/dist
WORKDIR /app/apps/api
USER node
# Not through npm, so a request to stop reaches the server itself.
CMD ["node", "--import", "tsx", "src/server.ts"]
