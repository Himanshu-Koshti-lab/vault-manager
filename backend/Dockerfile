# syntax=docker/dockerfile:1
# Vault Manager backend (REST API) on PORT (default 8080).
#   docker build -t vault-manager-backend:1.4.0 backend
# All secrets (VAULT_MASTER_KEY, VAULT_JWT_SECRET, VAULT_ADMIN_PASSWORD, VAULT_DB_PASSWORD) come from the
# environment at run time. The defaults in application.yml are dummy values for local development only.

# ---- build (tests need Docker for Testcontainers; run them in CI, not here) ----
FROM eclipse-temurin:21-jdk AS build
WORKDIR /src
COPY mvnw ./
COPY .mvn ./.mvn
COPY pom.xml ./
RUN --mount=type=cache,target=/root/.m2 chmod +x mvnw && ./mvnw -B -q dependency:go-offline
COPY src ./src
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
ENV PORT=8080 \
    JAVA_TOOL_OPTIONS="-XX:MaxRAMPercentage=75 -XX:+ExitOnOutOfMemoryError"
# Numeric UID so Kubernetes runAsNonRoot can verify it.
USER 10001
EXPOSE 8080
# No HEALTHCHECK: the JRE image has no curl/wget, and Kubernetes uses its own probes:
#   liveness /actuator/health/liveness, readiness /actuator/health/readiness (both reachable over plain HTTP)
ENTRYPOINT ["java", "org.springframework.boot.loader.launch.JarLauncher"]
