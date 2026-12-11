FROM node:22-bookworm-slim
ENV NODE_ENV=production
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force
COPY src/renderer ./src/renderer
COPY web ./web
RUN mkdir -p /data/local /data/keys && chown -R node:node /data /app
USER node
ENV SHELLPILOT_DATA_DIR=/data SHELLPILOT_WEB_HOST=0.0.0.0 SHELLPILOT_WEB_PORT=3000
EXPOSE 3000
CMD ["node","web/server.js"]