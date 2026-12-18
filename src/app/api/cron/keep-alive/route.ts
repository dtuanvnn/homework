import { sql } from "drizzle-orm"
import { db } from "@/db"
import { isCronAuthorized } from "@/lib/cron-auth"

/*
 * Vercel Schedules (vercel.json) calls this route so the Supabase free
 * project keeps seeing database activity and isn't paused after a week
 * without it. The route is public, hence CRON_SECRET; the proxy skips
 * /api/cron/ so Vercel's request isn't redirected to the PIN screen.
 */
export async function GET(request: Request) {
  if (!isCronAuthorized(request.headers.get("authorization"), process.env.CRON_SECRET)) {
    return new Response("Unauthorized", { status: 401 })
  }

  await db.execute(sql`select 1`)
  return Response.json({ ok: true })
}
