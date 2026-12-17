import { test } from "node:test"
import assert from "node:assert/strict"
import { UpstreamClient } from "../upstream.js"

test("UpstreamClient builds location-scoped URLs", () => {
  const client = new UpstreamClient("http://127.0.0.1:4096/", "secret", "/default")
  const url = client.url("/api/fs/list", { path: "src", limit: 10 }, "/project")
  assert.equal(url.pathname, "/api/fs/list")
  assert.equal(url.searchParams.get("path"), "src")
  assert.equal(url.searchParams.get("limit"), "10")
  assert.equal(url.searchParams.get("location[directory]"), "/project")
})

test("UpstreamClient falls back to the default directory", () => {
  const client = new UpstreamClient("http://127.0.0.1:4096", undefined, "/default")
  const url = client.url("/api/session")
  assert.equal(url.searchParams.get("location[directory]"), "/default")
})

test("UpstreamClient parses upstream error payloads", async () => {
  const client = new UpstreamClient("http://127.0.0.1:4096")
  const response = new Response(JSON.stringify({ message: "session not found" }), {
    status: 404,
    headers: { "content-type": "application/json" },
  })
  await assert.rejects(() => client.parseJson(response), (error: unknown) => {
    assert.ok(error instanceof Error)
    assert.equal((error as { status?: number }).status, 404)
    assert.match(error.message, /session not found/)
    return true
  })
})
