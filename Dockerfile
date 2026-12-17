FROM node:22-slim
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY src ./src
COPY service-assets ./service-assets
USER node
CMD ["node", "src/cli.mjs", "serve-http"]
