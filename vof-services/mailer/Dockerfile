FROM node:22-alpine
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force
COPY *.mjs ./
ENV NODE_ENV=production
USER node
EXPOSE 2525
CMD ["node", "server.mjs"]
