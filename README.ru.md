# opencode-api

Стабильный документированный REST API для **OpenCode v2**, позволяющий
использовать возможности десктопного приложения OpenCode из собственного
приложения.

> **Не связано с командой OpenCode.** Это независимый шлюз, построенный на
> публичном HTTP API OpenCode v2. OpenCode распространяется по лицензии MIT:
> <https://github.com/anomalyco/opencode>.

## Зачем это нужно

У OpenCode есть HTTP-сервер, но старый API (`session`/`config`) устарел и не
покрывает функции десктопного приложения. API v2 (`/api/...`) покрывает их, но
неудобен для продукта:

- требуется выбор локации (`location[directory]` / `X-Opencode-Directory`);
- проект, конфигурация, файлы, сессии, MCP, PTY и VCS разнесены по десяткам
  endpoint'ов;
- автоматизация браузера не входит в API сервера;
- аутентификация и CORS не настроены для использования в приложении.

`opencode-api` даёт единую версионированную поверхность:

| Область | Возможности |
| --- | --- |
| Проекты | список, открытие директории, обновление, worktree |
| Конфигурация | чтение, список shell'ов, изменение глобального конфига, reload |
| Файлы | список, поиск, чтение, запись, watch |
| Сессии | создание, список, prompt, сообщения, fork, agent/model, compact, interrupt |
| Модели и провайдеры | список, модель по умолчанию |
| Агенты и команды | список |
| MCP | серверы, connect/disconnect, ресурсы |
| Терминалы | PTY и shell-команды |
| VCS | status, diff, branches |
| Права и формы | запросы и ответы |
| Браузер | navigate, snapshot, click, type, evaluate, screenshot, tabs |
| События | SSE-поток |
| Pass-through | все endpoint'ы v2 через `/v1/raw/api/...` |

## Требования

- Node.js 20.10+
- OpenCode **v2** CLI (`npm i -g @opencode/cli@latest`) или запущенный сервер v2
- Chrome/Chromium — только для автоматизации браузера

Старый CLI `opencode` 1.x не совместим с API v2.

## Быстрый старт

```bash
git clone https://github.com/De-Len/opencode-api.git
cd opencode-api
npm install
cp .env.example .env
```

Установите CLI OpenCode v2 один раз, затем запустите сервер:

```bash
npm i -g @opencode/cli@latest
opencode serve --port 4096
# при необходимости:
# OPENCODE_SERVER_PASSWORD=secret opencode serve --port 4096
```

Если команда `opencode` не найдена, CLI не установлен или в `PATH` остался
старый 1.x. Установите `@opencode/cli` и проверьте `opencode --version`.

Запустите шлюз:

```bash
npm run dev
# или: npm run build && npm start
```

Документация: <http://127.0.0.1:8787/docs>

Автозапуск OpenCode:

```env
OPENCODE_AUTOSTART=true
OPENCODE_CLI=opencode
```

## Пример

```bash
curl http://127.0.0.1:8787/v1/health

curl -X POST http://127.0.0.1:8787/v1/projects \
  -H 'Content-Type: application/json' \
  -d '{"directory":"C:/work/my-app","name":"My App"}'

curl 'http://127.0.0.1:8787/v1/config?directory=C:/work/my-app'

curl -X POST 'http://127.0.0.1:8787/v1/sessions?directory=C:/work/my-app' \
  -H 'Content-Type: application/json' \
  -d '{"title":"Fix the login bug"}'
```

## Аутентификация

```bash
export API_TOKEN=secret
curl -H 'Authorization: Bearer secret' http://127.0.0.1:8787/v1/projects
```

Пароль OpenCode передаётся через `OPENCODE_SERVER_PASSWORD` и Basic auth.

## Документация

- [`docs/API.md`](docs/API.md)
- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)
- [`docs/EXAMPLES.md`](docs/EXAMPLES.md)
- [`docs/BROWSER.md`](docs/BROWSER.md)
- [`docs/openapi.json`](docs/openapi.json)

## Лицензия

MIT.
