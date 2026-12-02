# Контракт API CI/CD Pipeline Generator

Сервис анализирует публичный Git-репозиторий и возвращает обнаруженный стек,
текст конфигурации для выбранной CI-платформы и структуру для визуализации.
Запрос выполняется синхронно: ответ приходит после клонирования, анализа и
генерации файла. Запуск пайплайна выполняется отдельно в GitLab CI или Jenkins.

## Локальный запуск

Из директории `backend`:

```bash
./mvnw spring-boot:run
```

- Базовый URL API — `http://localhost:8080/api/v1`
- Swagger UI — [localhost:8080/swagger-ui.html](http://localhost:8080/swagger-ui.html)
- Спецификация OpenAPI — [localhost:8080/v3/api-docs](http://localhost:8080/v3/api-docs)

Тело запроса и ответы API передаются в JSON. Для `POST` отправляйте
заголовок `Content-Type: application/json`.

## Сгенерировать пайплайн

`POST /api/v1/pipelines/generate`

### Запрос

| Поле | Тип | Обязательное | Описание |
|------|-----|--------------|----------|
| `repoUrl` | строка | да | HTTPS-ссылка на публичный репозиторий на `github.com` или `gitlab.com` в формате `https://host/owner/repo`. |
| `branch` | строка | нет | Имя ветки для анализа, например `main` или `feature/build`. Если поле отсутствует или пустое, сервис использует ветку репозитория по умолчанию. |
| `ciPlatform` | строка | да | `GITLAB_CI` или `JENKINS`. |

Пример запроса:

```bash
curl -sS -X POST http://localhost:8080/api/v1/pipelines/generate \
  -H 'Content-Type: application/json' \
  -d '{
    "repoUrl": "https://github.com/actions/typescript-action",
    "ciPlatform": "GITLAB_CI"
  }'
```

### Успешный ответ

`200 OK`

Пример ответа для TypeScript/npm на GitLab CI. Версия Node.js и набор шагов
зависят от содержимого репозитория.

```json
{
  "repoUrl": "https://github.com/actions/typescript-action",
  "detectedStack": {
    "language": "TYPESCRIPT",
    "languageVersion": "24.4.0",
    "buildTool": "NPM",
    "frameworks": [],
    "hasTests": true,
    "hasDockerfile": false,
    "defaultBranch": "main",
    "hasNpmLockfile": true,
    "hasNpmTestScript": true
  },
  "pipeline": {
    "platform": "GITLAB_CI",
    "fileName": ".gitlab-ci.yml",
    "content": "stages:\n    - build\n\ndefault:\n    image: node:24.4.0\n\nbuild:\n    stage: build\n    script:\n        - |-\n            if [ -f package-lock.json ] || [ -f npm-shrinkwrap.json ]; then\n                npm ci\n            else\n                npm install\n            fi\n        - |-\n            npm run build --if-present\n        - |-\n            npm run test --if-present\n",
    "structure": {
      "stages": ["build"],
      "nodes": [
        {
          "id": "install",
          "label": "Install dependencies",
          "stage": "build",
          "actionType": "install",
          "needs": [],
          "details": {
            "command": "if [ -f package-lock.json ] || [ -f npm-shrinkwrap.json ]; then\n    npm ci\nelse\n    npm install\nfi"
          }
        },
        {
          "id": "build",
          "label": "Build project",
          "stage": "build",
          "actionType": "build",
          "needs": ["install"],
          "details": {
            "command": "npm run build --if-present"
          }
        },
        {
          "id": "test",
          "label": "Run tests",
          "stage": "build",
          "actionType": "test",
          "needs": ["build"],
          "details": {
            "command": "npm run test --if-present"
          }
        }
      ]
    }
  },
  "warnings": []
}
```

### Результат анализа `detectedStack`

| Поле | Описание |
|------|----------|
| `language` | Язык проекта. Для поддерживаемых шаблонов это `JAVA`, `TYPESCRIPT` или `PYTHON`. |
| `languageVersion` | Версия Java, Node.js или Python. Для TypeScript поле содержит версию **Node.js**. |
| `buildTool` | Система сборки или менеджер пакетов: `MAVEN`, `NPM` или `PIP`. |
| `frameworks` | Массив распознанных фреймворков. Может быть пустым. |
| `hasTests` | Анализатор обнаружил признаки тестов, например тестовые файлы или npm-скрипт `test`. |
| `hasDockerfile` | В корне проекта найден `Dockerfile`. |
| `defaultBranch` | Ветка репозитория по умолчанию. Она может отличаться от ветки, переданной в запросе. |
| `hasNpmLockfile` | Найден `package-lock.json` или `npm-shrinkwrap.json`. |
| `hasNpmTestScript` | В `package.json` есть непустой скрипт `test`, отличный от стандартной заглушки npm. |

Если анализатор не определил версию среды, сервис использует Java `21`,
Node.js `22` или Python `3.12` в зависимости от стека и сообщает об этом
в массиве `warnings`. Для npm шаг тестирования включается по
`hasNpmTestScript`. Если тестовые файлы найдены, а рабочего скрипта `test`
нет, API возвращает предупреждение.

### Сгенерированный файл и граф `pipeline`

| Поле | Описание |
|------|----------|
| `platform` | Выбранная CI-платформа. |
| `fileName` | Имя готового файла: `.gitlab-ci.yml` для GitLab CI или `Jenkinsfile` для Jenkins. |
| `content` | Полный текст файла, который можно скопировать или скачать. |
| `structure.stages` | Имена этапов в порядке выполнения. |
| `structure.nodes` | Шаги пайплайна в порядке выполнения. |

Каждый узел содержит `id`, подпись `label`, имя этапа `stage`, тип действия
`actionType`, зависимости `needs` и команду `details.command`. Поле `needs`
содержит идентификаторы шагов, от которых зависит текущий узел. Пустой массив
означает, что у узла нет предшественников.

Несколько шагов могут относиться к одному этапу. Например, установка
зависимостей, сборка и тестирование TypeScript/npm выполняются внутри одного
GitLab job `build`. Текст `content` и граф `structure` строятся из одной модели.
Если условный шаг не включён в неё, он отсутствует и в файле, и в графе.

`repoUrl` в ответе содержит исходную ссылку, а `warnings` — массив текстовых
предупреждений. Если предупреждений нет, API возвращает `[]`.

## Получить поддерживаемые платформы и стеки

`GET /api/v1/supported`

Ответ `200 OK`:

```json
{
  "platforms": ["GITLAB_CI", "JENKINS"],
  "stacks": [
    { "language": "JAVA", "buildTool": "MAVEN" },
    { "language": "TYPESCRIPT", "buildTool": "NPM" },
    { "language": "PYTHON", "buildTool": "PIP" }
  ]
}
```

Каждый из трёх стеков поддерживается на обеих платформах.

## Проверить состояние сервиса

`GET /actuator/health`

Ответ `200 OK` для работающего сервиса:

```json
{
  "status": "UP"
}
```

## Ошибки

Ответы об ошибках генерации содержат машинный код `code`, сообщение
`message`, массив подробностей `details` и время ошибки `timestamp` в UTC.

```json
{
  "code": "VALIDATION_ERROR",
  "message": "Некорректные данные запроса",
  "details": ["ciPlatform: Не выбрана CI-система"],
  "timestamp": "2026-12-02T10:00:00Z"
}
```

| HTTP | Код | Когда возникает |
|------|-----|-----------------|
| `400` | `VALIDATION_ERROR` | Обязательное поле отсутствует или ссылка не соответствует формату запроса. |
| `400` | `MALFORMED_REQUEST` | JSON повреждён или содержит неизвестное значение `ciPlatform`. |
| `422` | `REPOSITORY_NOT_ACCESSIBLE` | Хост не поддерживается, репозиторий недоступен или указанная ветка не получена. |
| `422` | `UNSUPPORTED_STACK` | Стек или структура проекта не поддерживается, манифест повреждён или для стека нет шаблона. |
| `500` | `INTERNAL_ERROR` | Непредвиденная ошибка сервиса. |

Если дополнительных подробностей нет, `details` возвращается как `[]`.