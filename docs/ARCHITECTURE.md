# Architecture

```
your app
   │  HTTP / SSE
   ▼
opencode-api (Fastify gateway)
   │
   ├── auth / CORS / error mapping
   ├── project + location selection
   ├── facade routes (/v1/...)
   ├── browser sessions (Playwright)
   └── raw pass-through (/v1/raw/api/...)
          │  HTTP / SSE / WebSocket ticket
          ▼
     OpenCode v2 server (`opencode serve`)
          │
          ├── SQLite database + sessions + projects
          ├── agents / models / providers / MCP
          ├── filesystem + VCS
          ├── PTYs + shell commands
          └── event bus
```

## Why a gateway instead of a new OpenCode fork

The desktop app is a Rust client over the same local OpenCode v2 server. The
server already owns the durable state: sessions, projects, config, MCP
connections, PTYs and event history. Re-implementing that state would create a
second source of truth and would drift from the desktop app.

The gateway therefore:

1. keeps OpenCode as the authority;
2. adds a stable, small API surface on top of `/api/...`;
3. adds the one capability the server does not own: browser automation;
4. exposes all upstream endpoints for features the facade does not cover.

## Location model

OpenCode v2 scopes most calls to a **location**. A location is a project
directory or a worktree. The server resolves it from:

- `location[directory]` query parameter, or
- `X-Opencode-Directory` header, or
- the server's default directory.

The gateway exposes `directory` as a first-class parameter:

```
GET /v1/files?directory=C:/work/my-app&path=src
```

Internally it becomes:

```
GET /api/fs/list?location[directory]=C%3A%2Fwork%2Fmy-app&path=src
```

`POST /v1/projects` calls `/api/location` to boot the location, then optionally
patches project metadata.

## Project identity

OpenCode stores projects by ID and canonical directory. The desktop app
discovers them and opens a location; it does not create a project row explicitly.
The gateway follows the same rule:

- `POST /v1/projects` opens a directory and returns the location;
- `GET /v1/projects` lists stored projects;
- `DELETE /v1/projects/:id` evicts the location from the server's in-memory
  cache; it does not delete the stored project record (OpenCode has no delete
  route).

Use `directory` for request scoping, not project ID.

## Authentication

Two independent layers:

```
client ── Bearer API_TOKEN ──▶ gateway ── Basic password ──▶ OpenCode
```

- `API_TOKEN` protects the gateway. It is optional for local development.
- `OPENCODE_SERVER_PASSWORD` is the password the OpenCode server expects.
  The gateway sends `Authorization: Basic base64("opencode:<password>")`.

The gateway never forwards the client's `Authorization` header blindly.

## Event stream

`GET /v1/events` forwards the upstream SSE stream byte-for-byte after setting
SSE headers. It does not buffer or re-encode events. This preserves the desktop
app's event payloads.

## Browser automation

Each browser session owns:

- one Playwright browser (`chromium` via installed Chrome by default);
- one browser context;
- one active page plus any additional tabs.

A snapshot assigns `data-opencode-ref` attributes to interactive DOM nodes and
returns `ref` values. Click/type then resolve those refs. The attribute is
temporary page state and is replaced on the next snapshot.

## Failure behavior

- Upstream errors are mapped to the upstream HTTP status and normalized into
  `{ error: { code, message, details } }`.
- If the upstream is unreachable and `OPENCODE_AUTOSTART=false`, requests fail
  with `503 upstream_unavailable`.
- If autostart is enabled, the gateway spawns
  `opencode serve --port <free> --hostname 127.0.0.1`, waits for `/api/info`,
  and keeps the child process for shutdown.

## Compatibility

Tested against OpenCode v2.6.0. The gateway uses only public `/api/...` routes.
Experimental upstream routes may change; they remain available through the raw
pass-through but are not part of the stable facade.
