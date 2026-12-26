# The Hub in one image: the API also serves the web app.
# The build only makes JavaScript, so it runs once, on the builder's own architecture.
FROM --platform=$BUILDPLATFORM node:26.3.0-alpine AS build
RUN npm install -g pnpm@11.5.2
WORKDIR /repo
COPY . .
RUN pnpm install --frozen-lockfile
RUN pnpm --filter @coreloom-hub/web build && pnpm --filter @coreloom-hub/api build
RUN pnpm --filter @coreloom-hub/api deploy --legacy --prod --ignore-scripts /deploy
RUN mv /deploy/node_modules apps/api/build/node_modules && mv apps/web/dist apps/api/build/public

FROM node:26.3.0-alpine
ARG HUB_VERSION
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3333 HUB_VERSION=$HUB_VERSION
COPY --from=build /repo/apps/api/build /app
WORKDIR /app
USER node
EXPOSE 3333
HEALTHCHECK --interval=5s --timeout=3s --retries=12 \
  CMD ["wget", "-q", "-O", "/dev/null", "http://127.0.0.1:3333/api/health"]
CMD ["node", "bin/server.js"]
