import { UpstreamError } from "./errors.js"

export type Query = Record<string, string | number | boolean | undefined>

export interface RequestOptions {
  method?: string
  query?: Query
  directory?: string
  headers?: Record<string, string>
  body?: string | Buffer | Uint8Array
  signal?: AbortSignal
}

export class UpstreamClient {
  readonly baseUrl: string
  readonly password?: string
  readonly defaultDirectory?: string
  private readonly authHeader?: string

  constructor(baseUrl: string, password?: string, defaultDirectory?: string) {
    this.baseUrl = baseUrl.replace(/\/+$/, "")
    this.password = password
    this.defaultDirectory = defaultDirectory
    if (password) {
      this.authHeader = `Basic ${Buffer.from(`opencode:${password}`).toString("base64")}`
    }
  }

  url(path: string, query?: Query, directory?: string): URL {
    if (!path.startsWith("/")) path = `/${path}`
    const url = new URL(path, this.baseUrl)
    for (const [key, value] of Object.entries(query ?? {})) {
      if (value === undefined) continue
      url.searchParams.set(key, String(value))
    }
    const dir = directory ?? this.defaultDirectory
    if (dir) url.searchParams.set("location[directory]", dir)
    return url
  }

  async request(path: string, options: RequestOptions = {}): Promise<Response> {
    const url = this.url(path, options.query, options.directory)
    const headers = new Headers(options.headers)
    if (this.authHeader) headers.set("authorization", this.authHeader)
    if (options.body !== undefined && !headers.has("content-type")) {
      headers.set("content-type", "application/octet-stream")
    }
    const response = await fetch(url, {
      method: options.method ?? "GET",
      headers,
      body: options.body as BodyInit | undefined,
      signal: options.signal,
    })
    return response
  }

  async json<T = unknown>(path: string, options: RequestOptions = {}): Promise<T> {
    const response = await this.request(path, options)
    return this.parseJson<T>(response)
  }

  async parseJson<T = unknown>(response: Response): Promise<T> {
    const text = await response.text()
    let payload: unknown
    try {
      payload = text ? JSON.parse(text) : undefined
    } catch {
      payload = text
    }
    if (!response.ok) {
      throw new UpstreamError(response.status, messageFromPayload(payload, response.status), payload)
    }
    return payload as T
  }
}

function messageFromPayload(payload: unknown, status: number): string {
  if (payload && typeof payload === "object") {
    const record = payload as Record<string, unknown>
    const message = record.message ?? record.error ?? record.detail
    if (typeof message === "string" && message.length > 0) return message
  }
  if (typeof payload === "string" && payload.length > 0) return payload
  return `OpenCode upstream returned HTTP ${status}`
}
