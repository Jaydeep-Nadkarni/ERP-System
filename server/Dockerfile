FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
RUN apk add --no-cache openssl
COPY package*.json ./
RUN npm ci --omit=dev && npm install --no-save prisma@6
COPY prisma ./prisma
RUN npx prisma generate
COPY src ./src
COPY scripts ./scripts
RUN mkdir -p uploads logs && chown -R node:node /app
USER node
EXPOSE 4000
# Apply pending migrations, refresh reporting grants, then start the API
CMD ["sh", "-c", "npx prisma migrate deploy && node scripts/setup-reporting.js && node src/server.js"]
