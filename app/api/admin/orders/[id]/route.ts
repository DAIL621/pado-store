import { NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/auth/admin-api";
import { readJsonBody } from "@/lib/api/request";
import {
  buildOrderStatusAutomation,
  writeNotificationEventsBestEffort,
  writeOperationLogBestEffort,
  writeOrderStatusHistoryBestEffort,
  writeReviewRequestsBestEffort
} from "@/lib/operations/automation";
import { canAdminChangeOrderStatus, hasApprovedPayment, isOperationOrderStatus, needsTrackingNumber } from "@/lib/operations/status";
import { isValidTrackingNumber, TRACKING_NUMBER_MESSAGE } from "@/lib/shipping/tracking";
import { requireTrustedOrigin } from "@/lib/security/origin";
import { enforceRateLimit } from "@/lib/security/rate-limit";
import { createAdminClient } from "@/lib/supabase/admin";
import { registerOrderTracking } from "@/lib/shipping/sync";

function cleanText(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const origin = requireTrustedOrigin(request);
  if (!origin.ok) return origin.response;
  const admin = await requireAdminApi();
  if (!admin.ok) return admin.response;

  const { id } = await params;
  const limited = await enforceRateLimit(request, "adminOrderWrite", {
    userId: admin.session.user.id,
    resourceId: id
  });
  if (!limited.ok) return limited.response;
  const parsedBody = await readJsonBody(request);
  if (!parsedBody.ok) return parsedBody.response;
  const body = parsedBody.body;
  const supabase = createAdminClient();

  const { data: currentOrder, error: orderError } = await supabase
    .from("orders")
    .select("id, order_no, status, recipient_phone, user_id, shipments(carrier, tracking_number, shipped_at), payments(status, payment_key, approved_at)")
    .eq("id", id)
    .single();

  if (orderError || !currentOrder) {
    return NextResponse.json({ ok: false, message: orderError?.message ?? "주문을 찾을 수 없습니다." }, { status: 404 });
  }

  if (!isOperationOrderStatus(currentOrder.status)) {
    return NextResponse.json({ ok: false, message: `지원하지 않는 주문 상태입니다: ${currentOrder.status}` }, { status: 400 });
  }

  const currentStatus = currentOrder.status;
  const payment = Array.isArray(currentOrder.payments) ? currentOrder.payments[0] : currentOrder.payments;
  const currentShipment = Array.isArray(currentOrder.shipments) ? currentOrder.shipments[0] : currentOrder.shipments;
  const nextStatus = body.status === undefined ? currentStatus : body.status;
  const nextCarrier = body.carrier === undefined ? cleanText(currentShipment?.carrier) : cleanText(body.carrier);
  const nextTrackingNumber =
    body.trackingNumber === undefined ? cleanText(currentShipment?.tracking_number) : cleanText(body.trackingNumber);

  if (body.status !== undefined) {
    if (!isOperationOrderStatus(nextStatus)) {
      return NextResponse.json({ ok: false, message: "올바르지 않은 주문 상태입니다." }, { status: 400 });
    }
    if (!canAdminChangeOrderStatus(currentStatus, nextStatus, payment)) {
      return NextResponse.json(
        { ok: false, message: `${currentStatus} 상태에서 ${nextStatus} 상태로 변경할 수 없습니다.` },
        { status: 400 }
      );
    }
  }

  // Validate before any write, including notes and shipment saves.
  if ((body.trackingNumber !== undefined || body.carrier !== undefined)
      && nextTrackingNumber && !hasApprovedPayment(payment)) {
    return NextResponse.json({ ok: false, message: "결제 승인된 주문만 송장을 등록할 수 있습니다." }, { status: 409 });
  }

  if (body.internalNote !== undefined) {
    const internalNote = cleanText(body.internalNote).slice(0, 1000);
    const { error } = await supabase.from("operation_logs").insert({
      order_id: id,
      event_type: "order.internal_note",
      summary: internalNote ? "관리자 내부 메모 수정" : "관리자 내부 메모 삭제",
      payload: { note: internalNote },
      actor: { id: admin.session.user.id, email: admin.session.user.email, role: "admin" }
    });
    if (error) return NextResponse.json({ ok: false, message: error.message }, { status: 500 });
  }

  if (needsTrackingNumber(nextStatus) && !nextTrackingNumber) {
    return NextResponse.json({ ok: false, message: "배송중 또는 배송완료 상태에는 송장번호가 필요합니다." }, { status: 400 });
  }

  if (body.trackingNumber !== undefined || body.carrier !== undefined) {
    if (nextTrackingNumber && !isValidTrackingNumber(nextTrackingNumber)) {
      return NextResponse.json({ ok: false, message: TRACKING_NUMBER_MESSAGE }, { status: 400 });
    }
    if (nextTrackingNumber && !nextCarrier) {
      return NextResponse.json({ ok: false, message: "송장번호를 입력하려면 택배사가 필요합니다." }, { status: 400 });
    }
    const { error } = await supabase.from("shipments").upsert(
      {
        order_id: id,
        carrier: nextCarrier || "CJ대한통운",
        tracking_number: nextTrackingNumber || null,
        shipped_at: nextTrackingNumber ? (
          nextCarrier === currentShipment?.carrier && nextTrackingNumber.replace(/[-\s]/g, "") === String(currentShipment?.tracking_number || "").replace(/[-\s]/g, "")
            ? currentShipment?.shipped_at || new Date().toISOString()
            : new Date().toISOString()
        ) : null
      },
      { onConflict: "order_id" }
    );
    if (error) return NextResponse.json({ ok: false, message: error.message }, { status: 500 });
  }

  if (body.status !== undefined && nextStatus !== currentStatus) {
    const { data, error } = await supabase.from("orders").update({ status: nextStatus })
      .eq("id", id).eq("status", currentStatus).select("id");
    if (error || !data?.length) return NextResponse.json({ ok: false, message: "주문 상태가 변경되었습니다. 다시 확인해주세요." }, { status: 409 });
  }

  const deliveryTracking = await registerOrderTracking(id).catch(() => ({ registered: false, reason: "registration_failed" }));
  if (deliveryTracking.reason === "registration_failed") {
    await supabase.from("operation_logs").insert({ order_id: id, event_type: "shipping.registration_failed", summary: "배송 추적 등록 실패: 다음 갱신에서 재시도", actor: { role: "system" } });
  }
  const automation = await buildOrderStatusAutomation({
    orderId: id,
    orderNo: currentOrder.order_no,
    recipientPhone: currentOrder.recipient_phone,
    fromStatus: currentStatus,
    toStatus: nextStatus,
    carrier: nextCarrier,
    trackingNumber: nextTrackingNumber,
    actor: {
      id: admin.session.user.id,
      email: admin.session.user.email,
      role: "admin"
    },
    note: cleanText(body.note)
  });
  const log = await writeOperationLogBestEffort(supabase, id, automation.events);
  const statusEvent = automation.events.find((event) => event.type === "order_status_changed");
  const statusHistory = statusEvent ? await writeOrderStatusHistoryBestEffort(supabase, statusEvent) : { ok: false, skipped: true };
  const notifications = await writeNotificationEventsBestEffort(supabase, automation.events);
  const reviewRequests = await writeReviewRequestsBestEffort(supabase, automation.events, currentOrder.user_id);

  return NextResponse.json({ ok: true, automation, operationLog: log, statusHistory, notifications, reviewRequests, internalNote: body.internalNote === undefined ? undefined : cleanText(body.internalNote).slice(0, 1000) });
}
