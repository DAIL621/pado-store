import { timingSafeEqual } from "crypto";
import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { registerOrderTracking } from "@/lib/shipping/sync";

export const maxDuration = 300;
export async function GET(request: Request) {
  const expected = process.env.CRON_SECRET || "";
  const supplied = request.headers.get("authorization")?.replace(/^Bearer /, "") || "";
  if (!expected || expected.length !== supplied.length || !timingSafeEqual(Buffer.from(expected), Buffer.from(supplied))) return NextResponse.json({ ok: false }, { status: 401 });
  const db = createAdminClient();
  let cursor = "", registered = 0, failed = 0, skipped = 0;
  const started = Date.now();
  try {
    while (Date.now() - started < 250000) {
      let query = db.from("orders").select("id").eq("status", "shipped").order("id").limit(20);
      if (cursor) query = query.gt("id", cursor);
      const { data, error } = await query;
      if (error) throw error;
      if (!data.length) return NextResponse.json({ ok: failed === 0, registered, failed, skipped }, { status: failed ? 503 : 200 });
      for (let i = 0; i < data.length; i += 4) {
        await Promise.all(data.slice(i, i + 4).map(async row => {
          try { const result = await registerOrderTracking(row.id); if (result.registered) registered++; else skipped++; }
          catch { failed++; }
        }));
      }
      cursor = data[data.length - 1].id;
    }
    return NextResponse.json({ ok: false, registered, failed, skipped, incomplete: true }, { status: 503 });
  } catch { return NextResponse.json({ ok: false, registered, failed, skipped }, { status: 503 }); }
}
