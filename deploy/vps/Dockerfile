# One image: API + Socket.IO + built web app. Build context = repository root.
FROM node:22-alpine AS web
WORKDIR /web
COPY client/package*.json ./
RUN npm ci
COPY client/ ./
RUN npm run build

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
RUN apk add --no-cache openssl
COPY server/package*.json ./
RUN npm ci --omit=dev && npm install --no-save prisma@6
COPY server/prisma ./prisma
RUN npx prisma generate
COPY server/src ./src
COPY server/scripts ./scripts
COPY server/assets ./assets
# version note of the release pipeline (missing when installed from a PC)
COPY server/package.json server/VERSION* ./
COPY --from=web /web/dist ./web
RUN mkdir -p uploads logs && chown -R node:node uploads logs
USER node
EXPOSE 4000
CMD ["sh", "-c", "npx prisma migrate deploy && (node scripts/setup-reporting.js || echo 'reporting setup skipped') && exec node src/server.js"]
