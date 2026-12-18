import { timingSafeEqual } from "node:crypto"

/** Vercel sends `Authorization: Bearer <CRON_SECRET>` to scheduled path routes. */
export function isCronAuthorized(authorization: string | null, secret: string | undefined): boolean {
  if (!secret) return false
  const expected = Buffer.from(`Bearer ${secret}`)
  const actual = Buffer.from(authorization ?? "")
  return actual.length === expected.length && timingSafeEqual(actual, expected)
}
