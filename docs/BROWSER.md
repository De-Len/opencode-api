# Browser automation

The gateway runs real Playwright browser sessions. It uses `playwright-core`
with the installed Chrome channel, so no Chromium download is required:

- `BROWSER_HEADLESS=true` by default.
- `BROWSER_EXECUTABLE=/path/to/chrome` overrides the browser binary.
- If Chrome is not installed, install it or set `BROWSER_EXECUTABLE`.

## Session lifecycle

```http
POST /v1/browser/sessions
{
  "url": "https://example.com",
  "headless": true,
  "viewport": { "width": 1280, "height": 800 }
}
```

Response:

```json
{
  "data": {
    "id": "browser_abc123",
    "url": "https://example.com/",
    "title": "Example Domain",
    "tabs": [{ "index": 0, "url": "...", "title": "...", "active": true }],
    "createdAt": "2026-01-01T00:00:00.000Z"
  }
}
```

Sessions are not persisted. Restarting the gateway closes all sessions.

## Snapshot and refs

```http
GET /v1/browser/sessions/:id/snapshot
```

The response contains `url`, `title`, page `text`, and `elements`. Each
interactive element gets a stable-for-this-snapshot ref:

```json
{
  "ref": "e4",
  "tag": "input",
  "type": "email",
  "name": "Email",
  "placeholder": "you@example.com",
  "value": ""
}
```

The implementation writes `data-opencode-ref="e4"` on the node. Click and type
use that attribute. DOM changes can invalidate refs; take a new snapshot after
navigation or major mutations.

## Actions

| Action | Request | Notes |
| --- | --- | --- |
| Navigate | `POST /navigate {"url": "..."}` | `waitUntil: domcontentloaded` |
| Click | `POST /click {"ref": "e4"}` | Waits up to 15s |
| Type | `POST /type {"ref": "e4", "text": "x", "submit": true}` | `fill`, fallback click + keyboard |
| Evaluate | `POST /evaluate {"code": "document.title"}` | Arbitrary JS in page |
| Screenshot | `GET /screenshot?fullPage=true` | PNG |
| Tabs | `GET /tabs` | list |
| Open tab | `POST /tabs {"url": "..."}` | creates and activates |
| Select tab | `POST /tabs/select {"index": 1}` | activates |
| Close tab | `DELETE /tabs/1` | closes |
| Back/forward | `POST /back`, `POST /forward` | browser history |

## Security

- `evaluate` is remote script execution in the page. Restrict the gateway to
  trusted clients and always set `API_TOKEN` in production.
- Browser sessions can reach the network. If you need network isolation, run
  the gateway in a sandbox/container.
- Do not expose the gateway directly to the public internet without auth,
  rate limiting, and a reverse proxy.

## Using the upstream browser tunnel

OpenCode v2 also has a browser attachment tunnel:

```http
GET /v1/raw/api/experimental/browser/tunnel
```

That is a separate feature for the desktop browser extension/app. The
gateway's `/v1/browser/*` API is the automation layer.
