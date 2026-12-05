# syntax=docker/dockerfile:1
# Vault Manager admin UI: the built React app served by nginx on port 8080, which also proxies /api
# to the backend (same origin, so no CORS settings are needed).
#   docker build -t vault-manager-ui:1.4.0 --build-arg VITE_PUBLIC_VAULT_URL=https://vault.example.com frontend
# Run-time setting: VAULT_API_UPSTREAM, the backend's URL (default http://vault-manager-backend:8080,
# the Kubernetes Service name).

# ---- build ----
FROM node:24-alpine AS build
WORKDIR /src
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci
COPY . .
# Vite bakes VITE_* values in at build time. VITE_API_BASE_URL stays empty: the UI calls /api on its own origin.
# VITE_PUBLIC_VAULT_URL is only shown in the "Use from a backend" snippet.
ARG VITE_PUBLIC_VAULT_URL=http://localhost:8080
ENV VITE_PUBLIC_VAULT_URL=${VITE_PUBLIC_VAULT_URL}
RUN npm run build

# ---- runtime: nginx as UID 101, listening on an unprivileged port ----
FROM nginxinc/nginx-unprivileged:1-alpine
ENV VAULT_API_UPSTREAM=http://vault-manager-backend:8080
# The image's entrypoint renders templates/*.template into conf.d with envsubst at start-up.
COPY nginx/default.conf.template /etc/nginx/templates/default.conf.template
COPY --from=build /src/dist /usr/share/nginx/html
EXPOSE 8080
HEALTHCHECK --interval=15s --timeout=3s CMD wget -qO- http://127.0.0.1:8080/healthz >/dev/null || exit 1
