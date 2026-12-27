FROM node:22-bookworm-slim AS ui
WORKDIR /build
COPY frontend/package*.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/public ./public
COPY frontend/src ./src
ENV GENERATE_SOURCEMAP=false
RUN npm run build

FROM node:22-bookworm-slim AS runtime
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates openssl && rm -rf /var/lib/apt/lists/*
WORKDIR /app/backend
COPY backend/package*.json ./
COPY backend/prisma ./prisma
RUN npm ci --omit=dev --no-audit --no-fund && npm run db:generate
COPY backend/*.js backend/db.json ./
COPY --from=ui /build/build /app/frontend/build
ENV NODE_ENV=production PORT=10000
USER node
EXPOSE 10000
CMD ["node", "server.js"]
