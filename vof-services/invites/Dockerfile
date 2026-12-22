# Build from the vof-services folder so the shared code maker is included:
#   docker build -f invites/Dockerfile vof-services
FROM node:22-alpine
WORKDIR /app
COPY migrate/codes.mjs migrate/package.json ./migrate/
COPY invites/package.json invites/package-lock.json ./invites/
RUN cd invites && npm ci --omit=dev && npm cache clean --force
COPY invites/*.mjs ./invites/
USER node
EXPOSE 8080
CMD ["node", "invites/main.mjs"]
