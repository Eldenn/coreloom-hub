# Two images: the engine, which acts on Docker, and the Hub, where the API also serves the web app.
# The build only makes JavaScript, so it runs once, on the builder's own architecture.
FROM --platform=$BUILDPLATFORM node:26.3.0-alpine AS build
RUN npm install -g pnpm@11.5.2
WORKDIR /repo
COPY . .
RUN pnpm install --frozen-lockfile
RUN pnpm build
RUN pnpm --filter @coreloom-hub/engine deploy --legacy --prod --ignore-scripts /engine
RUN pnpm --filter @coreloom-hub/api deploy --legacy --prod --ignore-scripts /deploy
RUN mv /deploy/node_modules apps/api/build/node_modules && mv apps/web/dist apps/api/build/public

FROM node:26.3.0-alpine AS engine
ENV NODE_ENV=production
COPY --from=docker:29.10.2-cli /usr/local/bin/docker /usr/local/bin/docker
COPY --from=docker:29.10.2-cli /usr/local/libexec/docker/cli-plugins/docker-compose /usr/local/libexec/docker/cli-plugins/docker-compose
COPY --from=build /engine/build /app/build
COPY --from=build /engine/node_modules /app/node_modules
COPY --from=build /engine/package.json /app/package.json
WORKDIR /app
HEALTHCHECK --interval=5s --timeout=3s --retries=12 \
  CMD ["node", "build/healthcheck.js"]
CMD ["node", "build/main.js"]

FROM node:26.3.0-alpine AS hub
ARG HUB_VERSION
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3333 HUB_VERSION=$HUB_VERSION \
  HUB_DATABASE=/data/hub.sqlite HUB_CATALOG=catalog ENGINE_SOCKET=/run/engine/engine.sock
# A new volume takes the owner of the folder it covers.
RUN mkdir /data && chown node:node /data
COPY --from=build /repo/apps/api/build /app
COPY catalog /app/catalog
WORKDIR /app
USER node
EXPOSE 3333
HEALTHCHECK --interval=5s --timeout=3s --retries=12 \
  CMD ["wget", "-q", "-O", "/dev/null", "http://127.0.0.1:3333/api/health"]
CMD ["node", "bin/server.js"]
