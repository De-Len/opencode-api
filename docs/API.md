# API reference

Base URL: `http://127.0.0.1:8787`

All responses are JSON unless noted. Errors use:

```json
{
  "error": {
    "code": "invalid_request",
    "message": "Human readable message",
    "details": {}
  }
}
```

Status codes follow the upstream OpenCode server: `400`, `401`, `403`, `404`,
`409`, `422`, `500`, `503`.

## Authentication

If `API_TOKEN` is set, every `/v1` request must include:

```http
Authorization: Bearer <API_TOKEN>
```

or:

```http
X-API-Key: <API_TOKEN>
```

`/v1/health`, `/openapi.json` and `/docs` are public.

## Selecting a project / location

OpenCode v2 operates on a **location** (a project directory or worktree).
The gateway accepts the directory in three ways:

```http
GET /v1/config?directory=C:/work/my-app
GET /v1/config
X-Project-Directory: C:/work/my-app
```

The value is forwarded upstream as `location[directory]`. When omitted, the
OpenCode server's default location or `OPENCODE_DEFAULT_DIRECTORY` is used.

---

## Health and server

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/v1/health` | Gateway status and upstream reachability. |
| `GET` | `/v1/info` | OpenCode server info (`/api/info`). |

## Configuration

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/v1/config` | Resolved config documents and sources for a location. |
| `GET` | `/v1/config/shells` | Available shells. |
| `PATCH` | `/v1/config` | Patch the highest-precedence global config. |
| `POST` | `/v1/config/reload` | Rebuild all loaded locations. |
| `GET` | `/v1/location` | Resolve a location (directory + project). |
| `GET` | `/v1/locations` | List loaded locations. |

Example config response (shape from OpenCode):

```json
[
  {
    "path": "/home/user/.config/opencode/opencode.json",
    "source": "global",
    "config": { "model": "anthropic/claude-sonnet-4-5" }
  },
  {
    "path": "/work/my-app/opencode.json",
    "source": "project",
    "config": {}
  }
]
```

## Projects and worktrees

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/v1/projects` | List known projects. |
| `POST` | `/v1/projects` | Open/register a directory. Body: `{ "directory": "...", "name": "..." }`. |
| `GET` | `/v1/projects/:projectID` | Read one project from the list. |
| `PATCH` | `/v1/projects/:projectID` | Update canonical directory, name, icon, commands. |
| `DELETE` | `/v1/projects/:projectID` | Evict the project's location from the server (does not delete stored project data). |
| `GET` | `/v1/worktrees?projectID=...` | List worktrees. |
| `POST` | `/v1/worktrees` | Create a worktree. Body from OpenCode `Worktree.CreateInput`. |
| `DELETE` | `/v1/worktrees` | Remove a worktree. Body from `Worktree.RemoveInput`. |
| `POST` | `/v1/worktrees/refresh` | Refresh worktree inventory. Body: `{ "projectID": "..." }`. |

`POST /v1/projects` validates the directory and loads the OpenCode location.
If `name` is supplied, it also patches the project metadata.

## Filesystem

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/v1/files?path=...` | List directory entries. |
| `GET` | `/v1/files/find?query=...&type=file` | Recursively find files. |
| `GET` | `/v1/files/read?path=src/index.ts` | Raw file bytes (HTTP Range/ETag supported by upstream). |
| `GET` | `/v1/files/content?path=src/index.ts` | JSON `{ path, content, encoding, size }` (max 2 MB). |
| `PUT` | `/v1/files/write?path=src/new.ts` | Write raw request body; creates parent directories. |
| `POST` | `/v1/files/watch` | Watch a file. Body: `{ "path": "src/index.ts" }`. |
| `DELETE` | `/v1/files/watch` | Stop watching. Body: `{ "path": "src/index.ts" }`. |

Paths are relative to the selected location unless the upstream endpoint allows
absolute paths.

## Sessions

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/v1/sessions` | List sessions with cursor filters (`limit`, `search`, `archived`, `directory`, `subpath`). |
| `POST` | `/v1/sessions` | Create session. Body may include `title`, `agent`, `model`, `parentID`, `metadata`, `permissions`, `directory`. |
| `GET` | `/v1/sessions/:sessionID` | Get session. |
| `PATCH` | `/v1/sessions/:sessionID` | Update session. |
| `DELETE` | `/v1/sessions/:sessionID` | Delete session. |
| `GET` | `/v1/sessions/:sessionID/messages` | List messages. |
| `GET` | `/v1/sessions/:sessionID/messages/:messageID` | Get one message. |
| `POST` | `/v1/sessions/:sessionID/prompt` | Send a prompt. Body from OpenCode `PromptInput`. |
| `POST` | `/v1/sessions/:sessionID/interrupt` | Interrupt execution. |
| `POST` | `/v1/sessions/:sessionID/fork` | Fork session. |
| `POST` | `/v1/sessions/:sessionID/agent` | Switch agent. |
| `POST` | `/v1/sessions/:sessionID/model` | Switch model. |
| `POST` | `/v1/sessions/:sessionID/compact` | Compact context. |
| `GET` | `/v1/sessions/:sessionID/context` | Context entries. |
| `GET` | `/v1/sessions/:sessionID/diff` | Session file diff. |
| `POST` | `/v1/sessions/:sessionID/shell` | Run a session shell command. |

Prompt body examples:

```json
{
  "text": "Fix the failing test"
}
```

```json
{
  "text": "Look at the attached screenshot and propose a fix.",
  "files": [
    { "uri": "file:///C:/work/my-app/screenshot.png" }
  ]
}
```

The OpenCode v2 `PromptInput` schema is `{ text, files?, agents?, skills? }`.
Attachments use `uri` values (`file:`, `data:`, or a `media:` ref), not a
`path`/`type` pair. The client can add `metadata`, `delivery`, `resume`, and an
idempotency `id`. See `docs/EXAMPLES.md` and `/v1/raw/api/...` for the full
upstream contract.

## Models, agents, providers, commands, skills

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/v1/models` | Available models. |
| `GET` | `/v1/models/default` | Default model. |
| `GET` | `/v1/providers` | Providers. |
| `GET` | `/v1/providers/:providerID` | One provider. |
| `GET` | `/v1/agents` | Agents. |
| `GET` | `/v1/agents/:agentID` | One agent. |
| `GET` | `/v1/commands` | Commands. |
| `GET` | `/v1/skills` | Skills. |

## MCP

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/v1/mcp` | List MCP servers. |
| `GET` | `/v1/mcp/resources` | List MCP resources. |
| `PUT` | `/v1/mcp/:server` | Add/update MCP server. |
| `DELETE` | `/v1/mcp/:server` | Remove MCP server. |
| `POST` | `/v1/mcp/:server/connect` | Connect. |
| `POST` | `/v1/mcp/:server/disconnect` | Disconnect. |

## Terminals and shell

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/v1/terminals` | List PTY sessions. |
| `POST` | `/v1/terminals` | Create PTY. Body: `{ command?, args?, cwd?, title?, env? }`. |
| `GET` | `/v1/terminals/:ptyID` | Get PTY. |
| `PUT` | `/v1/terminals/:ptyID` | Update title / viewport. |
| `DELETE` | `/v1/terminals/:ptyID` | Remove PTY. |
| `POST` | `/v1/terminals/:ptyID/connect-token` | Short-lived token for the upstream WebSocket. |
| `GET` | `/v1/shell` | List running shell commands. |
| `POST` | `/v1/shell` | Run a command; body from `Shell` schema. |
| `GET` | `/v1/shell/:id` | Command status. |
| `GET` | `/v1/shell/:id/output` | Command output. |
| `DELETE` | `/v1/shell/:id` | Remove command. |

The PTY output stream itself is a WebSocket at
`/api/pty/:ptyID/connect?ticket=...` on the OpenCode server. The gateway exposes
the connect-token; use `/v1/raw/api/pty/:ptyID/connect?ticket=...` for the
upgrade if your client supports WebSockets.

## VCS

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/v1/vcs` | VCS info. |
| `GET` | `/v1/vcs/status` | Status. |
| `GET` | `/v1/vcs/diff` | Diff. |
| `GET` | `/v1/vcs/branch` | Branches. |
| `GET` | `/v1/vcs/base` | Review base. |
| `POST` | `/v1/vcs/init` | Initialize repository. |

## Permissions and forms

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/v1/permissions/requests` | Pending permission requests. |
| `GET` | `/v1/permissions/saved` | Saved rules. |
| `GET` | `/v1/sessions/:sessionID/permissions` | Session permissions. |
| `POST` | `/v1/sessions/:sessionID/permissions/:requestID/reply` | Reply to permission. |
| `GET` | `/v1/forms` | Pending forms. |
| `GET` | `/v1/sessions/:sessionID/forms` | Session forms. |
| `POST` | `/v1/sessions/:sessionID/forms/:formID/reply` | Reply to a form. |

## Events

`GET /v1/events` streams Server-Sent Events from OpenCode's `/api/event`.

Optional query:

- `types=session.execution.started,session.step.ended` — only these event types
  (plus the initial `server.connected`).

Example:

```bash
curl -N 'http://127.0.0.1:8787/v1/events?types=session.execution.started'
```

```text
data: {"id":"...","type":"session.execution.started","data":{...}}

```

The v2 event bus uses types such as `session.created`, `session.execution.*`,
`session.step.*`, `session.text.*`, `session.tool.*`, `session.inbox.*`, and
`server.connected`. The exact union is defined by OpenCode's event schema; an
unknown `types` value returns HTTP 400.

The stream is volatile: a slow consumer can be disconnected, and events during
a disconnect are missed. Reconnect with the last event ID if your client
tracks it.

## Browser automation

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/v1/browser/sessions` | List browser sessions. |
| `POST` | `/v1/browser/sessions` | Create session. Body: `{ url?, headless?, viewport? }`. |
| `GET` | `/v1/browser/sessions/:id` | Session info. |
| `DELETE` | `/v1/browser/sessions/:id` | Close session. |
| `POST` | `/v1/browser/sessions/:id/navigate` | `{ "url": "..." }`. |
| `GET` | `/v1/browser/sessions/:id/snapshot` | Ref list + page text. |
| `POST` | `/v1/browser/sessions/:id/click` | `{ "ref": "e3" }`. |
| `POST` | `/v1/browser/sessions/:id/type` | `{ "ref": "e5", "text": "hello", "submit": true }`. |
| `POST` | `/v1/browser/sessions/:id/evaluate` | `{ "code": "document.title" }`. |
| `GET` | `/v1/browser/sessions/:id/screenshot?fullPage=true` | PNG. |
| `GET` | `/v1/browser/sessions/:id/tabs` | Tab list. |
| `POST` | `/v1/browser/sessions/:id/tabs` | Open tab. |
| `POST` | `/v1/browser/sessions/:id/tabs/select` | Select tab. |
| `DELETE` | `/v1/browser/sessions/:id/tabs/:index` | Close tab. |
| `POST` | `/v1/browser/sessions/:id/back` | Go back. |
| `POST` | `/v1/browser/sessions/:id/forward` | Go forward. |

Snapshot response:

```json
{
  "data": {
    "url": "https://example.com",
    "title": "Example Domain",
    "text": "...",
    "elements": [
      { "ref": "e1", "tag": "a", "href": "https://example.com", "text": "More information..." }
    ]
  }
}
```

Refs are assigned to interactive DOM nodes during the snapshot. Take a new
snapshot after navigation or DOM changes.

## Raw pass-through

Every OpenCode v2 route is available through:

```http
ANY /v1/raw/api/<upstream-path>
```

Examples:

```bash
curl 'http://127.0.0.1:8787/v1/raw/api/experimental/session/stats?directory=C:/work/my-app'
curl -X POST 'http://127.0.0.1:8787/v1/raw/api/experimental/generate/image' ...
curl 'http://127.0.0.1:8787/v1/raw/api/experimental/browser/tunnel'
```

This is intentionally broad: it exposes the full server surface, including
experimental routes. Protect the gateway with `API_TOKEN`.

## CORS and limits

- CORS origins are configured by `CORS_ORIGIN` (`*` or comma-separated).
- Request bodies are limited to 50 MB.
- `/v1/files/content` limits JSON text to 2 MB; use the raw endpoint for larger
  files.
- Browser `evaluate` executes arbitrary JavaScript in the page. Do not expose
  that endpoint to untrusted clients.
