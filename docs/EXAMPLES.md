# Examples

## 1. Create a client

```ts
import { OpenCodeApiClient } from "./sdk/client.js"

const api = new OpenCodeApiClient({
  baseUrl: "http://127.0.0.1:8787",
  token: process.env.API_TOKEN,
})
```

## 2. Open a project and list config

```ts
const project = await api.openProject({
  directory: "C:/work/my-app",
  name: "My App",
})

const config = await api.getConfig({ directory: project.directory })
console.log(config)
```

## 3. Create a session and prompt

```ts
const session = await api.createSession({
  directory: "C:/work/my-app",
  title: "Fix the login bug",
})

await api.prompt(session.id, {
  text: "Find why login fails and propose a fix.",
})

const messages = await api.listMessages(session.id)
console.log(messages)
```

## 4. Stream events

```ts
for await (const event of api.streamEvents({ directory: "C:/work/my-app" })) {
  console.log(event.type, event.data)
}
```

## 5. Work with files

```ts
const entries = await api.listFiles({ directory: "C:/work/my-app", path: "src" })
const file = await api.readFileText({ directory: "C:/work/my-app", path: "src/app.ts" })
await api.writeFile({
  directory: "C:/work/my-app",
  path: "src/generated.ts",
  content: "export const generated = true\n",
})
```

## 6. Browser automation

```ts
const browser = await api.createBrowser({ url: "https://example.com" })
const snapshot = await api.browserSnapshot(browser.id)
console.log(snapshot.elements)

await api.browserClick(browser.id, "e1")
await api.browserType(browser.id, "e2", "hello", true)
const title = await api.browserEvaluate(browser.id, "document.title")
const png = await api.browserScreenshot(browser.id)
```

## 7. Run a shell command

```ts
const job = await api.runShell({
  directory: "C:/work/my-app",
  command: "npm test",
})
const output = await api.shellOutput(job.id)
```

## 8. Raw upstream endpoint

```ts
const stats = await api.raw("/api/experimental/session/stats", {
  directory: "C:/work/my-app",
})
```

## 9. curl recipes

```bash
# list projects
curl 'http://127.0.0.1:8787/v1/projects'

# read config
curl 'http://127.0.0.1:8787/v1/config?directory=C%3A%2Fwork%2Fmy-app'

# files
curl 'http://127.0.0.1:8787/v1/files?directory=C%3A%2Fwork%2Fmy-app&path=src'

# create session
curl -X POST 'http://127.0.0.1:8787/v1/sessions?directory=C%3A%2Fwork%2Fmy-app' \
  -H 'content-type: application/json' \
  -d '{"title":"Review this repo"}'

# events
curl -N 'http://127.0.0.1:8787/v1/events?directory=C%3A%2Fwork%2Fmy-app'

# screenshot
curl -o page.png 'http://127.0.0.1:8787/v1/browser/sessions/<id>/screenshot'
```
