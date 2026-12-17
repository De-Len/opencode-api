import { spawn, type ChildProcess } from "node:child_process"
import net from "node:net"
import { ApiError } from "./errors.js"
import { UpstreamClient } from "./upstream.js"
import type { AppConfig } from "./config.js"

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer()
    server.on("error", reject)
    server.listen(0, "127.0.0.1", () => {
      const address = server.address()
      if (!address || typeof address === "string") {
        server.close()
        reject(new Error("Could not allocate a local port"))
        return
      }
      const port = address.port
      server.close(() => resolve(port))
    })
  })
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

export interface UpstreamHandle {
  client: UpstreamClient
  child?: ChildProcess
  startedHere: boolean
}

export async function ensureUpstream(config: AppConfig): Promise<UpstreamHandle> {
  const existing = new UpstreamClient(config.upstreamUrl, config.upstreamPassword, config.defaultDirectory)
  if (await isReady(existing)) {
    return { client: existing, startedHere: false }
  }

  if (!config.autostart) {
    throw new ApiError(
      503,
      "upstream_unavailable",
      `OpenCode server is not reachable at ${config.upstreamUrl}. Start it with "opencode serve --port 4096" or set OPENCODE_AUTOSTART=true.`,
    )
  }

  const port = await freePort()
  const args = ["serve", "--port", String(port), "--hostname", "127.0.0.1"]
  const env = { ...process.env }
  if (config.upstreamPassword) env.OPENCODE_SERVER_PASSWORD = config.upstreamPassword

  const child = spawn(config.opencodeCli, args, {
    env,
    stdio: ["ignore", "pipe", "pipe"],
    shell: process.platform === "win32",
  })

  const logs: string[] = []
  const record = (chunk: Buffer) => {
    const text = chunk.toString("utf8")
    for (const line of text.split(/\r?\n/)) {
      if (!line.trim()) continue
      logs.push(line)
      if (logs.length > 60) logs.shift()
    }
  }
  child.stdout?.on("data", record)
  child.stderr?.on("data", record)

  let exited = false
  child.on("exit", () => {
    exited = true
  })

  const url = `http://127.0.0.1:${port}`
  const client = new UpstreamClient(url, config.upstreamPassword, config.defaultDirectory)
  const deadline = Date.now() + 60_000

  while (Date.now() < deadline) {
    if (exited) break
    if (await isReady(client)) {
      return { client, child, startedHere: true }
    }
    await sleep(500)
  }

  child.kill()
  throw new ApiError(
    503,
    "upstream_start_failed",
    `Could not start "${config.opencodeCli} serve". Is the OpenCode v2 CLI installed? Last output: ${logs.slice(-8).join(" | ")}`,
  )
}

async function isReady(client: UpstreamClient): Promise<boolean> {
  try {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 3_000)
    const response = await client.request("/api/info", { signal: controller.signal })
    clearTimeout(timer)
    return response.ok
  } catch {
    return false
  }
}
