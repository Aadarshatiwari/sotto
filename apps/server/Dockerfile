FROM node:24-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/server/package.json apps/server/
COPY packages/protocol/package.json packages/protocol/
RUN npm ci --omit=dev --workspace @sotto/server --workspace @sotto/protocol
COPY packages/protocol packages/protocol
COPY apps/server apps/server
USER node
CMD ["node", "apps/server/src/main.ts"]
