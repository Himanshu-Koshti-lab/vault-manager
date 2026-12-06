# syntax=docker/dockerfile:1
# Vault Manager: one image. The Spring Boot backend serves the REST API and the built admin UI on PORT
# (default 8080), on the same origin, so no CORS settings are needed.
#   docker build -t vault-manager:1.7.0 .
# All secrets (VAULT_MASTER_KEY, VAULT_JWT_SECRET, VAULT_ADMIN_PASSWORD, VAULT_DB_PASSWORD) come from the
# environment at run time. The defaults in application.yml are dummy values for local development only.

# ---- UI ----
FROM node:24-alpine AS ui
WORKDIR /src/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci
COPY frontend ./
# Optional: the vault URL shown in the "Use from a backend" snippet. Empty = the UI's own origin.
ARG VITE_PUBLIC_VAULT_URL=
ENV VITE_PUBLIC_VAULT_URL=${VITE_PUBLIC_VAULT_URL}
RUN npm run build

# ---- backend jar with the UI in classpath:/static (tests need Docker for Testcontainers; run them in CI) ----
FROM eclipse-temurin:21-jdk AS build
WORKDIR /src
COPY backend/mvnw ./
COPY backend/.mvn ./.mvn
COPY backend/pom.xml ./
RUN --mount=type=cache,target=/root/.m2 chmod +x mvnw && ./mvnw -B -q dependency:go-offline
COPY backend/src/main ./src/main
COPY --from=ui /src/frontend/dist ./src/main/resources/static
RUN --mount=type=cache,target=/root/.m2 ./mvnw -B -q -DskipTests package \
 && cp target/vault-manager-*.jar /app.jar \
 && mkdir /layers && cd /layers && java -Djarmode=tools -jar /app.jar extract --layers --launcher --destination .

# ---- runtime ----
FROM eclipse-temurin:21-jre
RUN groupadd --system --gid 10001 vault \
 && useradd --system --uid 10001 --gid vault --home-dir /app --shell /usr/sbin/nologin vault
WORKDIR /app
# Layered jar: dependencies change less often than the app, so they get their own image layers.
COPY --from=build /layers/dependencies/ ./
COPY --from=build /layers/spring-boot-loader/ ./
COPY --from=build /layers/snapshot-dependencies/ ./
COPY --from=build /layers/application/ ./
# JVM: heap at most 60% of the memory limit; the serial GC and the C1 compiler only (TieredStopAtLevel=1)
# suit a small, mostly idle service: far less memory and a faster start. Small thread stacks (-Xss512k).
ENV PORT=8080 \
    JAVA_TOOL_OPTIONS="-XX:MaxRAMPercentage=60 -XX:+ExitOnOutOfMemoryError -XX:+UseSerialGC -XX:TieredStopAtLevel=1 -Xss512k"
# Numeric UID so Kubernetes runAsNonRoot can verify it.
USER 10001
EXPOSE 8080
# No HEALTHCHECK: the JRE image has no curl/wget, and Kubernetes uses its own probes:
#   liveness /actuator/health/liveness, readiness /actuator/health/readiness (both reachable over plain HTTP)
ENTRYPOINT ["java", "org.springframework.boot.loader.launch.JarLauncher"]
