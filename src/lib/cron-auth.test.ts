import { describe, expect, it } from "vitest"
import { isCronAuthorized } from "./cron-auth"

const secret = "a-long-random-cron-secret"

describe("isCronAuthorized", () => {
  it("accepts the bearer token Vercel sends with the configured secret", () => {
    expect(isCronAuthorized(`Bearer ${secret}`, secret)).toBe(true)
  })

  it("refuses to authorize when no secret is configured", () => {
    expect(isCronAuthorized(`Bearer ${secret}`, undefined)).toBe(false)
    expect(isCronAuthorized(`Bearer ${secret}`, "")).toBe(false)
  })

  it("rejects missing, malformed or different tokens", () => {
    expect(isCronAuthorized(null, secret)).toBe(false)
    expect(isCronAuthorized(secret, secret)).toBe(false)
    expect(isCronAuthorized("Bearer another-secret", secret)).toBe(false)
    expect(isCronAuthorized(`Bearer ${secret} extra`, secret)).toBe(false)
  })
})
