import { test, before, after } from "node:test"
import assert from "node:assert/strict"
import http from "node:http"
import fs from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { buildApp } from "../app.js"
import { BrowserManager } from "../browser.js"
import { UpstreamClient } from "../upstream.js"
import type { AppConfig } from "../config.js"

let fake: http.Server
let fakePort = 0
let workspace = ""
let app: Awaited<ReturnType<typeof buildApp>>
let config: AppConfig

function json(response: http.ServerResponse, status: number, payload: unknown) {
  response.writeHead(status, { "content-type": "application/json" })
  response.end(JSON.stringify(payload))
}

async function readBody(request: http.IncomingMessage): Promise<string> {
  const chunks: Buffer[] = []
  for await (const chunk of request) chunks.push(Buffer.from(chunk))
  return Buffer.concat(chunks).toString("utf8")
}

before(async () => {
  workspace = await fs.mkdtemp(path.join(os.tmpdir(), "opencode-api-test-"))

  fake = http.createServer(async (request, response) => {
    const url = new URL(request.url ?? "/", "http://127.0.0.1")
    const directory = url.searchParams.get("location[directory]") ?? workspace

    if (url.pathname === "/api/info") {
      json(response, 200, {
        version: "2.6.0",
        pid: 1,
        hostname: "test",
        urls: ["http://127.0.0.1"],
        paths: { tmp: os.tmpdir() },
      })
      return
    }

    if (url.pathname === "/api/config" && request.method === "GET") {
      json(response, 200, [
        {
          path: path.join(workspace, "opencode.json"),
          source: "project",
          config: { model: "test/model" },
        },
      ])
      return
    }

    if (url.pathname === "/api/location") {
      json(response, 200, {
        directory,
        project: { id: "prj_test", directory, canonical: directory },
      })
      return
    }

    if (url.pathname.startsWith("/api/project/") && request.method === "PATCH") {
      const body = JSON.parse(await readBody(request))
      json(response, 200, {
        id: "prj_test",
        canonical: workspace,
        name: body.name ?? "Test",
        time: { created: 1, updated: 2, active: 1 },
        sandboxes: [],
      })
      return
    }

    if (url.pathname === "/api/project" && request.method === "GET") {
      json(response, 200, [
        {
          id: "prj_test",
          canonical: workspace,
          name: "Test",
          time: { created: 1, updated: 1, active: 1 },
          sandboxes: [],
        },
      ])
      return
    }

    if (url.pathname === "/api/session" && request.method === "POST") {
      const body = JSON.parse(await readBody(request))
      json(response, 200, {
        data: {
          id: "ses_test",
          location: body.location ?? { directory },
        },
      })
      return
    }

    if (url.pathname === "/api/session/ses_test/prompt" && request.method === "POST") {
      if (!(request.headers["content-type"] ?? "").includes("application/json")) {
        json(response, 415, { message: "Unsupported content-type: application/octet-stream" })
        return
      }
      const body = JSON.parse(await readBody(request))
      json(response, 200, {
        data: {
          id: "msg_test",
          sessionID: "ses_test",
          type: "user",
          payload: { text: body.text },
          delivery: "steer",
        },
      })
      return
    }

    if (url.pathname.startsWith("/api/fs/read/")) {
      response.writeHead(200, { "content-type": "text/plain; charset=utf-8" })
      response.end("hello world")
      return
    }

    if (url.pathname === "/api/debug/location" && request.method === "DELETE") {
      response.writeHead(204)
      response.end()
      return
    }

    if (url.pathname === "/api/event") {
      response.writeHead(200, { "content-type": "text/event-stream" })
      response.write("event: server.connected\ndata: {\"type\":\"server.connected\"}\n\n")
      response.end()
      return
    }

    json(response, 404, { message: `fake upstream has no route ${request.method} ${url.pathname}` })
  })

  await new Promise<void>((resolve) => fake.listen(0, "127.0.0.1", resolve))
  fakePort = (fake.address() as { port: number }).port

  config = {
    port: 0,
    host: "127.0.0.1",
    upstreamUrl: `http://127.0.0.1:${fakePort}`,
    upstreamPassword: "secret",
    autostart: false,
    opencodeCli: "opencode",
    defaultDirectory: undefined,
    apiToken: undefined,
    corsOrigin: "*",
    browserHeadless: true,
    browserExecutable: undefined,
    requestTimeoutMs: 60_000,
  }

  const upstream = new UpstreamClient(config.upstreamUrl, config.upstreamPassword)
  app = await buildApp(config, upstream, new BrowserManager({ headless: true }))
})

after(async () => {
  await app.close()
  await new Promise<void>((resolve) => fake.close(() => resolve()))
  await fs.rm(workspace, { recursive: true, force: true })
})

test("health reports upstream", async () => {
  const response = await app.inject({ method: "GET", url: "/v1/health" })
  assert.equal(response.statusCode, 200)
  const body = JSON.parse(response.body)
  assert.equal(body.ok, true)
  assert.equal(body.upstream.version, "2.6.0")
})

test("config is location-scoped", async () => {
  const response = await app.inject({
    method: "GET",
    url: `/v1/config?directory=${encodeURIComponent(workspace)}`,
  })
  assert.equal(response.statusCode, 200)
  const body = JSON.parse(response.body)
  assert.equal(body[0].source, "project")
})

test("open project returns a location and 201", async () => {
  const response = await app.inject({
    method: "POST",
    url: "/v1/projects",
    payload: { directory: workspace, name: "Test" },
  })
  assert.equal(response.statusCode, 201)
  const body = JSON.parse(response.body)
  assert.equal(body.directory, workspace)
  assert.equal(body.location.project.id, "prj_test")
})

test("session creation injects location", async () => {
  const response = await app.inject({
    method: "POST",
    url: `/v1/sessions?directory=${encodeURIComponent(workspace)}`,
    payload: { title: "Test session" },
  })
  assert.equal(response.statusCode, 200)
  const body = JSON.parse(response.body)
  assert.equal(body.data.id, "ses_test")
  assert.equal(body.data.location.directory, workspace)
})

test("prompt forwards JSON content-type and v2 text payload", async () => {
  const response = await app.inject({
    method: "POST",
    url: `/v1/sessions/ses_test/prompt?directory=${encodeURIComponent(workspace)}`,
    payload: { text: "Reply with OK" },
  })
  assert.equal(response.statusCode, 200)
  const body = JSON.parse(response.body)
  assert.equal(body.data.payload.text, "Reply with OK")
})

test("raw file read preserves bytes", async () => {
  const response = await app.inject({
    method: "GET",
    url: `/v1/files/read?directory=${encodeURIComponent(workspace)}&path=hello.txt`,
  })
  assert.equal(response.statusCode, 200)
  assert.equal(response.body, "hello world")
})

test("project delete evicts the location", async () => {
  const response = await app.inject({ method: "DELETE", url: "/v1/projects/prj_test" })
  assert.equal(response.statusCode, 204)
})

test("raw pass-through forwards the upstream path", async () => {
  const response = await app.inject({
    method: "GET",
    url: `/v1/raw/api/info?directory=${encodeURIComponent(workspace)}`,
  })
  assert.equal(response.statusCode, 200)
  assert.equal(JSON.parse(response.body).version, "2.6.0")
})

test("API_TOKEN protects /v1 routes", async () => {
  const upstream = new UpstreamClient(config.upstreamUrl, config.upstreamPassword)
  const protectedApp = await buildApp({ ...config, apiToken: "secret-token" }, upstream, new BrowserManager({ headless: true }))
  const unauthorized = await protectedApp.inject({ method: "GET", url: "/v1/projects" })
  assert.equal(unauthorized.statusCode, 401)
  const authorized = await protectedApp.inject({
    method: "GET",
    url: "/v1/projects",
    headers: { authorization: "Bearer secret-token" },
  })
  assert.equal(authorized.statusCode, 200)
  await protectedApp.close()
})
