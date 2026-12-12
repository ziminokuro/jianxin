FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci --no-audit --no-fund
COPY LICENSE index.html vite.config.js ./
COPY tools ./tools
COPY public ./public
COPY src ./src
RUN npm run build && npm prune --omit=dev

FROM node:24-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=8787 DATA_DIR=/app/data
COPY --from=build /app/dist ./dist
COPY --from=build /app/node_modules/ws ./node_modules/ws
COPY server ./server
RUN mkdir -p /app/data && chown node:node /app/data && chmod 700 /app/data
USER node
EXPOSE 8787
CMD ["node", "server/main.mjs"]
