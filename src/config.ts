import { z } from "zod"

const bool = (value: string | undefined, fallback: boolean) => {
  if (value === undefined || value === "") return fallback
  return ["1", "true", "yes", "on"].includes(value.toLowerCase())
}

export const AppConfigSchema = z.object({
  port: z.coerce.number().int().min(1).max(65535).default(8787),
  host: z.string().default("127.0.0.1"),
  upstreamUrl: z.string().url().default("http://127.0.0.1:4096"),
  upstreamPassword: z.string().optional(),
  autostart: z.boolean().default(false),
  opencodeCli: z.string().default("opencode"),
  defaultDirectory: z.string().optional(),
  apiToken: z.string().optional(),
  corsOrigin: z.string().default("*"),
  browserHeadless: z.boolean().default(true),
  browserExecutable: z.string().optional(),
  requestTimeoutMs: z.coerce.number().int().positive().default(60_000),
})

export type AppConfig = z.infer<typeof AppConfigSchema>

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = AppConfigSchema.parse({
    port: env.PORT ?? "8787",
    host: env.HOST ?? "127.0.0.1",
    upstreamUrl: env.OPENCODE_URL ?? "http://127.0.0.1:4096",
    upstreamPassword: env.OPENCODE_SERVER_PASSWORD ?? env.OPENCODE_PASSWORD ?? undefined,
    autostart: bool(env.OPENCODE_AUTOSTART, false),
    opencodeCli: env.OPENCODE_CLI ?? "opencode",
    defaultDirectory: env.OPENCODE_DEFAULT_DIRECTORY || undefined,
    apiToken: env.API_TOKEN || undefined,
    corsOrigin: env.CORS_ORIGIN ?? "*",
    browserHeadless: bool(env.BROWSER_HEADLESS, true),
    browserExecutable: env.BROWSER_EXECUTABLE || undefined,
    requestTimeoutMs: env.REQUEST_TIMEOUT_MS ?? "60000",
  })

  return parsed
}
