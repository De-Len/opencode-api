import type { FastifyReply, FastifyRequest } from "fastify"
import { UpstreamError } from "./errors.js"

export function directoryFrom(request: FastifyRequest): string | undefined {
  const query = request.query as Record<string, unknown>
  const fromQuery = query.directory ?? query["location[directory]"]
  if (typeof fromQuery === "string" && fromQuery.length > 0) return fromQuery
  const header = request.headers["x-project-directory"] ?? request.headers["x-opencode-directory"]
  if (typeof header === "string" && header.length > 0) return header
  return undefined
}

export function queryWithoutDirectory(request: FastifyRequest): Record<string, string | number | boolean> {
  const query = { ...(request.query as Record<string, unknown>) }
  delete query.directory
  delete query["location[directory]"]
  const result: Record<string, string | number | boolean> = {}
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined) continue
    if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") result[key] = value
  }
  return result
}

export function bodyForUpstream(request: FastifyRequest): string | Buffer | undefined {
  if (request.body === undefined) return undefined
  if (Buffer.isBuffer(request.body)) return request.body
  if (typeof request.body === "string") return request.body
  if (typeof request.body === "object" && request.body !== null) return JSON.stringify(request.body)
  return String(request.body)
}

export async function forwardResponse(reply: FastifyReply, response: Response): Promise<void> {
  const contentType = response.headers.get("content-type") ?? ""

  if (contentType.includes("text/event-stream")) {
    await forwardSse(reply, response)
    return
  }

  const body = Buffer.from(await response.arrayBuffer())
  reply.status(response.status)
  if (contentType) reply.header("content-type", contentType)
  const etag = response.headers.get("etag")
  if (etag) reply.header("etag", etag)
  const lastModified = response.headers.get("last-modified")
  if (lastModified) reply.header("last-modified", lastModified)
  if (body.length === 0) {
    reply.send()
  } else if (contentType.includes("application/json") || contentType.includes("+json")) {
    try {
      reply.send(JSON.parse(body.toString("utf8")))
    } catch {
      reply.send(body)
    }
  } else {
    reply.send(body)
  }
}

export async function forwardSse(reply: FastifyReply, response: Response): Promise<void> {
  reply.hijack()
  reply.raw.writeHead(response.status, {
    "content-type": "text/event-stream; charset=utf-8",
    "cache-control": "no-cache, no-transform",
    connection: "keep-alive",
    "x-accel-buffering": "no",
  })

  const reader = response.body?.getReader()
  if (!reader) {
    reply.raw.end()
    return
  }

  const abort = new AbortController()
  reply.raw.on("close", () => {
    abort.abort()
    reader.cancel().catch(() => undefined)
  })

  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      if (value) reply.raw.write(Buffer.from(value))
    }
  } catch (error) {
    if (!abort.signal.aborted) {
      // The stream is already hijacked, so no JSON error can be sent.
      reply.raw.write(`event: error\ndata: ${JSON.stringify({ message: String(error) })}\n\n`)
    }
  } finally {
    reply.raw.end()
  }
}

export function requireUpstreamSuccess(response: Response, payload: unknown): void {
  if (!response.ok) {
    throw new UpstreamError(response.status, messageOf(payload, response.status), payload)
  }
}

function messageOf(payload: unknown, status: number): string {
  if (payload && typeof payload === "object") {
    const record = payload as Record<string, unknown>
    const message = record.message ?? record.error ?? record.detail
    if (typeof message === "string" && message.length > 0) return message
  }
  if (typeof payload === "string" && payload.length > 0) return payload
  return `OpenCode upstream returned HTTP ${status}`
}
