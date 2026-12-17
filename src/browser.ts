import { chromium, type Browser, type BrowserContext, type Page } from "playwright-core"
import { ApiError } from "./errors.js"

export interface BrowserSessionInfo {
  id: string
  url: string
  title: string
  tabs: BrowserTabInfo[]
  createdAt: string
}

export interface BrowserTabInfo {
  index: number
  url: string
  title: string
  active: boolean
}

export interface SnapshotElement {
  ref: string
  tag: string
  role?: string
  text?: string
  type?: string
  name?: string
  placeholder?: string
  href?: string
  value?: string
  disabled?: boolean
}

export interface Snapshot {
  url: string
  title: string
  text: string
  elements: SnapshotElement[]
}

interface ManagedBrowser {
  id: string
  browser: Browser
  context: BrowserContext
  page: Page
  createdAt: Date
}

export interface CreateBrowserOptions {
  url?: string
  headless?: boolean
  viewport?: { width: number; height: number }
}

export class BrowserManager {
  private sessions = new Map<string, ManagedBrowser>()
  private readonly headless: boolean
  private readonly executablePath?: string

  constructor(options: { headless: boolean; executablePath?: string }) {
    this.headless = options.headless
    this.executablePath = options.executablePath
  }

  async list(): Promise<BrowserSessionInfo[]> {
    return Promise.all([...this.sessions.values()].map((session) => this.info(session)))
  }

  get(id: string): ManagedBrowser {
    const session = this.sessions.get(id)
    if (!session) throw new ApiError(404, "browser_session_not_found", `Browser session ${id} not found`)
    return session
  }

  async create(options: CreateBrowserOptions = {}): Promise<BrowserSessionInfo> {
    const browser = await chromium.launch({
      headless: options.headless ?? this.headless,
      executablePath: this.executablePath || undefined,
      channel: this.executablePath ? undefined : "chrome",
    })
    const context = await browser.newContext({
      viewport: options.viewport ?? { width: 1280, height: 800 },
    })
    const page = await context.newPage()
    if (options.url) await page.goto(options.url, { waitUntil: "domcontentloaded" })

    const id = `browser_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`
    const session: ManagedBrowser = { id, browser, context, page, createdAt: new Date() }
    this.sessions.set(id, session)
    return this.info(session)
  }

  async info(session: ManagedBrowser): Promise<BrowserSessionInfo> {
    return {
      id: session.id,
      url: session.page.url(),
      title: await safeTitle(session.page),
      tabs: await this.tabs(session),
      createdAt: session.createdAt.toISOString(),
    }
  }

  async tabs(session: ManagedBrowser): Promise<BrowserTabInfo[]> {
    const pages = session.context.pages()
    return Promise.all(
      pages.map(async (page, index) => ({
        index,
        url: page.url(),
        title: await safeTitle(page),
        active: page === session.page,
      })),
    )
  }

  async navigate(id: string, url: string): Promise<BrowserSessionInfo> {
    const session = this.get(id)
    await session.page.goto(url, { waitUntil: "domcontentloaded" })
    return this.info(session)
  }

  async snapshot(id: string): Promise<Snapshot> {
    const session = this.get(id)
    return session.page.evaluate(() => {
      const selector =
        'a, button, input, textarea, select, [role="button"], [role="link"], [role="textbox"], [contenteditable="true"], [tabindex]'
      const nodes = Array.from(document.querySelectorAll(selector))
      const elements = nodes.map((node, index) => {
        const element = node as HTMLElement
        const ref = `e${index + 1}`
        element.setAttribute("data-opencode-ref", ref)
        const input = element as HTMLInputElement
        return {
          ref,
          tag: element.tagName.toLowerCase(),
          role: element.getAttribute("role") ?? undefined,
          text: (element.innerText || input.value || "").trim().slice(0, 300) || undefined,
          type: element.getAttribute("type") ?? undefined,
          name: element.getAttribute("aria-label") ?? element.getAttribute("name") ?? undefined,
          placeholder: element.getAttribute("placeholder") ?? undefined,
          href: element.getAttribute("href") ?? undefined,
          value: input.value || undefined,
          disabled: element.hasAttribute("disabled") ? true : undefined,
        }
      })
      return {
        url: location.href,
        title: document.title,
        text: (document.body?.innerText ?? "").slice(0, 5000),
        elements,
      }
    })
  }

  async click(id: string, ref: string): Promise<BrowserSessionInfo> {
    const session = this.get(id)
    const locator = session.page.locator(`[data-opencode-ref="${cssEscape(ref)}"]`)
    if ((await locator.count()) === 0) {
      throw new ApiError(400, "element_not_found", `No element with ref ${ref}; call snapshot again`)
    }
    await locator.first().click({ timeout: 15_000 })
    return this.info(session)
  }

  async type(id: string, ref: string, text: string, submit = false): Promise<BrowserSessionInfo> {
    const session = this.get(id)
    const locator = session.page.locator(`[data-opencode-ref="${cssEscape(ref)}"]`)
    if ((await locator.count()) === 0) {
      throw new ApiError(400, "element_not_found", `No element with ref ${ref}; call snapshot again`)
    }
    const target = locator.first()
    try {
      await target.fill(text, { timeout: 15_000 })
    } catch {
      await target.click({ timeout: 15_000 })
      await session.page.keyboard.type(text)
    }
    if (submit) await target.press("Enter", { timeout: 15_000 })
    return this.info(session)
  }

  async evaluate(id: string, code: string): Promise<unknown> {
    const session = this.get(id)
    try {
      return await session.page.evaluate(code)
    } catch (error) {
      throw new ApiError(400, "evaluate_failed", error instanceof Error ? error.message : String(error))
    }
  }

  async screenshot(id: string, fullPage = false): Promise<Buffer> {
    const session = this.get(id)
    return session.page.screenshot({ fullPage, type: "png" })
  }

  async openTab(id: string, url?: string): Promise<BrowserSessionInfo> {
    const session = this.get(id)
    const page = await session.context.newPage()
    session.page = page
    if (url) await page.goto(url, { waitUntil: "domcontentloaded" })
    return this.info(session)
  }

  async selectTab(id: string, index: number): Promise<BrowserSessionInfo> {
    const session = this.get(id)
    const pages = session.context.pages()
    const page = pages[index]
    if (!page) throw new ApiError(400, "tab_not_found", `Tab index ${index} does not exist`)
    session.page = page
    return this.info(session)
  }

  async closeTab(id: string, index: number): Promise<BrowserSessionInfo> {
    const session = this.get(id)
    const pages = session.context.pages()
    const page = pages[index]
    if (!page) throw new ApiError(400, "tab_not_found", `Tab index ${index} does not exist`)
    await page.close()
    if (page === session.page) {
      const remaining = session.context.pages()
      const fallback = remaining[remaining.length - 1]
      if (fallback) session.page = fallback
    }
    return this.info(session)
  }

  async back(id: string): Promise<BrowserSessionInfo> {
    const session = this.get(id)
    await session.page.goBack({ waitUntil: "domcontentloaded" })
    return this.info(session)
  }

  async forward(id: string): Promise<BrowserSessionInfo> {
    const session = this.get(id)
    await session.page.goForward({ waitUntil: "domcontentloaded" })
    return this.info(session)
  }

  async close(id: string): Promise<void> {
    const session = this.sessions.get(id)
    if (!session) return
    this.sessions.delete(id)
    await session.browser.close()
  }

  async closeAll(): Promise<void> {
    for (const id of [...this.sessions.keys()]) {
      await this.close(id)
    }
  }
}

async function safeTitle(page: Page): Promise<string> {
  try {
    return await page.title()
  } catch {
    return ""
  }
}

function cssEscape(value: string): string {
  return value.replace(/["\\]/g, "\\$&")
}
