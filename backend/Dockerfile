FROM node:22-bookworm-slim
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends openssl && rm -rf /var/lib/apt/lists/*
COPY package*.json ./
COPY prisma ./prisma
RUN npm ci --omit=dev && npm run db:generate
COPY . .
ENV NODE_ENV=production
EXPOSE 5000
CMD ["node", "server.js"]
