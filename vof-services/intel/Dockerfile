# Build from the vof-services folder so the shared poster module is included:
#   docker build -f intel/Dockerfile vof-services
FROM node:22-alpine
WORKDIR /app
COPY poster/*.mjs poster/package.json ./poster/
COPY intel/*.mjs intel/package.json ./intel/
ENV DATA_DIR=/data
VOLUME /data
CMD ["node", "intel/main.mjs"]
