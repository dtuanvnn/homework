import { afterEach, describe, expect, it, vi } from "vitest"
import { waitForPrintReady, type PrintImage } from "./print-ready"

function fakeImage(complete = false) {
  const listeners = new Map<string, EventListenerOrEventListenerObject[]>()
  const image: PrintImage = {
    complete,
    addEventListener(type, listener) {
      listeners.set(type, [...(listeners.get(type) ?? []), listener])
    },
  }
  const fire = (type: "load" | "error") => {
    image.complete = true
    for (const listener of listeners.get(type) ?? []) {
      if (typeof listener === "function") listener(new Event(type))
      else listener.handleEvent(new Event(type))
    }
  }
  return { image, load: () => fire("load"), fail: () => fire("error") }
}

const nextTurn = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

describe("waitForPrintReady", () => {
  afterEach(() => vi.useRealTimers())

  it("resolves at once when fonts are ready and every image is loaded", async () => {
    await expect(
      waitForPrintReady({ fonts: { ready: Promise.resolve() }, images: [fakeImage(true).image] }),
    ).resolves.toBeUndefined()
  })

  it("waits for incomplete images to load or fail", async () => {
    const a = fakeImage()
    const b = fakeImage()
    const done = vi.fn()
    const pending = waitForPrintReady({ images: [a.image, b.image] }).then(done)
    await nextTurn()
    expect(done).not.toHaveBeenCalled()
    a.load()
    await nextTurn()
    expect(done).not.toHaveBeenCalled()
    b.fail()
    await pending
    expect(done).toHaveBeenCalledOnce()
  })

  it("stops waiting after the timeout", async () => {
    vi.useFakeTimers()
    const { image } = fakeImage()
    const done = vi.fn()
    const pending = waitForPrintReady({ images: [image], timeoutMs: 3000 }).then(done)
    await vi.advanceTimersByTimeAsync(2999)
    expect(done).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    await pending
    expect(done).toHaveBeenCalledOnce()
  })

  it("ignores rejected and stalled fonts", async () => {
    await expect(
      waitForPrintReady({ fonts: { ready: Promise.reject(new Error("no font")) } }),
    ).resolves.toBeUndefined()

    vi.useFakeTimers()
    const done = vi.fn()
    const pending = waitForPrintReady({ fonts: { ready: new Promise(() => {}) }, timeoutMs: 50 }).then(done)
    await vi.advanceTimersByTimeAsync(50)
    await pending
    expect(done).toHaveBeenCalledOnce()
  })
})
