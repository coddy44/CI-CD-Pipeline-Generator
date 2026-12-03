# ---- Сборка ----
FROM maven:3.9-eclipse-temurin-21 AS build
WORKDIR /app
# Сначала только pom.xml, чтобы зависимости кэшировались отдельным слоем
COPY pom.xml .
RUN mvn -B -q dependency:go-offline
COPY src ./src
RUN mvn -B -q package -DskipTests

# ---- Запуск ----
FROM eclipse-temurin:21-jre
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
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
  CMD curl -fsS http://localhost:8080/actuator/health || exit 1
ENTRYPOINT ["sh", "-c", "exec java $JAVA_OPTS -jar app.jar"]
