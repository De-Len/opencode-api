# opencode-api

[![CI](https://github.com/De-Len/opencode-api/actions/workflows/ci.yml/badge.svg)](https://github.com/De-Len/opencode-api/actions/workflows/ci.yml)

A stable, documented REST API around **OpenCode v2**, so the capabilities of the
OpenCode desktop app can be used from your own application.

> **Not affiliated with the OpenCode team.** This is an independent gateway built
> on top of the public OpenCode v2 HTTP API. The name is used only to describe
> compatibility. OpenCode itself is MIT-licensed and lives at
> <https://github.com/anomalyco/opencode>.

## Why this exists

OpenCode already exposes an HTTP server, but the older `session`/`config` API is
legacy and does not cover the desktop feature set. The v2 API (`/api/...`) does,
but it is large, experimental in places, and awkward to use directly from a
product:

- it requires location selection (`location[directory]` / `X-Opencode-Directory`);
- project, config, filesystem, sessions, MCP, PTY and VCS routes are spread
  across many endpoints;
- browser automation is not part of the server API;
- authentication and CORS are not opinionated for product use.

`opencode-api` wraps that server in one stable, versioned surface:

| Area | What you can do |
| --- | --- |
| Projects | list projects, open a directory, update metadata, list/create/remove worktrees, evict a location |
| Configuration | read resolved config documents, list shells, patch global config, reload locations |
| Files | list, find, read (raw or JSON text), write, watch/unwatch |
| Sessions | create/list/get/update/delete, prompt, messages, fork, switch agent/model, compact, interrupt, context, diff |
| Models & providers | list models/providers, default model |
| Agents & commands | list agents/commands/skills |
| MCP | list servers, add/remove/connect/disconnect, read resources |
| Terminals | PTY lifecycle and shell command execution/output |
| VCS | status, diff, branches, base, init |
| Permissions & forms | list requests, reply to permission/form prompts |
| Browser | real browser sessions with navigate, snapshot, click, type, evaluate, screenshot, tabs |
| Events | SSE stream with the same event payloads as the desktop app |
| Pass-through | every OpenCode v2 endpoint remains available under `/v1/raw/api/...` |

## Requirements

- Node.js 20.10+ (Node 24 tested)
- OpenCode **v2** CLI (`npm i -g @opencode/cli@latest`) or a running OpenCode v2
  server
- Chrome/Chromium only if you use browser automation

The old `opencode` 1.x CLI is **not** compatible with the v2 API.

## Quick start

```bash
git clone https://github.com/De-Len/opencode-api.git
cd opencode-api
npm install
cp .env.example .env
```

Install the OpenCode v2 CLI once, then start the server in another terminal:

```bash
npm i -g @opencode/cli@latest
opencode serve --port 4096
# optional: OPENCODE_SERVER_PASSWORD=secret opencode serve --port 4096
```

If `opencode` is not found, the CLI is not installed or an old 1.x binary is on
`PATH`. Install `@opencode/cli` as above and check `opencode --version`.

Then start the gateway:

```bash
npm run dev
# or: npm run build && npm start
```

Open <http://127.0.0.1:8787/docs> for the API reference.

If you want the gateway to start OpenCode itself:

```env
OPENCODE_AUTOSTART=true
OPENCODE_CLI=opencode
OPENCODE_SERVER_PASSWORD=secret
```

## Example

```bash
# Health / upstream version
curl http://127.0.0.1:8787/v1/health

# Open a project directory (creates the OpenCode location)
curl -X POST http://127.0.0.1:8787/v1/projects \
  -H 'Content-Type: application/json' \
  -d '{"directory":"C:/work/my-app","name":"My App"}'

# Read resolved configuration for the project
curl 'http://127.0.0.1:8787/v1/config?directory=C:/work/my-app'

# Create a session
curl -X POST 'http://127.0.0.1:8787/v1/sessions?directory=C:/work/my-app' \
  -H 'Content-Type: application/json' \
  -d '{"title":"Fix the login bug"}'

# Send a prompt
curl -X POST 'http://127.0.0.1:8787/v1/sessions/<sessionID>/prompt' \
  -H 'Content-Type: application/json' \
  -d '{"text":"Explain the authentication flow"}'

# Stream events
curl -N 'http://127.0.0.1:8787/v1/events?directory=C:/work/my-app'
```

## Browser automation

```bash
# Create a browser session
curl -X POST http://127.0.0.1:8787/v1/browser/sessions \
  -H 'Content-Type: application/json' \
  -d '{"url":"https://example.com","headless":true}'

# Get a snapshot with element refs
curl http://127.0.0.1:8787/v1/browser/sessions/<id>/snapshot

# Click / type / evaluate / screenshot
curl -X POST http://127.0.0.1:8787/v1/browser/sessions/<id>/click \
  -H 'Content-Type: application/json' -d '{"ref":"e3"}'

curl -X POST http://127.0.0.1:8787/v1/browser/sessions/<id>/type \
  -H 'Content-Type: application/json' -d '{"ref":"e5","text":"hello","submit":true}'

curl -X POST http://127.0.0.1:8787/v1/browser/sessions/<id>/evaluate \
  -H 'Content-Type: application/json' -d '{"code":"document.title"}'

curl -o page.png http://127.0.0.1:8787/v1/browser/sessions/<id>/screenshot
```

See [`docs/BROWSER.md`](docs/BROWSER.md) for details and security notes.

## Authentication

Set `API_TOKEN` to protect the gateway:

```bash
curl -H 'Authorization: Bearer <API_TOKEN>' http://127.0.0.1:8787/v1/projects
```

The gateway forwards to OpenCode with Basic auth when
`OPENCODE_SERVER_PASSWORD` is set. The desktop app and CLI use the same local
server, so you can point the gateway at an existing daemon.

## Documentation

- [`docs/API.md`](docs/API.md) — endpoint reference
- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) — how the gateway maps to OpenCode
- [`docs/EXAMPLES.md`](docs/EXAMPLES.md) — JavaScript/curl recipes
- [`docs/BROWSER.md`](docs/BROWSER.md) — browser automation contract
- [`openapi.json`](docs/openapi.json) — machine-readable facade spec
- [`sdk/client.ts`](sdk/client.ts) — typed TypeScript client

## Design notes

- The gateway is stateless with respect to OpenCode data. It does not copy
  sessions or projects; it selects an OpenCode location and proxies the request.
- `directory` is accepted as a query parameter, `X-Project-Directory` header, or
  JSON `directory` field. It is translated to `location[directory]` upstream.
- `/v1/raw/api/...` proxies the complete v2 surface, including experimental
  endpoints. This is the escape hatch when the facade does not expose something.
- Browser sessions are in-process Playwright sessions. They are not persisted
  across gateway restarts.

## License

MIT. OpenCode is MIT-licensed; this repository contains no OpenCode source code.
