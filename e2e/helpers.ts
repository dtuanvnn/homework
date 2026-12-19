import { expect, type Page } from "@playwright/test"

export interface CapturedPrint {
  title: string
  text: string
  images: string[]
  sheetDisplay: string
  otherDisplayed: number
}

/**
 * Replaces `window.print` before the app loads and records what the printable
 * sheet contained at the moment printing was requested, instead of opening the
 * real print dialog.
 */
export async function stubPrint(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as {
      __print?: { title: string; text: string; images: string[]; sheetDisplay: string; otherDisplayed: number }
    }
    window.print = () => {
      const root = document.getElementById("homework-print")
      w.__print = {
        title: document.title,
        text: root?.textContent ?? "",
        images: root ? Array.from(root.querySelectorAll("img")).map((img) => img.getAttribute("src") ?? "") : [],
        sheetDisplay: root ? getComputedStyle(root).display : "missing",
        otherDisplayed: Array.from(document.body.children).filter(
          (el) => el.id !== "homework-print" && getComputedStyle(el).display !== "none",
        ).length,
      }
    }
  })
}

/** Clears the last captured print so a second export on the same page can be observed. */
export async function clearPrint(page: Page) {
  await page.evaluate(() => {
    delete (window as unknown as { __print?: unknown }).__print
  })
}

/** Waits for the stubbed print call and returns what it captured. */
export async function waitForPrint(page: Page): Promise<CapturedPrint> {
  await page.waitForFunction(() => Boolean((window as unknown as { __print?: unknown }).__print), undefined, { timeout: 20_000 })
  return page.evaluate(() => (window as unknown as { __print: CapturedPrint }).__print)
}

/**
 * Full page load that waits for React to hydrate (AppFrame sets `data-mode` on
 * <html> in an effect), so the first click lands on a live button. Student
 * paths without a student cookie land on the child picker: pick `child`.
 */
export async function open(page: Page, path: string, child = "Minh An") {
  await page.goto(path)
  if (path.startsWith("/student") && new URL(page.url()).pathname === "/pin") {
    await page.getByRole("button", { name: child }).click()
    await page.waitForURL((u) => u.pathname.startsWith("/student"))
  }
  await expect(page.locator("html")).toHaveAttribute("data-mode", path.startsWith("/student") ? "student" : "parent")
}

/**
 * Collects uncaught page errors; assert it stays empty. Ignores the dev overlay
 * failing to fetch source-mapped stacks when a navigation cancels the request,
 * "Can't find variable: AudioContext" in Playwright's WebKit (which has no
 * Web Audio: MathLive's playSound() touches its AudioContext on every keypress
 * even with all sounds set to null; real Safari has it), "Load failed" from
 * WebKit when a full navigation aborts a server-action RSC stream that's still
 * arriving after the action resolved (action → redirect/refresh → goto), and
 * "access control checks" errors from Next.js when navigating away from a page
 * whose data fetch was denied (e.g., switching children mid-load).
 */
export function trackPageErrors(page: Page) {
  const errors: string[] = []
  let lastNavTime = 0
  page.on("request", (r) => {
    if (r.isNavigationRequest() && r.frame() === page.mainFrame()) lastNavTime = Date.now()
  })
  page.on("pageerror", (e) => {
    const isWebKitLoadFailed = e.message === "Load failed" && Date.now() - lastNavTime < 2000
    const isAccessControlError = e.message.includes("access control checks")
    if (!e.message.includes("__nextjs_original-stack-frames") && !e.message.includes("AudioContext") && !isWebKitLoadFailed && !isAccessControlError) {
      errors.push(e.message)
    }
  })
  return errors
}
