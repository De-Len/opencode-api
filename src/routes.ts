import fs from "node:fs/promises"
import path from "node:path"
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify"
import { z } from "zod"
import type { AppConfig } from "./config.js"
import type { BrowserManager } from "./browser.js"
import { ApiError } from "./errors.js"
import type { UpstreamClient } from "./upstream.js"
import {
  bodyForUpstream,
  directoryFrom,
  forwardResponse,
  queryWithoutDirectory,
} from "./http.js"

export interface RouteContext {
  config: AppConfig
  upstream: UpstreamClient
  browser: BrowserManager
}

const CreateProject = z.object({
  directory: z.string().min(1),
  name: z.string().min(1).optional(),
})

const CreateSession = z
  .object({
    directory: z.string().optional(),
    title: z.string().optional(),
    agent: z.string().optional(),
    model: z.unknown().optional(),
    parentID: z.string().optional(),
    metadata: z.unknown().optional(),
    permissions: z.unknown().optional(),
  })
  .passthrough()

const CreateBrowser = z.object({
  url: z.string().optional(),
  headless: z.boolean().optional(),
  viewport: z
    .object({ width: z.number().int().positive(), height: z.number().int().positive() })
    .optional(),
})

const Navigate = z.object({ url: z.string().min(1) })
const Click = z.object({ ref: z.string().min(1) })
const Type = z.object({ ref: z.string().min(1), text: z.string(), submit: z.boolean().optional() })
const Evaluate = z.object({ code: z.string().min(1) })
const OpenTab = z.object({ url: z.string().optional() })
const SelectTab = z.object({ index: z.number().int().nonnegative() })

function parse<T extends z.ZodTypeAny>(schema: T, value: unknown): z.infer<T> {
  const result = schema.safeParse(value)
  if (!result.success) {
    throw new ApiError(400, "invalid_request", "Invalid request body", result.error.flatten())
  }
  return result.data
}

async function projectList(ctx: RouteContext, request: FastifyRequest): Promise<unknown> {
  const response = await ctx.upstream.request("/api/project", {
    query: { ...queryWithoutDirectory(request) },
    directory: directoryFrom(request),
    headers: { accept: "application/json" },
  })
  return ctx.upstream.parseJson(response)
}

export async function registerRoutes(app: FastifyInstance, ctx: RouteContext): Promise<void> {
  const proxy = async (
    request: FastifyRequest,
    reply: FastifyReply,
    upstreamPath: string,
    options: {
      method?: string
      query?: Record<string, string | number | boolean>
      body?: string | Buffer
      headers?: Record<string, string>
    } = {},
  ) => {
    const body = options.body ?? bodyForUpstream(request)
    const contentType =
      body === undefined
        ? undefined
        : Buffer.isBuffer(body)
          ? "application/octet-stream"
          : request.headers["content-type"] ?? "application/json"
    const response = await ctx.upstream.request(upstreamPath, {
      method: options.method ?? request.method,
      query: { ...queryWithoutDirectory(request), ...(options.query ?? {}) },
      directory: directoryFrom(request),
      headers: {
        accept: request.headers.accept ?? "application/json",
        ...(contentType ? { "content-type": contentType } : {}),
        ...(options.headers ?? {}),
      },
      body,
    })
    await forwardResponse(reply, response)
  }

  app.get("/v1/health", async (_request, reply) => {
    let upstream:
      | { ok: true; version?: string; hostname?: string }
      | { ok: false; error: string } = { ok: false, error: "unreachable" }
    try {
      const info = await ctx.upstream.json<Record<string, unknown>>("/api/info")
      upstream = {
        ok: true,
        version: typeof info.version === "string" ? info.version : undefined,
        hostname: typeof info.hostname === "string" ? info.hostname : undefined,
      }
    } catch (error) {
      upstream = { ok: false, error: error instanceof Error ? error.message : String(error) }
    }
    reply.send({
      ok: upstream.ok,
      gateway: {
        version: "1.0.0",
        browserSessions: (await ctx.browser.list()).length,
      },
      upstream,
    })
  })

  app.get("/v1/info", async (request, reply) => proxy(request, reply, "/api/info"))

  /* ------------------------------------------------------------------ */
  /* Configuration and location                                         */
  /* ------------------------------------------------------------------ */

  app.get("/v1/config", async (request, reply) => proxy(request, reply, "/api/config"))
  app.get("/v1/config/shells", async (request, reply) => proxy(request, reply, "/api/config/shell"))
  app.patch("/v1/config", async (request, reply) =>
    proxy(request, reply, "/api/experimental/config", { method: "PATCH" }),
  )
  app.post("/v1/config/reload", async (request, reply) =>
    proxy(request, reply, "/api/location/reload", { method: "POST" }),
  )
  app.get("/v1/location", async (request, reply) => proxy(request, reply, "/api/location"))
  app.get("/v1/locations", async (request, reply) => proxy(request, reply, "/api/debug/location"))

  /* ------------------------------------------------------------------ */
  /* Projects and worktrees                                             */
  /* ------------------------------------------------------------------ */

  app.get("/v1/projects", async (request, reply) => proxy(request, reply, "/api/project"))

  app.post("/v1/projects", async (request, reply) => {
    const input = parse(CreateProject, request.body)
    const absolute = path.resolve(input.directory)
    let stat
    try {
      stat = await fs.stat(absolute)
    } catch {
      throw new ApiError(400, "directory_not_found", `Directory does not exist: ${absolute}`)
    }
    if (!stat.isDirectory()) {
      throw new ApiError(400, "not_a_directory", `Not a directory: ${absolute}`)
    }

    const locationResponse = await ctx.upstream.request("/api/location", {
      query: { "location[directory]": absolute },
      headers: { accept: "application/json" },
    })
    const location = await ctx.upstream.parseJson<Record<string, unknown>>(locationResponse)

    if (input.name) {
      const project = location.project as Record<string, unknown> | undefined
      const projectID = project?.id
      if (typeof projectID === "string") {
        const update = await ctx.upstream.request(`/api/project/${encodeURIComponent(projectID)}`, {
          method: "PATCH",
          directory: absolute,
          headers: { "content-type": "application/json", accept: "application/json" },
          body: JSON.stringify({ name: input.name }),
        })
        await ctx.upstream.parseJson(update)
      }
    }

    reply.status(201).send({ directory: absolute, location })
  })

  app.get("/v1/projects/:projectID", async (request, reply) => {
    const { projectID } = request.params as { projectID: string }
    const projects = (await projectList(ctx, request)) as Array<Record<string, unknown>>
    const project = projects.find((item) => item.id === projectID)
    if (!project) throw new ApiError(404, "project_not_found", `Project ${projectID} not found`)
    reply.send(project)
  })

  app.patch("/v1/projects/:projectID", async (request, reply) => {
    const { projectID } = request.params as { projectID: string }
    await proxy(request, reply, `/api/project/${encodeURIComponent(projectID)}`, { method: "PATCH" })
  })

  app.delete("/v1/projects/:projectID", async (request, reply) => {
    const { projectID } = request.params as { projectID: string }
    const projects = (await projectList(ctx, request)) as Array<Record<string, unknown>>
    const project = projects.find((item) => item.id === projectID)
    if (!project) throw new ApiError(404, "project_not_found", `Project ${projectID} not found`)
    const canonical = project.canonical
    if (typeof canonical === "string") {
      const evict = await ctx.upstream.request("/api/debug/location", {
        method: "DELETE",
        query: { "location[directory]": canonical },
      })
      if (!evict.ok && evict.status !== 404) {
        const payload = await evict.text()
        throw new ApiError(evict.status, "upstream_error", payload || "Could not evict project location")
      }
    }
    reply.status(204).send()
  })

  app.get("/v1/worktrees", async (request, reply) => proxy(request, reply, "/api/worktree"))
  app.post("/v1/worktrees", async (request, reply) =>
    proxy(request, reply, "/api/worktree", { method: "POST" }),
  )
  app.delete("/v1/worktrees", async (request, reply) =>
    proxy(request, reply, "/api/worktree", { method: "DELETE" }),
  )
  app.post("/v1/worktrees/refresh", async (request, reply) =>
    proxy(request, reply, "/api/worktree/refresh", { method: "POST" }),
  )

  /* ------------------------------------------------------------------ */
  /* Filesystem                                                        */
  /* ------------------------------------------------------------------ */

  app.get("/v1/files", async (request, reply) => proxy(request, reply, "/api/fs/list"))
  app.get("/v1/files/find", async (request, reply) => proxy(request, reply, "/api/fs/find"))

  app.get("/v1/files/read", async (request, reply) => {
    const target = (request.query as Record<string, unknown>).path
    if (typeof target !== "string" || target.length === 0) {
      throw new ApiError(400, "invalid_request", "Query parameter 'path' is required")
    }
    const relative = target.replace(/^[/\\]+/, "")
    const encoded = relative.split(/[/\\]+/).map(encodeURIComponent).join("/")
    await proxy(request, reply, `/api/fs/read/${encoded}`)
  })

  app.get("/v1/files/content", async (request, reply) => {
    const target = (request.query as Record<string, unknown>).path
    if (typeof target !== "string" || target.length === 0) {
      throw new ApiError(400, "invalid_request", "Query parameter 'path' is required")
    }
    const relative = target.replace(/^[/\\]+/, "")
    const encoded = relative.split(/[/\\]+/).map(encodeURIComponent).join("/")
    const response = await ctx.upstream.request(`/api/fs/read/${encoded}`, {
      directory: directoryFrom(request),
      headers: { accept: "application/octet-stream" },
    })
    if (!response.ok) {
      const text = await response.text()
      throw new ApiError(response.status, "upstream_error", text || "Could not read file")
    }
    const buffer = Buffer.from(await response.arrayBuffer())
    if (buffer.length > 2_000_000) {
      throw new ApiError(413, "file_too_large", "File is larger than 2 MB; use /v1/files/read for the raw bytes")
    }
    let content: string
    try {
      content = buffer.toString("utf8")
    } catch {
      content = buffer.toString("base64")
    }
    reply.send({ path: target, content, encoding: "utf8", size: buffer.length })
  })

  app.put("/v1/files/write", async (request, reply) => {
    const target = (request.query as Record<string, unknown>).path
    if (typeof target !== "string" || target.length === 0) {
      throw new ApiError(400, "invalid_request", "Query parameter 'path' is required")
    }
    const body = Buffer.isBuffer(request.body) ? request.body : Buffer.from(String(request.body ?? ""))
    await proxy(request, reply, "/api/experimental/fs/write", {
      method: "POST",
      query: { path: target },
      body,
    })
  })

  app.post("/v1/files/watch", async (request, reply) =>
    proxy(request, reply, "/api/experimental/fs/watch", { method: "POST" }),
  )
  app.delete("/v1/files/watch", async (request, reply) =>
    proxy(request, reply, "/api/experimental/fs/watch", { method: "DELETE" }),
  )

  /* ------------------------------------------------------------------ */
  /* Sessions and messages                                              */
  /* ------------------------------------------------------------------ */

  app.get("/v1/sessions", async (request, reply) => proxy(request, reply, "/api/session"))

  app.post("/v1/sessions", async (request, reply) => {
    const parsed = CreateSession.safeParse(request.body ?? {})
    const body = parsed.success ? parsed.data : (request.body as Record<string, unknown>)
    const bodyDirectory = typeof body.directory === "string" ? body.directory : undefined
    const directory = bodyDirectory ?? directoryFrom(request) ?? ctx.config.defaultDirectory
    const payload: Record<string, unknown> = { ...body }
    delete payload.directory
    if (directory) payload.location = { directory }
    const response = await ctx.upstream.request("/api/session", {
      method: "POST",
      directory,
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify(payload),
    })
    const result = await ctx.upstream.parseJson(response)
    reply.status(response.status).send(result)
  })

  app.get("/v1/sessions/:sessionID", async (request, reply) => {
    const { sessionID } = request.params as { sessionID: string }
    await proxy(request, reply, `/api/session/${encodeURIComponent(sessionID)}`)
  })

  app.patch("/v1/sessions/:sessionID", async (request, reply) => {
    const { sessionID } = request.params as { sessionID: string }
    await proxy(request, reply, `/api/session/${encodeURIComponent(sessionID)}`, { method: "PATCH" })
  })

  app.delete("/v1/sessions/:sessionID", async (request, reply) => {
    const { sessionID } = request.params as { sessionID: string }
    await proxy(request, reply, `/api/session/${encodeURIComponent(sessionID)}`, { method: "DELETE" })
  })

  app.get("/v1/sessions/:sessionID/messages", async (request, reply) => {
    const { sessionID } = request.params as { sessionID: string }
    await proxy(request, reply, `/api/session/${encodeURIComponent(sessionID)}/message`)
  })

  app.get("/v1/sessions/:sessionID/messages/:messageID", async (request, reply) => {
    const { sessionID, messageID } = request.params as { sessionID: string; messageID: string }
    await proxy(
      request,
      reply,
      `/api/session/${encodeURIComponent(sessionID)}/message/${encodeURIComponent(messageID)}`,
    )
  })

  app.post("/v1/sessions/:sessionID/prompt", async (request, reply) => {
    const { sessionID } = request.params as { sessionID: string }
    await proxy(request, reply, `/api/session/${encodeURIComponent(sessionID)}/prompt`, {
      method: "POST",
    })
  })

  app.post("/v1/sessions/:sessionID/interrupt", async (request, reply) => {
    const { sessionID } = request.params as { sessionID: string }
    await proxy(request, reply, `/api/session/${encodeURIComponent(sessionID)}/interrupt`, {
      method: "POST",
    })
  })

  app.post("/v1/sessions/:sessionID/fork", async (request, reply) => {
    const { sessionID } = request.params as { sessionID: string }
    await proxy(request, reply, `/api/session/${encodeURIComponent(sessionID)}/fork`, {
      method: "POST",
    })
  })

  app.post("/v1/sessions/:sessionID/agent", async (request, reply) => {
    const { sessionID } = request.params as { sessionID: string }
    await proxy(request, reply, `/api/session/${encodeURIComponent(sessionID)}/agent`, {
      method: "POST",
    })
  })

  app.post("/v1/sessions/:sessionID/model", async (request, reply) => {
    const { sessionID } = request.params as { sessionID: string }
    await proxy(request, reply, `/api/session/${encodeURIComponent(sessionID)}/model`, {
      method: "POST",
    })
  })

  app.post("/v1/sessions/:sessionID/compact", async (request, reply) => {
    const { sessionID } = request.params as { sessionID: string }
    await proxy(request, reply, `/api/session/${encodeURIComponent(sessionID)}/compact`, {
      method: "POST",
    })
  })

  app.get("/v1/sessions/:sessionID/context", async (request, reply) => {
    const { sessionID } = request.params as { sessionID: string }
    await proxy(request, reply, `/api/session/${encodeURIComponent(sessionID)}/context`)
  })

  app.get("/v1/sessions/:sessionID/diff", async (request, reply) => {
    const { sessionID } = request.params as { sessionID: string }
    await proxy(request, reply, `/api/session/${encodeURIComponent(sessionID)}/diff`)
  })

  app.post("/v1/sessions/:sessionID/shell", async (request, reply) => {
    const { sessionID } = request.params as { sessionID: string }
    await proxy(request, reply, `/api/session/${encodeURIComponent(sessionID)}/shell`, {
      method: "POST",
    })
  })

  /* ------------------------------------------------------------------ */
  /* Models, agents, commands, skills, providers, MCP                  */
  /* ------------------------------------------------------------------ */

  app.get("/v1/models", async (request, reply) => proxy(request, reply, "/api/model"))
  app.get("/v1/models/default", async (request, reply) => proxy(request, reply, "/api/model/default"))
  app.get("/v1/providers", async (request, reply) => proxy(request, reply, "/api/provider"))
  app.get("/v1/providers/:providerID", async (request, reply) => {
    const { providerID } = request.params as { providerID: string }
    await proxy(request, reply, `/api/provider/${encodeURIComponent(providerID)}`)
  })
  app.get("/v1/agents", async (request, reply) => proxy(request, reply, "/api/agent"))
  app.get("/v1/agents/:agentID", async (request, reply) => {
    const { agentID } = request.params as { agentID: string }
    await proxy(request, reply, `/api/agent/${encodeURIComponent(agentID)}`)
  })
  app.get("/v1/commands", async (request, reply) => proxy(request, reply, "/api/command"))
  app.get("/v1/skills", async (request, reply) => proxy(request, reply, "/api/skill"))

  app.get("/v1/mcp", async (request, reply) => proxy(request, reply, "/api/mcp"))
  app.get("/v1/mcp/resources", async (request, reply) => proxy(request, reply, "/api/mcp/resource"))
  app.put("/v1/mcp/:server", async (request, reply) => {
    const { server } = request.params as { server: string }
    await proxy(request, reply, `/api/experimental/mcp/${encodeURIComponent(server)}`, { method: "PUT" })
  })
  app.delete("/v1/mcp/:server", async (request, reply) => {
    const { server } = request.params as { server: string }
    await proxy(request, reply, `/api/experimental/mcp/${encodeURIComponent(server)}`, { method: "DELETE" })
  })
  app.post("/v1/mcp/:server/connect", async (request, reply) => {
    const { server } = request.params as { server: string }
    await proxy(request, reply, `/api/experimental/mcp/${encodeURIComponent(server)}/connect`, {
      method: "POST",
    })
  })
  app.post("/v1/mcp/:server/disconnect", async (request, reply) => {
    const { server } = request.params as { server: string }
    await proxy(request, reply, `/api/experimental/mcp/${encodeURIComponent(server)}/disconnect`, {
      method: "POST",
    })
  })

  /* ------------------------------------------------------------------ */
  /* Terminals, shell commands, VCS                                    */
  /* ------------------------------------------------------------------ */

  app.get("/v1/terminals", async (request, reply) => proxy(request, reply, "/api/pty"))
  app.post("/v1/terminals", async (request, reply) => proxy(request, reply, "/api/pty", { method: "POST" }))
  app.get("/v1/terminals/:ptyID", async (request, reply) => {
    const { ptyID } = request.params as { ptyID: string }
    await proxy(request, reply, `/api/pty/${encodeURIComponent(ptyID)}`)
  })
  app.put("/v1/terminals/:ptyID", async (request, reply) => {
    const { ptyID } = request.params as { ptyID: string }
    await proxy(request, reply, `/api/pty/${encodeURIComponent(ptyID)}`, { method: "PUT" })
  })
  app.delete("/v1/terminals/:ptyID", async (request, reply) => {
    const { ptyID } = request.params as { ptyID: string }
    await proxy(request, reply, `/api/pty/${encodeURIComponent(ptyID)}`, { method: "DELETE" })
  })
  app.post("/v1/terminals/:ptyID/connect-token", async (request, reply) => {
    const { ptyID } = request.params as { ptyID: string }
    await proxy(request, reply, `/api/pty/${encodeURIComponent(ptyID)}/connect-token`, {
      method: "POST",
      headers: { "x-opencode-ticket": "1" },
    })
  })

  app.get("/v1/shell", async (request, reply) => proxy(request, reply, "/api/shell"))
  app.post("/v1/shell", async (request, reply) => proxy(request, reply, "/api/shell", { method: "POST" }))
  app.get("/v1/shell/:id", async (request, reply) => {
    const { id } = request.params as { id: string }
    await proxy(request, reply, `/api/shell/${encodeURIComponent(id)}`)
  })
  app.get("/v1/shell/:id/output", async (request, reply) => {
    const { id } = request.params as { id: string }
    await proxy(request, reply, `/api/shell/${encodeURIComponent(id)}/output`)
  })
  app.delete("/v1/shell/:id", async (request, reply) => {
    const { id } = request.params as { id: string }
    await proxy(request, reply, `/api/shell/${encodeURIComponent(id)}`, { method: "DELETE" })
  })

  app.get("/v1/vcs", async (request, reply) => proxy(request, reply, "/api/vcs"))
  app.get("/v1/vcs/status", async (request, reply) => proxy(request, reply, "/api/vcs/status"))
  app.get("/v1/vcs/diff", async (request, reply) => proxy(request, reply, "/api/vcs/diff"))
  app.get("/v1/vcs/branch", async (request, reply) => proxy(request, reply, "/api/vcs/branch"))
  app.get("/v1/vcs/base", async (request, reply) => proxy(request, reply, "/api/vcs/base"))
  app.post("/v1/vcs/init", async (request, reply) =>
    proxy(request, reply, "/api/vcs/init", { method: "POST" }),
  )

  /* ------------------------------------------------------------------ */
  /* Permissions and forms                                              */
  /* ------------------------------------------------------------------ */

  app.get("/v1/permissions/requests", async (request, reply) => proxy(request, reply, "/api/permission/request"))
  app.get("/v1/permissions/saved", async (request, reply) => proxy(request, reply, "/api/permission/saved"))
  app.get("/v1/sessions/:sessionID/permissions", async (request, reply) => {
    const { sessionID } = request.params as { sessionID: string }
    await proxy(request, reply, `/api/session/${encodeURIComponent(sessionID)}/permission`)
  })
  app.post("/v1/sessions/:sessionID/permissions/:requestID/reply", async (request, reply) => {
    const { sessionID, requestID } = request.params as { sessionID: string; requestID: string }
    await proxy(
      request,
      reply,
      `/api/session/${encodeURIComponent(sessionID)}/permission/${encodeURIComponent(requestID)}/reply`,
      { method: "POST" },
    )
  })
  app.get("/v1/forms", async (request, reply) => proxy(request, reply, "/api/form"))
  app.get("/v1/sessions/:sessionID/forms", async (request, reply) => {
    const { sessionID } = request.params as { sessionID: string }
    await proxy(request, reply, `/api/session/${encodeURIComponent(sessionID)}/form`)
  })
  app.post("/v1/sessions/:sessionID/forms/:formID/reply", async (request, reply) => {
    const { sessionID, formID } = request.params as { sessionID: string; formID: string }
    await proxy(
      request,
      reply,
      `/api/session/${encodeURIComponent(sessionID)}/form/${encodeURIComponent(formID)}/reply`,
      { method: "POST" },
    )
  })

  /* ------------------------------------------------------------------ */
  /* Event stream                                                       */
  /* ------------------------------------------------------------------ */

  app.get("/v1/events", async (request, reply) => {
    const response = await ctx.upstream.request("/api/event", {
      query: { ...queryWithoutDirectory(request) },
      headers: { accept: "text/event-stream" },
    })
    await forwardResponse(reply, response)
  })

  /* ------------------------------------------------------------------ */
  /* Browser automation                                                 */
  /* ------------------------------------------------------------------ */

  app.get("/v1/browser/sessions", async (_request, reply) => {
    reply.send({ data: await ctx.browser.list() })
  })

  app.post("/v1/browser/sessions", async (request, reply) => {
    const input = parse(CreateBrowser, request.body ?? {})
    const session = await ctx.browser.create(input)
    reply.status(201).send({ data: session })
  })

  app.get("/v1/browser/sessions/:id", async (request, reply) => {
    const { id } = request.params as { id: string }
    const session = ctx.browser.get(id)
    reply.send({ data: await ctx.browser.info(session) })
  })

  app.delete("/v1/browser/sessions/:id", async (request, reply) => {
    const { id } = request.params as { id: string }
    ctx.browser.get(id)
    await ctx.browser.close(id)
    reply.status(204).send()
  })

  app.post("/v1/browser/sessions/:id/navigate", async (request, reply) => {
    const { id } = request.params as { id: string }
    const input = parse(Navigate, request.body ?? {})
    reply.send({ data: await ctx.browser.navigate(id, input.url) })
  })

  app.get("/v1/browser/sessions/:id/snapshot", async (request, reply) => {
    const { id } = request.params as { id: string }
    reply.send({ data: await ctx.browser.snapshot(id) })
  })

  app.post("/v1/browser/sessions/:id/click", async (request, reply) => {
    const { id } = request.params as { id: string }
    const input = parse(Click, request.body ?? {})
    reply.send({ data: await ctx.browser.click(id, input.ref) })
  })

  app.post("/v1/browser/sessions/:id/type", async (request, reply) => {
    const { id } = request.params as { id: string }
    const input = parse(Type, request.body ?? {})
    reply.send({ data: await ctx.browser.type(id, input.ref, input.text, input.submit ?? false) })
  })

  app.post("/v1/browser/sessions/:id/evaluate", async (request, reply) => {
    const { id } = request.params as { id: string }
    const input = parse(Evaluate, request.body ?? {})
    reply.send({ data: await ctx.browser.evaluate(id, input.code) })
  })

  app.get("/v1/browser/sessions/:id/screenshot", async (request, reply) => {
    const { id } = request.params as { id: string }
    const fullPage = String((request.query as Record<string, unknown>).fullPage ?? "false") === "true"
    const buffer = await ctx.browser.screenshot(id, fullPage)
    reply.header("content-type", "image/png").send(buffer)
  })

  app.get("/v1/browser/sessions/:id/tabs", async (request, reply) => {
    const { id } = request.params as { id: string }
    const session = ctx.browser.get(id)
    reply.send({ data: await ctx.browser.tabs(session) })
  })

  app.post("/v1/browser/sessions/:id/tabs", async (request, reply) => {
    const { id } = request.params as { id: string }
    const input = parse(OpenTab, request.body ?? {})
    reply.send({ data: await ctx.browser.openTab(id, input.url) })
  })

  app.post("/v1/browser/sessions/:id/tabs/select", async (request, reply) => {
    const { id } = request.params as { id: string }
    const input = parse(SelectTab, request.body ?? {})
    reply.send({ data: await ctx.browser.selectTab(id, input.index) })
  })

  app.delete("/v1/browser/sessions/:id/tabs/:index", async (request, reply) => {
    const { id, index } = request.params as { id: string; index: string }
    const parsed = Number.parseInt(index, 10)
    if (!Number.isInteger(parsed) || parsed < 0) {
      throw new ApiError(400, "invalid_request", "Tab index must be a non-negative integer")
    }
    reply.send({ data: await ctx.browser.closeTab(id, parsed) })
  })

  app.post("/v1/browser/sessions/:id/back", async (request, reply) => {
    const { id } = request.params as { id: string }
    reply.send({ data: await ctx.browser.back(id) })
  })

  app.post("/v1/browser/sessions/:id/forward", async (request, reply) => {
    const { id } = request.params as { id: string }
    reply.send({ data: await ctx.browser.forward(id) })
  })

  /* ------------------------------------------------------------------ */
  /* Raw passthrough: every OpenCode v2 endpoint                         */
  /* ------------------------------------------------------------------ */

  app.all("/v1/raw/*", async (request, reply) => {
    const wildcard = (request.params as Record<string, string>)["*"] ?? ""
    if (!wildcard.startsWith("api/") && !wildcard.startsWith("auth/")) {
      throw new ApiError(400, "invalid_path", "Raw path must start with 'api/' or 'auth/'")
    }
    const upstreamPath = `/${wildcard}`
    const body = bodyForUpstream(request)
    const contentType = request.headers["content-type"] ?? (body === undefined ? undefined : "application/json")
    const response = await ctx.upstream.request(upstreamPath, {
      method: request.method,
      query: queryWithoutDirectory(request),
      directory: directoryFrom(request),
      headers: {
        accept: request.headers.accept ?? "application/json",
        ...(contentType ? { "content-type": contentType } : {}),
      },
      body,
    })
    await forwardResponse(reply, response)
  })
}
