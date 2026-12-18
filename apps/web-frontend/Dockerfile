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
ARG VITE_DD_ENV=prod
ARG VITE_DD_SERVICE=healthweb-web
ARG VITE_DD_VERSION=0.1.0
RUN npm run build

FROM nginxinc/nginx-unprivileged:1.27-alpine AS runtime
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1:8080/healthz || exit 1
