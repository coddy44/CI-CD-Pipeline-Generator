# Контракт API CI/CD Pipeline Generator

Сервис анализирует публичный Git-репозиторий или подключённый приватный репозиторий GitHub и возвращает обнаруженный стек,
текст файла для выбранной CI-платформы и структуру для визуализации.
Запрос выполняется синхронно: ответ приходит после клонирования, анализа
и генерации. Сгенерированный файл запускается в выбранной CI-системе.

## Локальный запуск

Из директории `backend`:

```bash
./mvnw spring-boot:run
```

- Базовый URL API — `http://localhost:8080/api/v1`
- Swagger UI — [localhost:8080/swagger-ui.html](http://localhost:8080/swagger-ui.html)
- Спецификация OpenAPI — [localhost:8080/v3/api-docs](http://localhost:8080/v3/api-docs)

Для `POST` отправляйте JSON с заголовком `Content-Type: application/json`.

## Сгенерировать пайплайн

`POST /api/v1/pipelines/generate`

### Запрос

| Поле | Тип | Обязательное | Описание |
|------|-----|--------------|----------|
| `repoUrl` | строка | да | HTTPS-ссылка в формате `https://host/owner/repo`. Для публичного режима доступны `github.com` и `gitlab.com`, для приватного — `github.com`. |
| `branch` | строка | нет | Ветка для анализа, например `main` или `feature/build`. Если поле отсутствует или пустое, сервис анализирует ветку репозитория по умолчанию. |
| `ciPlatform` | строка | да | `GITLAB_CI`, `JENKINS` или `GITHUB_ACTIONS`. |
| `privateRepository` | boolean | нет | `true` включает анализ через GitHub App и требует активной сессии входа. По умолчанию `false`. |

Пример запроса для GitHub Actions:

```bash
curl -sS -X POST http://localhost:8080/api/v1/pipelines/generate \
  -H 'Content-Type: application/json' \
  -d '{
    "repoUrl": "https://github.com/actions/typescript-action",
    "ciPlatform": "GITHUB_ACTIONS"
  }'
```

### Успешный ответ

`200 OK`

Пример для TypeScript/npm на GitHub Actions. Версия Node.js и набор шагов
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
    "platform": "GITHUB_ACTIONS",
    "fileName": "ci.yml",
    "content": "name: CI\n\"on\": [push, pull_request]\n\npermissions:\n  contents: read\n\njobs:\n  ci:\n    runs-on: ubuntu-24.04\n    steps:\n      - name: Checkout\n        uses: actions/checkout@v7\n        with:\n          persist-credentials: false\n      - name: Set up runtime\n        uses: actions/setup-node@v7\n        with:\n          node-version: '24.4.0'\n          package-manager-cache: false\n      - name: Install dependencies\n        run: |-\n          if [ -f package-lock.json ] || [ -f npm-shrinkwrap.json ]; then\n              npm ci\n          else\n              npm install\n          fi\n      - name: Build project\n        run: |-\n          npm run build --if-present\n      - name: Run tests\n        run: |-\n          npm run test --if-present\n",
    "structure": {
      "stages": ["ci"],
      "nodes": [
        {
          "id": "checkout",
          "label": "Checkout",
          "stage": "ci",
          "actionType": "checkout",
          "needs": [],
          "details": {
            "command": "uses: actions/checkout@v7\nwith:\n  persist-credentials: false"
          }
        },
        {
          "id": "setup",
          "label": "Set up runtime",
          "stage": "ci",
          "actionType": "setup",
          "needs": ["checkout"],
          "details": {
            "command": "uses: actions/setup-node@v7\nwith:\n  node-version: '24.4.0'\n  package-manager-cache: false"
          }
        },
        {
          "id": "install",
          "label": "Install dependencies",
          "stage": "ci",
          "actionType": "install",
          "needs": ["setup"],
          "details": {
            "command": "if [ -f package-lock.json ] || [ -f npm-shrinkwrap.json ]; then\n    npm ci\nelse\n    npm install\nfi"
          }
        },
        {
          "id": "build",
          "label": "Build project",
          "stage": "ci",
          "actionType": "build",
          "needs": ["install"],
          "details": {
            "command": "npm run build --if-present"
          }
        },
        {
          "id": "test",
          "label": "Run tests",
          "stage": "ci",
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
| `language` | Язык проекта: `JAVA`, `TYPESCRIPT` или `PYTHON` для поддерживаемых стеков. |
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
в `warnings`. Для npm шаг тестирования включается по `hasNpmTestScript`.
Если тестовые файлы есть, а рабочего скрипта `test` нет, API возвращает
предупреждение.

`repoUrl` в ответе содержит исходную ссылку. `warnings` — массив текстовых
предупреждений. Если предупреждений нет, возвращается `[]`.

### Сгенерированный файл и граф `pipeline`

| Поле | Описание |
|------|----------|
| `platform` | Выбранная CI-платформа. |
| `fileName` | Имя файла для скачивания. |
| `content` | Полный текст файла. |
| `structure.stages` | Имена этапов в порядке выполнения. Для GitHub Actions это имя job `ci`. |
| `structure.nodes` | Шаги пайплайна в порядке выполнения. |

| Платформа | `fileName` | Путь в целевом репозитории |
|-----------|------------|----------------------------|
| `GITLAB_CI` | `.gitlab-ci.yml` | `.gitlab-ci.yml` |
| `JENKINS` | `Jenkinsfile` | `Jenkinsfile` |
| `GITHUB_ACTIONS` | `ci.yml` | `.github/workflows/ci.yml` |

Узел графа содержит следующие поля:

| Поле | Описание |
|------|----------|
| `id` | Уникальный идентификатор шага в пайплайне. |
| `label` | Подпись шага для интерфейса. |
| `stage` | Имя этапа или job, к которому относится шаг. |
| `actionType` | Тип действия, например `checkout`, `setup`, `install`, `build`, `test` или `docker`. |
| `needs` | Идентификаторы шагов, от которых зависит текущий узел. Пустой массив означает отсутствие предшественников. |
| `details.command` | Команда или инструкция CI-системы. Для GitHub Actions это может быть блок `uses` с параметрами `with`. |

Несколько шагов могут относиться к одному этапу. Текст `content` и граф
`structure` строятся из одной модели. Условные шаги включаются в оба
представления одновременно.

GitHub Actions workflow запускается по событиям `push` и `pull_request`.
Поле `branch` в запросе выбирает версию репозитория для анализа. В workflow
GitHub Actions фильтр по этому полю не добавляется.

## Вход через GitHub App

- `GET /api/v1/auth/github/login` начинает вход через GitHub и сохраняет состояние авторизации в серверной сессии.
- `GET /api/v1/auth/github/callback` завершает вход и возвращает браузер на настроенную страницу frontend.
- `GET /api/v1/auth/github/session` возвращает `enabled` и `login`. До входа в `login` приходит `null`.
- `POST /api/v1/auth/github/logout` с `Content-Type: application/json` закрывает сессию и возвращает `204`.

Запросы состояния, выхода и приватной генерации должны передавать браузерную cookie сессии. Backend проверяет, что пользователь может читать выбранный репозиторий. Для клонирования используется токен установки GitHub App, ограниченный этим репозиторием и чтением содержимого. Токены остаются на сервере.

## Получить поддерживаемые платформы и стеки

`GET /api/v1/supported`

Ответ `200 OK`:

```json
{
  "platforms": ["GITLAB_CI", "JENKINS", "GITHUB_ACTIONS"],
  "stacks": [
    { "language": "JAVA", "buildTool": "MAVEN" },
    { "language": "TYPESCRIPT", "buildTool": "NPM" },
    { "language": "PYTHON", "buildTool": "PIP" }
  ]
}
```

Каждый из трёх стеков поддерживается на всех трёх платформах.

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
| `401` | `GITHUB_LOGIN_REQUIRED` | Для приватного анализа нужна действующая сессия GitHub. |
| `422` | `REPOSITORY_NOT_ACCESSIBLE` | Хост не поддерживается, репозиторий недоступен или указанная ветка не получена. |
| `422` | `REPOSITORY_TOO_LARGE` | Превышен лимит данных Git, размера рабочей копии или числа файлов и каталогов. |
| `422` | `UNSUPPORTED_STACK` | Стек или структура проекта не поддерживается, манифест повреждён, превышен лимит анализа или для стека нет шаблона. |
| `500` | `INTERNAL_ERROR` | Непредвиденная ошибка сервиса. |
| `502` | `GITHUB_UNAVAILABLE` | GitHub не подтвердил доступ. |
| `503` | `GITHUB_APP_DISABLED` | Вход через GitHub не настроен на сервере. |
| `503` | `REPOSITORY_BUSY` | Все слоты клонирования заняты. Запрос можно повторить позже. |
| `504` | `REPOSITORY_TIMEOUT` | Превышен общий таймаут получения рабочей копии или таймаут сетевой операции. |

Если дополнительных подробностей нет, `details` возвращается как `[]`.

## Лимиты клонирования

- `app.repository.total-timeout-seconds` — 60 секунд на определение ветки, загрузку и подготовку рабочей копии.
- `app.repository.max-clone-bytes` — 100 МиБ отдельно на данные HTTP-ответов Git и на файлы рабочей копии. При обходе Git-дерева действует лимит в 20 000 записей.
- `app.repository.timeout-seconds` — 30 секунд на сетевую операцию JGit.
- `app.repository.max-concurrent-clones` — два активных клона на экземпляр backend. Слот занят до завершения работы с временной копией и её очистки.
- После попытки принудительной остановки backend ждёт завершения загрузчика до одной секунды. Если процесс ещё жив, очистка и освобождение слота происходят в фоне после его завершения.
