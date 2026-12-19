/** A DOM image as far as print-readiness needs to know it. */
export interface PrintImage {
  complete: boolean
  addEventListener: (
    type: string,
    listener: EventListenerOrEventListenerObject,
    options?: AddEventListenerOptions | boolean,
  ) => void
}

/** Waits for fonts without letting a rejection or a stalled font promise block printing. */
async function waitForFonts(fonts: { ready: Promise<unknown> }, timeoutMs: number): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    await Promise.race([
      fonts.ready.then(
        () => undefined,
        () => undefined,
      ),
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, timeoutMs)
      }),
    ])
  } finally {
    if (timer !== undefined) clearTimeout(timer)
  }
}

/**
 * Waits for the print sheet's fonts and still-loading images so the browser's
 * print dialog shows KaTeX text and figures instead of blanks. Each wait is
 * capped by `timeoutMs`; this function never rejects.
 */
export async function waitForPrintReady({
  fonts,
  images = [],
  timeoutMs = 3000,
}: {
  fonts?: { ready: Promise<unknown> } | null
  images?: Iterable<PrintImage>
  timeoutMs?: number
}): Promise<void> {
  if (fonts) await waitForFonts(fonts, timeoutMs)
  const pending = Array.from(images).filter((image) => !image.complete)
  if (!pending.length) return
  await new Promise<void>((resolve) => {
    let remaining = pending.length
    let settled = false
    const timeout: { handle?: ReturnType<typeof setTimeout> } = {}
    const finish = () => {
      if (settled) return
      settled = true
      if (timeout.handle !== undefined) clearTimeout(timeout.handle)
      resolve()
    }
    const oneFinished = () => {
      remaining -= 1
      if (remaining <= 0) finish()
    }
    for (const image of pending) {
      image.addEventListener("load", oneFinished, { once: true })
      image.addEventListener("error", oneFinished, { once: true })
    }
    timeout.handle = setTimeout(finish, timeoutMs)
  })
}
