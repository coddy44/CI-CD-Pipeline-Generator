# ---- Сборка ----
FROM maven:3.9-eclipse-temurin-21 AS build
WORKDIR /app
# Сначала только pom.xml, чтобы зависимости кэшировались отдельным слоем
COPY backend/pom.xml .
RUN mvn -B -q dependency:go-offline
COPY backend/src ./src
RUN mvn -B -q package -DskipTests

# ---- Запуск ----
FROM eclipse-temurin:21-jre AS backend
RUN apt-get update \
    && apt-get install -y --no-install-recommends curl \
    && rm -rf /var/lib/apt/lists/* \
    && useradd --system --create-home --uid 10001 app
WORKDIR /app
COPY --from=build /app/target/pipeline-generator-*.jar app.jar
USER app

# Контейнер ограничивают снаружи (лимит памяти), JVM подстраивается под него
ENV JAVA_OPTS="-XX:MaxRAMPercentage=75"
EXPOSE 8080
# Порт берётся из переменной PORT (её задаёт Render), локально по умолчанию 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
  CMD curl -fsS http://localhost:${PORT:-8080}/actuator/health || exit 1
ENTRYPOINT ["sh", "-c", "exec java $JAVA_OPTS -Dserver.port=${PORT:-8080} -jar app.jar"]

FROM node:22-alpine AS frontend
WORKDIR /app
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN VITE_API_URL=/api/v1 npm run build

FROM backend AS render
COPY --from=frontend /app/dist/ /app/public/
ENV SPRING_WEB_RESOURCES_STATIC_LOCATIONS=file:/app/public/,classpath:/META-INF/resources/,classpath:/resources/,classpath:/static/,classpath:/public/
