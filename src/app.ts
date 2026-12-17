import crypto from "node:crypto"
import fs from "node:fs/promises"
import Fastify, { type FastifyInstance } from "fastify"
import cors from "@fastify/cors"
import type { AppConfig } from "./config.js"
import type { BrowserManager } from "./browser.js"
import type { UpstreamClient } from "./upstream.js"
import { isApiError } from "./errors.js"
import { registerRoutes } from "./routes.js"

export async function buildApp(config: AppConfig, upstream: UpstreamClient, browser: BrowserManager): Promise<FastifyInstance> {
  const app = Fastify({
    logger: true,
    bodyLimit: 50 * 1024 * 1024,
  })

  const origins = config.corsOrigin === "*" ? "*" : config.corsOrigin.split(",").map((item) => item.trim())
  app.register(cors, {
    origin: origins,
    credentials: false,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  })

  app.addContentTypeParser("application/octet-stream", { parseAs: "buffer" }, (_request, body, done) => {
    done(null, body)
  })
  app.addContentTypeParser("*", { parseAs: "buffer" }, (_request, body, done) => {
    done(null, body)
  })

  const apiToken = config.apiToken
  if (apiToken) {
    app.addHook("onRequest", async (request, reply) => {
      if (request.method === "OPTIONS") return
      const path = request.url.split("?")[0] ?? ""
      if (path === "/v1/health" || path === "/openapi.json" || path === "/docs") return
      if (!path.startsWith("/v1")) return

      const header = request.headers.authorization
      const bearer = header?.startsWith("Bearer ") ? header.slice("Bearer ".length) : undefined
      const apiKey = request.headers["x-api-key"]
      const provided = bearer ?? (typeof apiKey === "string" ? apiKey : undefined)
      if (!provided || !safeEqual(provided, apiToken)) {
        reply.status(401).send({
          error: {
            code: "unauthorized",
            message: "Provide Authorization: Bearer <API_TOKEN> or X-API-Key: <API_TOKEN>",
          },
        })
      }
    })
  }

  app.setErrorHandler((error, _request, reply) => {
    if (isApiError(error)) {
      reply.status(error.status).send({
        error: {
          code: error.code,
          message: error.message,
          details: error.details,
        },
      })
      return
    }
    const status = typeof (error as { statusCode?: unknown }).statusCode === "number"
      ? (error as { statusCode: number }).statusCode
      : 500
    reply.status(status).send({
      error: {
        code: status === 400 ? "bad_request" : "internal_error",
        message: error instanceof Error ? error.message : String(error),
      },
    })
  })

  app.setNotFoundHandler((request, reply) => {
    reply.status(404).send({
      error: {
        code: "not_found",
        message: `No route for ${request.method} ${request.url}`,
      },
    })
  })

  app.get("/openapi.json", async (_request, reply) => {
    const spec = await fs.readFile(new URL("../docs/openapi.json", import.meta.url), "utf8")
    reply.type("application/json").send(JSON.parse(spec))
  })

  app.get("/docs", async (_request, reply) => {
    const html = await fs.readFile(new URL("../docs/index.html", import.meta.url), "utf8")
    reply.type("text/html; charset=utf-8").send(html)
  })

  await registerRoutes(app, { config, upstream, browser })

  return app
}

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a)
  const right = Buffer.from(b)
  if (left.length !== right.length) return false
  return crypto.timingSafeEqual(left, right)
}
