export interface ClientOptions {
  baseUrl?: string
  token?: string
  directory?: string
  fetch?: typeof fetch
}

export interface RequestOptions {
  method?: string
  query?: Record<string, string | number | boolean | undefined>
  body?: unknown
  directory?: string
  headers?: Record<string, string>
}

export interface Event {
  id?: string
  type: string
  data?: unknown
  metadata?: unknown
}

export interface PromptInput {
  text: string
  files?: Array<{
    uri: string
    source?: unknown
    name?: string
    description?: string
    mention?: unknown
  }>
  agents?: unknown[]
  skills?: Array<{ id: string; mention?: unknown }>
  id?: string
  metadata?: Record<string, unknown>
  delivery?: unknown
  resume?: boolean
}

export class OpenCodeApiError extends Error {
  readonly status: number
  readonly code?: string
  readonly body?: unknown

  constructor(status: number, message: string, code?: string, body?: unknown) {
    super(message)
    this.name = "OpenCodeApiError"
    this.status = status
    this.code = code
    this.body = body
  }
}

export class OpenCodeApiClient {
  readonly baseUrl: string
  readonly token?: string
  readonly directory?: string
  private readonly fetchImpl: typeof fetch

  constructor(options: ClientOptions = {}) {
    this.baseUrl = (options.baseUrl ?? "http://127.0.0.1:8787").replace(/\/+$/, "")
    this.token = options.token
    this.directory = options.directory
    this.fetchImpl = options.fetch ?? fetch
  }

  /* ------------------------------ generic ------------------------------ */

  async request<T = unknown>(path: string, options: RequestOptions = {}): Promise<T> {
    const response = await this.fetchResponse(path, options)
    const contentType = response.headers.get("content-type") ?? ""
    const text = await response.text()
    let payload: unknown
    try {
      payload = text ? JSON.parse(text) : undefined
    } catch {
      payload = text
    }
    if (!response.ok) {
      const record = payload && typeof payload === "object" ? (payload as Record<string, unknown>) : undefined
      const error = record?.error as Record<string, unknown> | undefined
      throw new OpenCodeApiError(
        response.status,
        typeof error?.message === "string"
          ? error.message
          : typeof payload === "string"
            ? payload
            : `HTTP ${response.status}`,
        typeof error?.code === "string" ? error.code : undefined,
        payload,
      )
    }
    return payload as T
  }

  async fetchResponse(path: string, options: RequestOptions = {}): Promise<Response> {
    const url = new URL(path, this.baseUrl)
    const directory = options.directory ?? this.directory
    if (directory) url.searchParams.set("directory", directory)
    for (const [key, value] of Object.entries(options.query ?? {})) {
      if (value !== undefined) url.searchParams.set(key, String(value))
    }
    const headers = new Headers(options.headers)
    if (this.token) headers.set("authorization", `Bearer ${this.token}`)
    if (options.body !== undefined && !headers.has("content-type")) {
      headers.set("content-type", "application/json")
    }
    const body =
      options.body === undefined
        ? undefined
        : typeof options.body === "string" || options.body instanceof Uint8Array
          ? (options.body as BodyInit)
          : JSON.stringify(options.body)
    return this.fetchImpl(url, {
      method: options.method ?? "GET",
      headers,
      body,
    })
  }

  async raw<T = unknown>(upstreamPath: string, options: RequestOptions = {}): Promise<T> {
    const path = upstreamPath.startsWith("/api/") ? upstreamPath : `/api/${upstreamPath.replace(/^\/+/, "")}`
    return this.request<T>(`/v1/raw${path}`, options)
  }

  /* ------------------------------ health ------------------------------ */

  health(): Promise<{ ok: boolean; gateway: unknown; upstream: unknown }> {
    return this.request("/v1/health")
  }

  info<T = unknown>(): Promise<T> {
    return this.request("/v1/info")
  }

  /* ----------------------------- config ------------------------------- */

  getConfig<T = unknown>(options: { directory?: string } = {}): Promise<T> {
    return this.request("/v1/config", { directory: options.directory })
  }

  getShells<T = unknown>(): Promise<T> {
    return this.request("/v1/config/shells")
  }

  updateConfig(patch: unknown, options: { directory?: string } = {}): Promise<void> {
    return this.request("/v1/config", { method: "PATCH", body: patch, directory: options.directory })
  }

  reloadConfig(): Promise<void> {
    return this.request("/v1/config/reload", { method: "POST" })
  }

  getLocation<T = unknown>(options: { directory?: string } = {}): Promise<T> {
    return this.request("/v1/location", { directory: options.directory })
  }

  listLocations<T = unknown>(): Promise<T> {
    return this.request("/v1/locations")
  }

  /* ----------------------------- projects ----------------------------- */

  listProjects<T = unknown>(options: { archived?: boolean } = {}): Promise<T> {
    return this.request("/v1/projects", {
      query: { archived: options.archived === undefined ? undefined : String(options.archived) },
    })
  }

  openProject(input: { directory: string; name?: string }): Promise<{ directory: string; location: unknown }> {
    return this.request("/v1/projects", { method: "POST", body: input })
  }

  getProject<T = unknown>(projectID: string): Promise<T> {
    return this.request(`/v1/projects/${encodeURIComponent(projectID)}`)
  }

  updateProject(projectID: string, patch: unknown): Promise<unknown> {
    return this.request(`/v1/projects/${encodeURIComponent(projectID)}`, { method: "PATCH", body: patch })
  }

  deleteProject(projectID: string): Promise<void> {
    return this.request(`/v1/projects/${encodeURIComponent(projectID)}`, { method: "DELETE" })
  }

  listWorktrees<T = unknown>(projectID: string): Promise<T> {
    return this.request("/v1/worktrees", { query: { projectID } })
  }

  createWorktree<T = unknown>(input: unknown): Promise<T> {
    return this.request("/v1/worktrees", { method: "POST", body: input })
  }

  removeWorktree(input: unknown): Promise<void> {
    return this.request("/v1/worktrees", { method: "DELETE", body: input })
  }

  refreshWorktrees(projectID: string): Promise<void> {
    return this.request("/v1/worktrees/refresh", { method: "POST", body: { projectID } })
  }

  /* ------------------------------ files ------------------------------- */

  listFiles<T = unknown>(options: { directory?: string; path?: string } = {}): Promise<T> {
    return this.request("/v1/files", {
      directory: options.directory,
      query: { path: options.path },
    })
  }

  findFiles<T = unknown>(options: { directory?: string; query: string; type?: string; limit?: number }): Promise<T> {
    return this.request("/v1/files/find", {
      directory: options.directory,
      query: { query: options.query, type: options.type, limit: options.limit },
    })
  }

  readFileRaw(options: { directory?: string; path: string }): Promise<Response> {
    return this.fetchResponse("/v1/files/read", {
      directory: options.directory,
      query: { path: options.path },
    })
  }

  readFileText(options: { directory?: string; path: string }): Promise<{ path: string; content: string; encoding: string; size: number }> {
    return this.request("/v1/files/content", {
      directory: options.directory,
      query: { path: options.path },
    })
  }

  writeFile(options: { directory?: string; path: string; content: string | Buffer }): Promise<unknown> {
    return this.request("/v1/files/write", {
      method: "PUT",
      directory: options.directory,
      query: { path: options.path },
      body: options.content,
      headers: { "content-type": "application/octet-stream" },
    })
  }

  watchFile(options: { directory?: string; path: string }): Promise<void> {
    return this.request("/v1/files/watch", {
      method: "POST",
      directory: options.directory,
      body: { path: options.path },
    })
  }

  unwatchFile(options: { directory?: string; path: string }): Promise<void> {
    return this.request("/v1/files/watch", {
      method: "DELETE",
      directory: options.directory,
      body: { path: options.path },
    })
  }

  /* ----------------------------- sessions ----------------------------- */

  listSessions<T = unknown>(options: { directory?: string; limit?: number; search?: string; archived?: boolean } = {}): Promise<T> {
    return this.request("/v1/sessions", {
      directory: options.directory,
      query: {
        limit: options.limit,
        search: options.search,
        archived: options.archived === undefined ? undefined : String(options.archived),
      },
    })
  }

  createSession<T = unknown>(input: { directory?: string; title?: string; agent?: string; model?: unknown; parentID?: string; metadata?: unknown; permissions?: unknown }): Promise<T> {
    return this.request("/v1/sessions", {
      method: "POST",
      directory: input.directory,
      body: input,
    })
  }

  getSession<T = unknown>(sessionID: string): Promise<T> {
    return this.request(`/v1/sessions/${encodeURIComponent(sessionID)}`)
  }

  updateSession<T = unknown>(sessionID: string, patch: unknown): Promise<T> {
    return this.request(`/v1/sessions/${encodeURIComponent(sessionID)}`, { method: "PATCH", body: patch })
  }

  deleteSession(sessionID: string): Promise<void> {
    return this.request(`/v1/sessions/${encodeURIComponent(sessionID)}`, { method: "DELETE" })
  }

  listMessages<T = unknown>(sessionID: string): Promise<T> {
    return this.request(`/v1/sessions/${encodeURIComponent(sessionID)}/messages`)
  }

  getMessage<T = unknown>(sessionID: string, messageID: string): Promise<T> {
    return this.request(`/v1/sessions/${encodeURIComponent(sessionID)}/messages/${encodeURIComponent(messageID)}`)
  }

  prompt<T = unknown>(sessionID: string, input: PromptInput): Promise<T> {
    return this.request(`/v1/sessions/${encodeURIComponent(sessionID)}/prompt`, { method: "POST", body: input })
  }

  interrupt(sessionID: string): Promise<void> {
    return this.request(`/v1/sessions/${encodeURIComponent(sessionID)}/interrupt`, { method: "POST" })
  }

  fork<T = unknown>(sessionID: string, input: unknown = {}): Promise<T> {
    return this.request(`/v1/sessions/${encodeURIComponent(sessionID)}/fork`, { method: "POST", body: input })
  }

  switchAgent(sessionID: string, agent: string): Promise<unknown> {
    return this.request(`/v1/sessions/${encodeURIComponent(sessionID)}/agent`, { method: "POST", body: { agent } })
  }

  switchModel(sessionID: string, model: unknown): Promise<unknown> {
    return this.request(`/v1/sessions/${encodeURIComponent(sessionID)}/model`, { method: "POST", body: { model } })
  }

  compact(sessionID: string, input: unknown = {}): Promise<unknown> {
    return this.request(`/v1/sessions/${encodeURIComponent(sessionID)}/compact`, { method: "POST", body: input })
  }

  getContext<T = unknown>(sessionID: string): Promise<T> {
    return this.request(`/v1/sessions/${encodeURIComponent(sessionID)}/context`)
  }

  getDiff<T = unknown>(sessionID: string): Promise<T> {
    return this.request(`/v1/sessions/${encodeURIComponent(sessionID)}/diff`)
  }

  runSessionShell<T = unknown>(sessionID: string, input: unknown): Promise<T> {
    return this.request(`/v1/sessions/${encodeURIComponent(sessionID)}/shell`, { method: "POST", body: input })
  }

  /* ----------------------------- catalog ------------------------------ */

  listModels<T = unknown>(): Promise<T> {
    return this.request("/v1/models")
  }

  defaultModel<T = unknown>(): Promise<T> {
    return this.request("/v1/models/default")
  }

  listProviders<T = unknown>(): Promise<T> {
    return this.request("/v1/providers")
  }

  getProvider<T = unknown>(providerID: string): Promise<T> {
    return this.request(`/v1/providers/${encodeURIComponent(providerID)}`)
  }

  listAgents<T = unknown>(): Promise<T> {
    return this.request("/v1/agents")
  }

  getAgent<T = unknown>(agentID: string): Promise<T> {
    return this.request(`/v1/agents/${encodeURIComponent(agentID)}`)
  }

  listCommands<T = unknown>(): Promise<T> {
    return this.request("/v1/commands")
  }

  listSkills<T = unknown>(): Promise<T> {
    return this.request("/v1/skills")
  }

  /* -------------------------------- MCP ------------------------------- */

  listMcp<T = unknown>(): Promise<T> {
    return this.request("/v1/mcp")
  }

  listMcpResources<T = unknown>(): Promise<T> {
    return this.request("/v1/mcp/resources")
  }

  addMcp(server: string, config: unknown): Promise<unknown> {
    return this.request(`/v1/mcp/${encodeURIComponent(server)}`, { method: "PUT", body: config })
  }

  removeMcp(server: string): Promise<void> {
    return this.request(`/v1/mcp/${encodeURIComponent(server)}`, { method: "DELETE" })
  }

  connectMcp(server: string): Promise<unknown> {
    return this.request(`/v1/mcp/${encodeURIComponent(server)}/connect`, { method: "POST" })
  }

  disconnectMcp(server: string): Promise<void> {
    return this.request(`/v1/mcp/${encodeURIComponent(server)}/disconnect`, { method: "POST" })
  }

  /* ----------------------------- terminal ----------------------------- */

  listTerminals<T = unknown>(): Promise<T> {
    return this.request("/v1/terminals")
  }

  createTerminal<T = unknown>(input: unknown = {}): Promise<T> {
    return this.request("/v1/terminals", { method: "POST", body: input })
  }

  getTerminal<T = unknown>(ptyID: string): Promise<T> {
    return this.request(`/v1/terminals/${encodeURIComponent(ptyID)}`)
  }

  updateTerminal<T = unknown>(ptyID: string, input: unknown): Promise<T> {
    return this.request(`/v1/terminals/${encodeURIComponent(ptyID)}`, { method: "PUT", body: input })
  }

  deleteTerminal(ptyID: string): Promise<void> {
    return this.request(`/v1/terminals/${encodeURIComponent(ptyID)}`, { method: "DELETE" })
  }

  terminalToken<T = unknown>(ptyID: string): Promise<T> {
    return this.request(`/v1/terminals/${encodeURIComponent(ptyID)}/connect-token`, { method: "POST" })
  }

  runShell<T = unknown>(input: unknown): Promise<T> {
    return this.request("/v1/shell", { method: "POST", body: input })
  }

  getShell<T = unknown>(id: string): Promise<T> {
    return this.request(`/v1/shell/${encodeURIComponent(id)}`)
  }

  shellOutput<T = unknown>(id: string): Promise<T> {
    return this.request(`/v1/shell/${encodeURIComponent(id)}/output`)
  }

  /* ------------------------------- VCS -------------------------------- */

  vcs<T = unknown>(): Promise<T> {
    return this.request("/v1/vcs")
  }

  vcsStatus<T = unknown>(): Promise<T> {
    return this.request("/v1/vcs/status")
  }

  vcsDiff<T = unknown>(): Promise<T> {
    return this.request("/v1/vcs/diff")
  }

  vcsBranch<T = unknown>(): Promise<T> {
    return this.request("/v1/vcs/branch")
  }

  vcsBase<T = unknown>(): Promise<T> {
    return this.request("/v1/vcs/base")
  }

  vcsInit(): Promise<void> {
    return this.request("/v1/vcs/init", { method: "POST" })
  }

  /* --------------------------- permissions ---------------------------- */

  listPermissionRequests<T = unknown>(): Promise<T> {
    return this.request("/v1/permissions/requests")
  }

  listSavedPermissions<T = unknown>(): Promise<T> {
    return this.request("/v1/permissions/saved")
  }

  replyPermission(sessionID: string, requestID: string, input: unknown): Promise<unknown> {
    return this.request(
      `/v1/sessions/${encodeURIComponent(sessionID)}/permissions/${encodeURIComponent(requestID)}/reply`,
      { method: "POST", body: input },
    )
  }

  listForms<T = unknown>(): Promise<T> {
    return this.request("/v1/forms")
  }

  replyForm(sessionID: string, formID: string, input: unknown): Promise<unknown> {
    return this.request(
      `/v1/sessions/${encodeURIComponent(sessionID)}/forms/${encodeURIComponent(formID)}/reply`,
      { method: "POST", body: input },
    )
  }

  /* ----------------------------- browser ------------------------------ */

  listBrowsers<T = unknown>(): Promise<T> {
    return this.request("/v1/browser/sessions")
  }

  createBrowser(input: { url?: string; headless?: boolean; viewport?: { width: number; height: number } } = {}): Promise<unknown> {
    return this.request("/v1/browser/sessions", { method: "POST", body: input })
  }

  browserInfo<T = unknown>(id: string): Promise<T> {
    return this.request(`/v1/browser/sessions/${encodeURIComponent(id)}`)
  }

  closeBrowser(id: string): Promise<void> {
    return this.request(`/v1/browser/sessions/${encodeURIComponent(id)}`, { method: "DELETE" })
  }

  browserNavigate(id: string, url: string): Promise<unknown> {
    return this.request(`/v1/browser/sessions/${encodeURIComponent(id)}/navigate`, { method: "POST", body: { url } })
  }

  browserSnapshot<T = unknown>(id: string): Promise<T> {
    return this.request(`/v1/browser/sessions/${encodeURIComponent(id)}/snapshot`)
  }

  browserClick(id: string, ref: string): Promise<unknown> {
    return this.request(`/v1/browser/sessions/${encodeURIComponent(id)}/click`, { method: "POST", body: { ref } })
  }

  browserType(id: string, ref: string, text: string, submit = false): Promise<unknown> {
    return this.request(`/v1/browser/sessions/${encodeURIComponent(id)}/type`, {
      method: "POST",
      body: { ref, text, submit },
    })
  }

  browserEvaluate<T = unknown>(id: string, code: string): Promise<T> {
    return this.request(`/v1/browser/sessions/${encodeURIComponent(id)}/evaluate`, { method: "POST", body: { code } })
  }

  browserScreenshot(id: string, fullPage = false): Promise<Response> {
    return this.fetchResponse(`/v1/browser/sessions/${encodeURIComponent(id)}/screenshot`, {
      query: { fullPage: String(fullPage) },
    })
  }

  browserTabs<T = unknown>(id: string): Promise<T> {
    return this.request(`/v1/browser/sessions/${encodeURIComponent(id)}/tabs`)
  }

  browserOpenTab(id: string, url?: string): Promise<unknown> {
    return this.request(`/v1/browser/sessions/${encodeURIComponent(id)}/tabs`, { method: "POST", body: { url } })
  }

  browserSelectTab(id: string, index: number): Promise<unknown> {
    return this.request(`/v1/browser/sessions/${encodeURIComponent(id)}/tabs/select`, { method: "POST", body: { index } })
  }

  browserCloseTab(id: string, index: number): Promise<unknown> {
    return this.request(`/v1/browser/sessions/${encodeURIComponent(id)}/tabs/${index}`, { method: "DELETE" })
  }

  /* ----------------------------- events ------------------------------- */

  async *streamEvents(options: { directory?: string; types?: string[] } = {}): AsyncGenerator<Event> {
    const response = await this.fetchResponse("/v1/events", {
      directory: options.directory,
      query: { types: options.types?.join(",") },
    })
    if (!response.ok) {
      const text = await response.text()
      throw new OpenCodeApiError(response.status, text || `HTTP ${response.status}`)
    }
    if (!response.body) return

    const reader = response.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ""

    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })

      let separator = buffer.indexOf("\n\n")
      while (separator !== -1) {
        const chunk = buffer.slice(0, separator)
        buffer = buffer.slice(separator + 2)
        const event = parseSseChunk(chunk)
        if (event) yield event
        separator = buffer.indexOf("\n\n")
      }
    }
  }
}

function parseSseChunk(chunk: string): Event | undefined {
  let type = "message"
  let id: string | undefined
  const dataLines: string[] = []

  for (const line of chunk.split(/\r?\n/)) {
    if (line.startsWith("event:")) type = line.slice("event:".length).trim()
    else if (line.startsWith("id:")) id = line.slice("id:".length).trim()
    else if (line.startsWith("data:")) dataLines.push(line.slice("data:".length).trim())
  }

  if (dataLines.length === 0) return undefined
  let data: unknown = dataLines.join("\n")
  try {
    data = JSON.parse(dataLines.join("\n"))
  } catch {
    // Keep as text.
  }
  return { id, type, data }
}
