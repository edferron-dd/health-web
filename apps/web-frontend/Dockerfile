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
RUN npm run build && find dist -name '*.map' -delete

FROM nginxinc/nginx-unprivileged:1.27-alpine AS serve
COPY nginx.conf /etc/nginx/conf.d/default.conf
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1:8080/healthz || exit 1

# Deploys (--target prebuilt): serves the dist/ that deploy-dev.yml built in the Git checkout. The workflow uploads
# its source maps from there with datadog-ci, which adds repository URL and commit, then deletes the maps.
FROM serve AS prebuilt
COPY dist /usr/share/nginx/html
RUN if find /usr/share/nginx/html -name '*.map' | grep -q .; then echo "dist/ still has source maps" >&2; exit 1; fi

# Default target (local docker compose): builds the bundle in the image, without source maps.
FROM serve AS runtime
COPY --from=build /app/dist /usr/share/nginx/html
