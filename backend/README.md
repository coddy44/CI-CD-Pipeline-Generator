# Backend — генератор CI/CD-пайплайнов

Spring Boot 4 · Java 21 · Maven · FreeMarker

## Запуск

```bash
./mvnw spring-boot:run          # запуск на http://localhost:8080
./mvnw verify                   # сборка + тесты
```

- Swagger UI: http://localhost:8080/swagger-ui.html
- Health: http://localhost:8080/actuator/health

### Приватный репозиторий GitHub

Для локального входа зарегистрируйте GitHub App с callback URL `http://localhost:8080/api/v1/auth/github/callback`, правом `Contents: Read-only` и установкой на выбранный тестовый репозиторий. Backend читает `APP_GITHUB_CLIENT_ID`, `APP_GITHUB_CLIENT_SECRET` и `APP_GITHUB_PRIVATE_KEY_PATH`. После входа включите «Приватный репозиторий GitHub» в форме и укажите ссылку на репозиторий. Для конфигурации с другим адресом используются `APP_GITHUB_CALLBACK_URL` и `APP_GITHUB_FRONTEND_URL`. [Регистрация GitHub App](https://docs.github.com/en/apps/creating-github-apps/registering-a-github-app/registering-a-github-app)

## Структура

```
src/main/java/com/pipelinegen/
├── api/          # REST-контроллер, DTO запросов/ответов, обработка ошибок
├── service/      # сценарий: анализ → генерация
├── analyzer/     # интерфейс анализатора репозитория (+ временная заглушка)
├── generator/    # генерация пайплайна по шаблонам FreeMarker
├── model/        # стек проекта, CI-платформы, сгенерированный файл
├── exception/    # исключения предметной области
└── config/       # CORS для фронтенда
src/main/resources/pipeline-templates/   # шаблоны пайплайнов (см. README.md там)
docs/api-contract.md                     # контракт API
```

## Статус (итерация 0)

- Анализатор — заглушка: для любой ссылки возвращает Java/Maven.
- Шаблоны: GitLab CI и Jenkins для Java/Maven.
