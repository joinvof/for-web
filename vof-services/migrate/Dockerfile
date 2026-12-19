# Build from the vof-services folder so the shared poster module is included:
#   docker build -f migrate/Dockerfile vof-services
FROM node:22-alpine
WORKDIR /app
COPY poster/*.mjs poster/package.json ./poster/
COPY migrate/package.json migrate/package-lock.json ./migrate/
RUN cd migrate && npm ci --omit=dev && npm cache clean --force
COPY migrate/*.mjs ./migrate/
EXPOSE 8090
CMD ["node", "migrate/main.mjs"]
