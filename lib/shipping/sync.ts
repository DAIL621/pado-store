import { createHmac, timingSafeEqual } from "crypto";
import { createAdminClient } from "../supabase/admin";
import { DeliveryTracker, normalizeWaybill, verifiedDeliveryTime, verifiedPickupTime } from "./delivery-tracker";

export function trackingClient() {
  return new DeliveryTracker(process.env.DELIVERY_TRACKER_CLIENT_ID || "", process.env.DELIVERY_TRACKER_CLIENT_SECRET || "");
}
export function callbackToken(orderId: string, number: string) {
  const key = process.env.CRON_SECRET;
  if (!key) throw new Error("Tracking callback secret missing");
  return createHmac("sha256", key).update(`${orderId}:${normalizeWaybill(number)}`).digest("hex");
}
export function validCallbackToken(orderId: string, number: string, token: string) {
  const expected = callbackToken(orderId, number);
  return /^[a-f0-9]{64}$/.test(token) && timingSafeEqual(Buffer.from(expected), Buffer.from(token));
}
export async function registerOrderTracking(orderId: string) {
  if (!process.env.DELIVERY_TRACKER_CLIENT_ID) return { registered: false, reason: "not_configured" };
  const db = createAdminClient();
  const { data: order, error } = await db.from("orders").select("id,status,shipments(carrier,tracking_number)").eq("id", orderId).single();
  if (error) throw new Error("Tracking order lookup failed");
  if (order.status !== "shipped") return { registered: false, reason: "not_shipped" };
  const s = Array.isArray(order.shipments) ? order.shipments[0] : order.shipments;
  if (!s?.tracking_number || !/CJ|대한통운/i.test(s.carrier || "")) return { registered: false, reason: "unsupported_carrier" };
  const carrierId = process.env.DELIVERY_TRACKER_CJ_ID;
  if (!carrierId) throw new Error("Carrier mapping missing");
  const number = normalizeWaybill(s.tracking_number);
  const callback = new URL("/api/shipping/callback", "https://www.padostory.com");
  callback.searchParams.set("order", orderId);
  callback.searchParams.set("token", callbackToken(orderId, number));
  await trackingClient().register(carrierId, number, callback.toString(), new Date(Date.now() + 48 * 3600000).toISOString());
  return { registered: true };
}
export async function synchronizeDelivery(orderId: string, carrierId: string, number: string) {
  if (carrierId !== process.env.DELIVERY_TRACKER_CJ_ID) return { changed: false };
  const db = createAdminClient();
  const { data: order, error } = await db.from("orders").select("status,created_at,shipments(carrier,tracking_number,shipped_at)").eq("id", orderId).single();
  if (error) throw new Error("Tracking order lookup failed");
  const s = Array.isArray(order.shipments) ? order.shipments[0] : order.shipments;
  if (order.status !== "shipped" || !s?.tracking_number || !/CJ|대한통운/i.test(s.carrier || "") || normalizeWaybill(s.tracking_number) !== number) return { changed: false };
  const evidence = await trackingClient().track(carrierId, number);
  const time = verifiedDeliveryTime(evidence, number, s.shipped_at);
  if (!time) {
    const pickup = verifiedPickupTime(evidence, number, order.created_at);
    if (pickup) {
      const recorded = await db.rpc("pado_record_carrier_pickup", {
        p_order_id: orderId, p_carrier: s.carrier, p_tracking_number: number, p_picked_up_at: pickup
      });
      if (recorded.error) throw new Error("Carrier pickup recording failed");
    }
    return { changed: false };
  }
  const result = await db.rpc("pado_confirm_carrier_delivery", {
    p_order_id: orderId, p_carrier: s.carrier, p_tracking_number: number, p_delivered_at: time
  });
  if (result.error) throw new Error("Delivery status transaction failed");
  return { changed: result.data === true };
}
