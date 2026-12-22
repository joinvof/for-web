# Build from the vof-services folder so the shared poster module is included:
#   docker build -f moderator/Dockerfile vof-services
FROM node:22-alpine
WORKDIR /app
COPY poster/*.mjs poster/package.json ./poster/
COPY moderator/package.json moderator/package-lock.json ./moderator/
RUN cd moderator && npm ci --omit=dev && npm cache clean --force
COPY moderator/*.mjs ./moderator/
ENV DATA_DIR=/data
VOLUME /data
CMD ["node", "moderator/main.mjs"]
