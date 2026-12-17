import { loadConfig } from "./config.js"
import { ensureUpstream } from "./autostart.js"
import { BrowserManager } from "./browser.js"
import { buildApp } from "./app.js"

async function main(): Promise<void> {
  const config = loadConfig()
  const upstream = await ensureUpstream(config)
  const browser = new BrowserManager({
    headless: config.browserHeadless,
    executablePath: config.browserExecutable,
  })

  const app = await buildApp(config, upstream.client, browser)
  await app.listen({ port: config.port, host: config.host })

  app.log.info(
    { port: config.port, host: config.host, upstream: upstream.client.baseUrl },
    "opencode-api is ready",
  )

  let shuttingDown = false
  const shutdown = async (signal: string) => {
    if (shuttingDown) return
    shuttingDown = true
    app.log.info({ signal }, "shutting down")
    try {
      await app.close()
    } catch (error) {
      app.log.error(error, "failed to close gateway")
    }
    await browser.closeAll().catch(() => undefined)
    if (upstream.startedHere && upstream.child) {
      upstream.child.kill()
    }
    process.exit(0)
  }

  process.on("SIGINT", () => void shutdown("SIGINT"))
  process.on("SIGTERM", () => void shutdown("SIGTERM"))
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error)
  process.exit(1)
})
