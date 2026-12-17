import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/api/request";
import { normalizeWaybill } from "@/lib/shipping/delivery-tracker";
import { synchronizeDelivery, validCallbackToken } from "@/lib/shipping/sync";

export async function POST(request: Request) {
  const url = new URL(request.url);
  const orderId = url.searchParams.get("order") || "";
  if (!/^[a-f0-9-]{36}$/i.test(orderId)) return NextResponse.json({ ok: false }, { status: 400 });
  const parsed = await readJsonBody(request, 4096);
  if (!parsed.ok) return parsed.response;
  const number = normalizeWaybill(String(parsed.body.trackingNumber || ""));
  const carrier = String(parsed.body.carrierId || "");
  if (!/^[A-Za-z0-9]{6,40}$/.test(number)) return NextResponse.json({ ok: false }, { status: 400 });
  try {
    if (!validCallbackToken(orderId, number, url.searchParams.get("token") || "")) return NextResponse.json({ ok: false }, { status: 401 });
    await synchronizeDelivery(orderId, carrier, number);
    return NextResponse.json({ ok: true });
  } catch { return NextResponse.json({ ok: false }, { status: 503 }); }
}
