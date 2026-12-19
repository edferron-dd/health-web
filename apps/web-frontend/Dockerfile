# syntax=docker/dockerfile:1

FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
# VITE_* values are compiled into the bundle. Pass them with --build-arg; never bake secrets.
ARG VITE_DD_APPLICATION_ID=
ARG VITE_DD_CLIENT_TOKEN=
ARG VITE_DD_SITE=datadoghq.com
ARG VITE_DD_ENV=demo
ARG VITE_DD_SERVICE=healthweb-web
ARG VITE_DD_VERSION=0.1.0
ARG VITE_DD_REMOTE_CONFIGURATION_ID=
# Local builds only: flags to turn on without Datadog (see src/flags.ts). Deployed builds leave it empty.
ARG VITE_FEATURE_FLAGS_ENABLED=
RUN npm run build
# Uploads source maps to Datadog Error Tracking when DD_API_KEY is passed (az acr build --secret-build-arg),
# matched to RUM errors by service and version. The maps are then deleted, so they are never served.
ARG DD_API_KEY=
ARG DD_SITE=datadoghq.com
ARG DD_SOURCEMAP_PATH_PREFIX=/assets
RUN if [ -n "$DD_API_KEY" ]; then \
      DATADOG_API_KEY="$DD_API_KEY" DATADOG_SITE="$DD_SITE" npx -y @datadog/datadog-ci@3 sourcemaps upload dist/assets \
        --service "$VITE_DD_SERVICE" --release-version "$VITE_DD_VERSION" \
        --minified-path-prefix "$DD_SOURCEMAP_PATH_PREFIX" --disable-git; \
    fi \
    && find dist -name '*.map' -delete

FROM nginxinc/nginx-unprivileged:1.27-alpine AS runtime
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1:8080/healthz || exit 1
