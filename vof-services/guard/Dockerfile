FROM node:22-alpine
WORKDIR /app
COPY *.mjs package.json ./
ENV LOG_DIR=/data/logs
EXPOSE 8080
CMD ["node", "server.mjs"]
