"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { formatPrice } from "@/data/products";
import { buildTrackingUrl } from "@/lib/shipping/tracking-url";
import { isValidTrackingNumber, TRACKING_NUMBER_MESSAGE } from "@/lib/shipping/tracking";
import { canAdminChangeOrderStatus, hasApprovedPayment, isOperationOrderStatus, needsTrackingNumber, orderStatusLabels, resolveTrackingSaveStatus, type OperationOrderStatus } from "@/lib/operations/status";
import { classifyRefundResponse, refundBlockCode, type RefundState } from "@/lib/payments/refund-state";
import { AdminToast } from "@/components/admin/ui";

type OrderItem = { id: string; product_name: string; option_name: string; unit_price: number; quantity: number };
type Shipment = { carrier: string | null; tracking_number: string | null };
type Payment = { method: string | null; status: string; amount: number; payment_key?: string | null; approved_at?: string | null };
type AdminOrder = { id: string; order_no: string; status: string; recipient_name: string; recipient_phone: string; postcode: string | null; address: string; address_detail: string | null; memo: string | null; internal_note?: string; total_amount: number; created_at: string; profiles?: { name?: string | null } | null; order_items?: OrderItem[]; shipments?: Shipment | Shipment[] | null; payments?: Payment | Payment[] | null; refunds?: RefundState[]; security_version?: number };
type Pagination = { page: number; pageSize: number; total: number; pageCount: number };
type ShippingDraft = { carrier: string; trackingNumber: string };
type OrderAction = "saving" | "changing" | "deleting" | "restoring";
type OperationsSummary = { today: number; waiting: number; missingTracking: number; shipping: number; cancelRequested: number };

const statuses = ["pending", "paid", "preparing", "delivery_ready", "shipped", "delivered", "cancelled", "return_requested", "returned", "refunded"] as const;
const statusLabels: Record<string, string> = orderStatusLabels;
const carriers = ["CJ대한통운", "롯데택배", "한진택배", "우체국택배", "로젠택배", "경동택배", "대신택배", "직접배송"];
const shipmentOf = (order: AdminOrder) => Array.isArray(order.shipments) ? order.shipments[0] : order.shipments ?? undefined;
const paymentOf = (order: AdminOrder) => Array.isArray(order.payments) ? order.payments[0] : order.payments ?? undefined;
const canOperate = (order: AdminOrder, to: OperationOrderStatus) => isOperationOrderStatus(order.status) && canAdminChangeOrderStatus(order.status, to, paymentOf(order));
const paymentLabel = (order: AdminOrder) => { const p = paymentOf(order); return !p ? "결제 기록 없음" : p.status === "ready" ? "결제대기" : p.method || p.status; };
const compactProductName = (name: string) => name.replace(/^100%\s*/, "").replace(/^(국내산|통영산|완도산|목포산)\s*/, "").replace(/^국내산\s*/, "").trim();
const itemSummary = (order: AdminOrder) => {
  const items = order.order_items ?? [];
  if (!items.length) return "상품 정보 없음";
  const first = items[0];
  return `${compactProductName(first.product_name)} ${first.option_name} ×${first.quantity}${items.length > 1 ? ` · 외 ${items.length - 1}건` : ""}`;
};
const csvCell = (value: unknown) => `"${String(value ?? "").replace(/\r?\n/g, " ").replace(/"/g, '""')}"`;
const actionLabels: Record<OrderAction, string> = {
  saving: "송장번호 저장 중…",
  changing: "주문 상태 변경 중…",
  deleting: "주문 삭제 중…",
  restoring: "주문 복구 중…"
};

export function AdminOrdersManager() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const paramsKey = searchParams.toString();
  const archivedView = searchParams.get("archived") === "true";
  const [orders, setOrders] = useState<AdminOrder[]>([]);
  const [pagination, setPagination] = useState<Pagination>({ page: 1, pageSize: 20, total: 0, pageCount: 1 });
  const [query, setQuery] = useState(searchParams.get("q") ?? "");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [selectedOrder, setSelectedOrder] = useState<AdminOrder | null>(null);
  const [drafts, setDrafts] = useState<Record<string, ShippingDraft>>({});
  const [message, setMessage] = useState("주문 목록을 불러오는 중입니다.");
  const [loading, setLoading] = useState(true);
  const [loadedParams, setLoadedParams] = useState<string | null>(null);
  const [filterPending, startFilterTransition] = useTransition();
  const [working, setWorking] = useState<Partial<Record<string, OrderAction>>>({});
  const [bulkPending, setBulkPending] = useState<OperationOrderStatus | null>(null);
  const [summary, setSummary] = useState<OperationsSummary>({ today: 0, waiting: 0, missingTracking: 0, shipping: 0, cancelRequested: 0 });
  const currentParams = useRef(paramsKey);
  const requestSequence = useRef(0);
  const trackingRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const [rowErrors, setRowErrors] = useState<Record<string, string>>({});
  const [savedId, setSavedId] = useState<string | null>(null);
  const [toast, setToast] = useState<{ tone: "success" | "danger" | "warning"; text: string } | null>(null);

  const value = (key: string, fallback = "all") => searchParams.get(key) ?? fallback;
  const updateParams = useCallback((updates: Record<string, string | null>, reset = false) => {
    const next = new URLSearchParams(reset ? "" : paramsKey);
    for (const [key, nextValue] of Object.entries(updates)) nextValue && nextValue !== "all" ? next.set(key, nextValue) : next.delete(key);
    if (!("page" in updates)) next.delete("page");
    if (next.toString() === paramsKey) return;
    startFilterTransition(() => router.replace(`/admin/orders${next.size ? `?${next}` : ""}`, { scroll: false }));
  }, [paramsKey, router]);

  const loadOrders = useCallback(async () => {
    if (currentParams.current !== paramsKey) return;
    const sequence = ++requestSequence.current;
    setLoading(true);
    try {
      const response = await fetch(`/api/admin/orders${paramsKey ? `?${paramsKey}` : ""}`, { cache: "no-store" });
      const result = await response.json();
      if (sequence !== requestSequence.current) return;
      if (!response.ok) throw new Error(result.message);
      const nextOrders = result.orders ?? [];
      const nextPage = result.pagination;
      if (nextPage && nextPage.page > nextPage.pageCount) {
        updateParams({ page: nextPage.pageCount === 1 ? null : String(nextPage.pageCount) });
        return;
      }
      setOrders(nextOrders);
      setPagination(result.pagination ?? { page: 1, pageSize: 20, total: 0, pageCount: 1 });
      setSummary(result.summary ?? { today: 0, waiting: 0, missingTracking: 0, shipping: 0, cancelRequested: 0 });
      setDrafts(Object.fromEntries(nextOrders.map((order: AdminOrder) => [order.id, { carrier: shipmentOf(order)?.carrier || "CJ대한통운", trackingNumber: shipmentOf(order)?.tracking_number || "" }])));
      setSelectedIds((current) => current.filter((id) => nextOrders.some((order: AdminOrder) => order.id === id)));
      setMessage(`검색 조건에 맞는 주문 ${result.pagination?.total ?? 0}건입니다.`);
    } catch (error) {
      if (sequence !== requestSequence.current) return;
      const text = error instanceof Error && error.message ? error.message : "주문 목록을 불러오지 못했습니다.";
      setMessage(text);
      setToast({ tone: "danger", text });
    } finally {
      if (sequence === requestSequence.current) {
        setLoadedParams(paramsKey);
        setLoading(false);
      }
    }
  }, [paramsKey, updateParams]);

  useEffect(() => { setQuery(searchParams.get("q") ?? ""); }, [paramsKey, searchParams]);
  useEffect(() => { currentParams.current = paramsKey; void loadOrders(); }, [paramsKey, loadOrders]);
  useEffect(() => { const close = (event: KeyboardEvent) => { if (event.key === "Escape") setSelectedOrder(null); }; window.addEventListener("keydown", close); return () => window.removeEventListener("keydown", close); }, []);

  const submitSearch = (event: React.FormEvent) => {
    event.preventDefault();
    const nextQuery = query.trim();
    if (nextQuery === (searchParams.get("q") ?? "") && !searchParams.has("page")) {
      if (!filterPending) void loadOrders();
      return;
    }
    updateParams({ q: nextQuery || null });
  };
  const updateDraft = (id: string, field: keyof ShippingDraft, next: string) => { setRowErrors((current) => ({ ...current, [id]: "" })); setSavedId(null); setDrafts((current) => ({ ...current, [id]: { ...(current[id] ?? { carrier: "CJ대한통운", trackingNumber: "" }), [field]: next } })); };
  const pageIds = orders.map((order) => order.id);
  const allSelected = pageIds.length > 0 && pageIds.every((id) => selectedIds.includes(id));
  const selectedOrders = orders.filter((order) => selectedIds.includes(order.id));
  const bulkActions = (["preparing", "shipped", "delivered"] as const).map((status) => ({
    status,
    ids: selectedOrders.filter((order) => order.status !== status && canOperate(order, status)
      && (!needsTrackingNumber(status) || Boolean(shipmentOf(order)?.tracking_number?.trim()))).map((order) => order.id)
  })).filter(({ ids }) => ids.length > 0);
  const listPending = filterPending || loading || loadedParams !== paramsKey;
  const orderAction = Object.values(working).find((action) => action !== undefined);
  const pendingMessage = bulkPending ? "선택한 주문 상태 변경 중…"
    : orderAction ? actionLabels[orderAction]
    : listPending ? "주문 목록 불러오는 중…" : "";

  const finishOrderAction = (id: string) => {
    setWorking((current) => {
      const next = { ...current };
      delete next[id];
      return next;
    });
  };

  const patchOrder = async (order: AdminOrder, body: Record<string, unknown>, success: string) => {
    if (working[order.id] || bulkPending || listPending) return false;
    if (body.status !== undefined && (!isOperationOrderStatus(body.status) || !canOperate(order, body.status))) { setMessage("결제 승인 또는 주문 상태를 확인해주세요."); return false; }
    setWorking((current) => ({ ...current, [order.id]: "trackingNumber" in body ? "saving" : "changing" }));
    try {
      const response = await fetch(`/api/admin/orders/${order.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message);
      setMessage(success); setRowErrors((current) => ({ ...current, [order.id]: "" })); setSavedId(order.id); setToast({ tone: "success", text: success }); await loadOrders(); return true;
    } catch (error) { const text = error instanceof Error ? error.message : "저장에 실패했습니다."; setMessage(text); setRowErrors((current) => ({ ...current, [order.id]: text })); setToast({ tone: "danger", text }); return false; }
    finally { finishOrderAction(order.id); }
  };

  const saveShipment = async (order: AdminOrder) => {
    const draft = drafts[order.id];
    const trackingNumber = draft?.trackingNumber.trim() ?? "";
    if (trackingNumber && !isValidTrackingNumber(trackingNumber)) { setMessage(TRACKING_NUMBER_MESSAGE); setRowErrors((current) => ({ ...current, [order.id]: TRACKING_NUMBER_MESSAGE })); return; }
    let status = order.status;
    if (trackingNumber && isOperationOrderStatus(order.status)) status = resolveTrackingSaveStatus(order.status, order.status, { hasTrackingNumber: true, autoAdvance: true });
    const saved = await patchOrder(order, { carrier: draft?.carrier, trackingNumber, status }, `${order.order_no} 송장번호를 저장했습니다.`);
    if (!saved) return;
    const nextOrder = orders[orders.findIndex((item) => item.id === order.id) + 1];
    if (nextOrder) window.setTimeout(() => trackingRefs.current[nextOrder.id]?.focus(), 0);
  };

  const quickStatus = async (order: AdminOrder, status: OperationOrderStatus) => {
    if (!window.confirm(`${order.order_no} 주문을 ${statusLabels[status]} 상태로 변경하시겠습니까?`)) return;
    await patchOrder(order, { status }, `${order.order_no} 주문 상태를 변경했습니다.`);
  };

  const changeArchive = async (order: AdminOrder) => {
    const archived = !archivedView;
    const confirmation = archived
      ? `${order.order_no} 주문을 관리자 목록에서 삭제할까요? 결제·배송 내역은 보관되며 삭제한 주문 목록에서 복구할 수 있습니다.`
      : `${order.order_no} 주문을 주문 목록으로 복구할까요?`;
    if (working[order.id] || bulkPending || listPending || !window.confirm(confirmation)) return;
    setWorking((current) => ({ ...current, [order.id]: archived ? "deleting" : "restoring" }));
    try {
      const response = await fetch(`/api/admin/orders/${order.id}/archive`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ archived })
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message);
      setToast({ tone: "success", text: archived ? "주문 목록에서 삭제했습니다." : "주문을 복구했습니다." });
      await loadOrders();
    } catch (error) {
      setToast({ tone: "danger", text: error instanceof Error ? error.message : "주문 목록을 변경하지 못했습니다." });
    } finally {
      finishOrderAction(order.id);
    }
  };

  const bulkStatus = async (status: OperationOrderStatus, ids: string[]) => {
    if (bulkPending || orderAction || listPending || !ids.length) return;
    if (!window.confirm(`선택 ${selectedOrders.length}건 중 변경 가능한 ${ids.length}건을 ${statusLabels[status]} 상태로 변경하시겠습니까?`)) return;
    setBulkPending(status);
    try {
      const response = await fetch("/api/admin/orders", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ids, status }) });
      const result = await response.json();
      if (!response.ok && !Array.isArray(result.failed)) throw new Error(result.message || "선택한 주문의 상태를 변경하지 못했습니다.");
      const bulkMessage = `일괄 처리: 성공 ${result.succeeded?.length ?? 0}건 · 실패 ${result.failed?.length ?? 0}건${result.failed?.some((item: { reason: string }) => item.reason === "송장번호 없음") ? " (송장 없는 주문 제외)" : ""}`;
      setToast({ tone: result.failed?.length ? "warning" : "success", text: bulkMessage });
      setSelectedIds([]);
      await loadOrders();
    } catch (error) {
      setToast({ tone: "danger", text: error instanceof Error ? error.message : "선택한 주문의 상태를 변경하지 못했습니다." });
    } finally {
      setBulkPending(null);
    }
  };
  const downloadFilteredOrders = () => {
    const rows = [["주문번호", "고객", "연락처", "상품", "결제금액", "상태", "택배사", "송장번호", "배송메모", "내부메모"], ...orders.map((order) => [order.order_no, order.profiles?.name || order.recipient_name, order.recipient_phone, itemSummary(order), order.total_amount, statusLabels[order.status] ?? order.status, shipmentOf(order)?.carrier ?? "", shipmentOf(order)?.tracking_number ?? "", order.memo ?? "", order.internal_note ?? ""])];
    const blob = new Blob([`\uFEFF${rows.map((row) => row.map(csvCell).join(",")).join("\n")}`], { type: "text/csv;charset=utf-8" });
    const href = URL.createObjectURL(blob); const link = document.createElement("a"); link.href = href; link.download = `pado-orders-page-${pagination.page}.csv`; link.click(); URL.revokeObjectURL(href);
    setMessage(`현재 페이지 주문 ${orders.length}건을 CSV로 저장했습니다.`);
  };

  const pageStart = pagination.total ? (pagination.page - 1) * pagination.pageSize + 1 : 0;
  const pageEnd = Math.min(pagination.page * pagination.pageSize, pagination.total);
  return <>
    <div className="admin-orders-progress" role="status">
      {pendingMessage && <div className="admin-orders-progress-badge">
        <span className="admin-orders-progress-spinner" aria-hidden="true" />
        {pendingMessage}
      </div>}
    </div>
    <form className="admin-order-search" onSubmit={submitSearch}>
      <div><input value={query} onChange={(event) => setQuery(event.target.value)} aria-label="주문 통합 검색" placeholder="주문번호, 고객명, 수령인, 전화번호, 이메일, 송장번호, 상품명" /><button className="button teal" type="submit">검색</button><button type="button" onClick={() => { setQuery(""); updateParams({}, true); }}>초기화</button><button type="button" disabled={!orders.length} onClick={downloadFilteredOrders}>CSV 다운로드</button></div>
      <div className="admin-order-filters">
        <label>주문상태<select value={value("status")} onChange={(event) => updateParams({ status: event.target.value })}><option value="all">전체</option>{statuses.map((status) => <option key={status} value={status}>{statusLabels[status]}</option>)}</select></label>
        <label>배송상태<select value={value("shipping")} onChange={(event) => updateParams({ shipping: event.target.value })}><option value="all">전체</option><option value="none">송장없음</option><option value="tracking">송장입력</option><option value="shipped">배송중</option></select></label>
        <label>결제수단<select value={value("payment")} onChange={(event) => updateParams({ payment: event.target.value })}><option value="all">전체</option><option value="카드">카드</option><option value="간편">간편결제</option><option value="무통장">무통장</option></select></label>
        <label>기간<select value={value("range")} onChange={(event) => updateParams({ range: event.target.value })}><option value="all">전체</option><option value="today">오늘</option><option value="yesterday">어제</option><option value="7d">최근 7일</option><option value="30d">최근 30일</option><option value="custom">직접선택</option></select></label>
        {value("range") === "custom" && <><label>시작<input type="date" value={value("dateFrom", "")} onChange={(event) => updateParams({ dateFrom: event.target.value, range: "custom" })} /></label><label>종료<input type="date" value={value("dateTo", "")} onChange={(event) => updateParams({ dateTo: event.target.value, range: "custom" })} /></label></>}
        <label>정렬<select value={value("sort", "created_desc")} onChange={(event) => updateParams({ sort: event.target.value })}><option value="created_desc">최신 주문순</option><option value="created_asc">오래된 주문순</option><option value="amount_desc">결제금액 높은순</option><option value="amount_asc">결제금액 낮은순</option></select></label>
        <label>페이지<select value={String(pagination.pageSize)} onChange={(event) => updateParams({ pageSize: event.target.value })}><option value="20">20건</option><option value="50">50건</option><option value="100">100건</option></select></label>
      </div>
    </form>
    <section className="admin-order-summary-cards" aria-label="주문 운영 요약">
      <button type="button" onClick={() => updateParams({ range: "today" })}><span>오늘 주문</span><strong>{summary.today}건</strong></button>
      <button type="button" onClick={() => updateParams({ status: "preparing" })}><span>출고 대기</span><strong>{summary.waiting}건</strong></button>
      <button type="button" className="warning" onClick={() => updateParams({ shipping: "none" })}><span>송장 미입력</span><strong>{summary.missingTracking}건</strong></button>
      <button type="button" onClick={() => updateParams({ status: "shipped" })}><span>배송중</span><strong>{summary.shipping}건</strong></button>
      <button type="button" className="danger" onClick={() => updateParams({ status: "return_requested" })}><span>취소 요청</span><strong>{summary.cancelRequested}건</strong></button>
    </section>
    <p className="admin-note admin-orders-feedback" role="status">{pendingMessage ? "" : message}</p>
    <section className="admin-panel admin-orders-panel" aria-busy={Boolean(pendingMessage)}>
      <div className="admin-order-list-heading">
        <div><h2>{archivedView ? "삭제한 주문" : "주문 목록"}</h2><span className="admin-message">총 {pagination.total}건 · 현재 {pageStart}~{pageEnd} 표시 · {pagination.pageSize}개 보기</span></div>
        <button type="button" className="admin-action-primary" onClick={() => { setSelectedIds([]); updateParams({ archived: archivedView ? null : "true" }); }}>{archivedView ? "주문 목록으로" : "삭제한 주문 보기"}</button>
      </div>
      {selectedOrders.length > 0 && <div className="admin-order-bulk" aria-label="선택한 주문 일괄 처리">
        <strong role="status">{selectedOrders.length}건 선택됨</strong>
        <div>
          {bulkActions.map(({ status, ids }) => <button type="button" key={status} disabled={Boolean(pendingMessage)} onClick={() => void bulkStatus(status, ids)}>
            {bulkPending === status ? "변경 중…" : `${statusLabels[status]} (${ids.length}건)`}
          </button>)}
          {!bulkActions.length && <span className="admin-order-bulk-note">선택한 주문에서 변경 가능한 상태가 없습니다.</span>}
          <button type="button" disabled={Boolean(bulkPending)} onClick={() => setSelectedIds([])}>선택 해제</button>
        </div>
      </div>}
      <div className="table-wrap"><table className="admin-orders-table"><thead><tr><th><input type="checkbox" aria-label="현재 페이지 전체선택" checked={allSelected} onChange={(event) => setSelectedIds(event.target.checked ? pageIds : [])} /></th><th>주문·고객</th><th>상태</th><th>상품·메모</th><th>택배사·송장</th><th>결제금액</th><th>관리</th></tr></thead><tbody>
      {orders.map((order) => { const rowPending = Boolean(working[order.id] || bulkPending || listPending); const shipment = shipmentOf(order); const draft = drafts[order.id]; const age = Date.now() - new Date(order.created_at).getTime(); const urgent = !shipment?.tracking_number && ["paid", "preparing"].includes(order.status); return <tr key={order.id}>
        <td><input type="checkbox" aria-label={`${order.order_no} 선택`} checked={selectedIds.includes(order.id)} onChange={(event) => setSelectedIds((current) => event.target.checked ? [...current, order.id] : current.filter((id) => id !== order.id))} /></td>
        <td><button className="admin-order-number" onClick={() => setSelectedOrder(order)}>{order.order_no}</button><strong>{order.profiles?.name || order.recipient_name}</strong><a href={`tel:${order.recipient_phone}`}>{order.recipient_phone}</a><small>{new Date(order.created_at).toLocaleString("ko-KR")}</small></td>
        <td><small className="admin-status-label">주문 상태</small><span className={`admin-order-status ${order.status}`}>{statusLabels[order.status] ?? order.status}</span><div className="admin-order-quick">{order.status === "paid" && <button disabled={rowPending || !canOperate(order, "preparing")} onClick={() => void quickStatus(order, "preparing")}>{working[order.id] === "changing" ? "변경 중…" : "상품준비중으로 변경"}</button>}{order.status === "preparing" && <button disabled={rowPending || !shipment?.tracking_number || !canOperate(order, "shipped")} onClick={() => void quickStatus(order, "shipped")}>{working[order.id] === "changing" ? "변경 중…" : "배송중으로 변경"}</button>}{order.status === "shipped" && <button disabled={rowPending || !canOperate(order, "delivered")} onClick={() => void quickStatus(order, "delivered")}>{working[order.id] === "changing" ? "변경 중…" : "배송완료로 변경"}</button>}</div></td>
        <td><span className="admin-order-items-summary">{itemSummary(order)}</span>{order.memo && <small>고객: {order.memo}</small>}{order.internal_note && <small className="internal">내부: {order.internal_note}</small>}<div className="admin-order-flags">{new Date(order.created_at).toDateString() === new Date().toDateString() && <em>오늘 주문</em>}{new Date(order.created_at).toDateString() === new Date().toDateString() && ["paid", "preparing"].includes(order.status) && <em>오늘 출고</em>}{urgent && <em className="warning">송장 미입력</em>}{age > 172800000 && !["shipped", "delivered", "cancelled", "refunded"].includes(order.status) && <em className="danger delay">배송 지연</em>}{order.status === "return_requested" && <em className="danger">취소 요청</em>}{order.status === "refunded" && <em className="danger">환불 진행</em>}</div></td>
        <td><form className={`admin-inline-shipment ${savedId === order.id ? "saved" : ""}`} onSubmit={(event) => { event.preventDefault(); void saveShipment(order); }}><select aria-label={`${order.order_no} 택배사`} value={draft?.carrier ?? "CJ대한통운"} onChange={(event) => updateDraft(order.id, "carrier", event.target.value)}>{carriers.map((carrier) => <option key={carrier}>{carrier}</option>)}</select><input ref={(node) => { trackingRefs.current[order.id] = node; }} aria-label={`${order.order_no} 송장번호`} aria-invalid={Boolean(rowErrors[order.id])} inputMode="numeric" placeholder="송장번호" value={draft?.trackingNumber ?? ""} onChange={(event) => updateDraft(order.id, "trackingNumber", event.target.value)} /><button type="submit" disabled={rowPending || !hasApprovedPayment(paymentOf(order))}>{working[order.id] === "saving" ? "저장 중…" : "저장"}</button>{buildTrackingUrl(draft?.carrier, draft?.trackingNumber) && <a target="_blank" rel="noreferrer" href={buildTrackingUrl(draft?.carrier, draft?.trackingNumber) ?? "#"}>배송조회</a>}{rowErrors[order.id] && <small className="admin-row-error" role="alert">{rowErrors[order.id]}</small>}{savedId === order.id && <small className="admin-row-saved">저장 완료 · 다음 송장번호로 이동합니다.</small>}</form></td>
        <td><strong>{formatPrice(order.total_amount)}</strong><small>{paymentLabel(order)}</small></td>
        <td><div className="admin-order-row-actions">
          <button className="admin-action-primary" onClick={() => setSelectedOrder(order)}>상세</button>
          <button type="button" className={archivedView ? "admin-action-primary" : "admin-order-archive-button"} disabled={Boolean(working[order.id] || bulkPending || listPending)} onClick={() => void changeArchive(order)}>{working[order.id] === "deleting" ? "삭제 중…" : working[order.id] === "restoring" ? "복구 중…" : archivedView ? "복구" : "삭제"}</button>
        </div></td>
      </tr>; })}
      {!orders.length && !listPending && <tr><td colSpan={7} className="admin-order-empty">조건에 맞는 주문이 없습니다.<small>검색어나 필터를 변경해주세요.</small></td></tr>}
    </tbody></table></div><nav className="admin-pagination" aria-label="주문 페이지"><small>총 {pagination.total}건 · {pageStart}~{pageEnd}</small><button disabled={pagination.page <= 1} onClick={() => updateParams({ page: String(pagination.page - 1) })}>이전</button><span>{pagination.page} / {pagination.pageCount}</span><button disabled={pagination.page >= pagination.pageCount} onClick={() => updateParams({ page: String(pagination.page + 1) })}>다음</button></nav></section>
    {selectedOrder && <OrderDetailModal order={selectedOrder} onClose={() => { setSelectedOrder(null); void loadOrders(); }} onSaved={async () => { setSelectedOrder(null); await loadOrders(); }} />}
    {toast && <AdminToast tone={toast.tone} onClose={() => setToast(null)}>{toast.text}</AdminToast>}
  </>;
}

function OrderDetailModal({ order, onClose, onSaved }: { order: AdminOrder; onClose: () => void; onSaved: () => Promise<void> }) {
  const shipment = shipmentOf(order); const payment = paymentOf(order);
  const [status, setStatus] = useState(order.status); const [carrier, setCarrier] = useState(shipment?.carrier || "CJ대한통운"); const [trackingNumber, setTrackingNumber] = useState(shipment?.tracking_number || ""); const [internalNote, setInternalNote] = useState(order.internal_note || ""); const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const [refunding, setRefunding] = useState(false);
  const [refundReview, setRefundReview] = useState(false);
  const refundKey = useRef<string | null>(null);
  const refundInFlight = useRef(false);
  const refundBlocked = refundReview || Boolean(refundBlockCode(order.refunds ?? []));
  const refund = async () => {
    if (refundInFlight.current || refunding || refundBlocked || order.security_version !== 2 || order.status !== "paid" || !hasApprovedPayment(payment)) return;
    if (!window.confirm("정말 환불하시겠습니까?")) return;
    refundInFlight.current = true;
    setRefunding(true);
    setMessage("");
    try {
      const idempotencyKey = refundKey.current ??= globalThis.crypto.randomUUID();
      const response = await fetch("/api/payments/toss/refund", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": idempotencyKey
        },
        body: JSON.stringify({
          orderId: order.id,
          amount: Number(payment?.amount),
          idempotencyKey
        })
      });
      const result = await response.json();
      const outcome = classifyRefundResponse(response.status, result);
      if (outcome === "review") {
        setRefundReview(true);
        setMessage("환불 상태 확인 중입니다. 처리 결과가 확인될 때까지 다시 요청하지 마세요.");
        return;
      }
      if (outcome !== "success") {
        if (response.status >= 500 || response.status === 200 || result?.code === "REFUND_ALREADY_REFUNDED") setRefundReview(true);
        setMessage(result?.message ?? "환불 요청에 실패했습니다. 처리 상태를 확인해주세요.");
        return;
      }
      setRefundReview(true);
      setMessage("환불완료");
      await onSaved();
    } catch {
      setRefundReview(true);
      setMessage("환불 상태 확인이 필요합니다. 결과 확인 전 다시 요청하지 마세요.");
    } finally {
      refundInFlight.current = false;
      setRefunding(false);
    }
  };
  const save = async () => { if (saving) return; if (!isOperationOrderStatus(order.status) || !isOperationOrderStatus(status) || !canAdminChangeOrderStatus(order.status, status as OperationOrderStatus, payment)) { setMessage("허용되지 않는 주문 상태 변경입니다."); return; } if (trackingNumber.trim() && !isValidTrackingNumber(trackingNumber.trim())) { setMessage(TRACKING_NUMBER_MESSAGE); return; } setSaving(true); try { const response = await fetch(`/api/admin/orders/${order.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status, carrier, trackingNumber, internalNote }) }); const result = await response.json(); if (!response.ok) { setMessage(result.message ?? "주문 정보를 저장하지 못했습니다."); return; } await onSaved(); } catch { setMessage("네트워크 오류로 저장하지 못했습니다. 입력값은 유지됩니다."); } finally { setSaving(false); } };
  return <div className="modal-backdrop"><section className="admin-modal admin-order-modal" role="dialog" aria-modal="true" aria-labelledby="order-detail-title"><header className="admin-order-cs-head"><div><span>ORDER</span><h2 id="order-detail-title">{order.order_no}</h2></div><strong>{order.recipient_name}</strong><a href={`tel:${order.recipient_phone}`}>{order.recipient_phone}</a><a className="admin-tracking-link" href={`/admin/cs?order=${order.order_no}`}>CS 조회·접수</a><span className={`admin-order-status ${order.status}`}>{statusLabels[order.status]}</span><b>{shipment?.tracking_number || "송장 미입력"}</b><button onClick={onClose} aria-label="주문 상세 닫기">×</button></header><div className="admin-order-modal-body">
    <section className="admin-order-card"><header><span>RECIPIENT</span><h3>배송·고객 정보</h3></header><dl className="admin-order-detail-grid"><div><dt>수령인</dt><dd>{order.recipient_name}</dd></div><div><dt>연락처</dt><dd>{order.recipient_phone}</dd></div><div className="wide"><dt>주소</dt><dd>({order.postcode || "-"}) {order.address} {order.address_detail}</dd></div><div className="wide"><dt>배송메모·요청사항</dt><dd>{order.memo || "없음"}</dd></div></dl></section>
    <section className="admin-order-card"><header><span>ITEMS & PAYMENT</span><h3>주문상품·결제</h3></header><div className="table-wrap"><table><thead><tr><th>상품</th><th>옵션</th><th>수량</th><th>금액</th></tr></thead><tbody>{(order.order_items ?? []).map((item) => <tr key={item.id}><td>{item.product_name}</td><td>{item.option_name}</td><td>{item.quantity}</td><td>{formatPrice(item.unit_price * item.quantity)}</td></tr>)}</tbody></table></div><div className="admin-order-payment-summary"><span>배송비 포함 결제금액</span><strong>{formatPrice(order.total_amount)}</strong><small>{payment?.method || "결제수단 미확인"} · {payment?.status || "상태 미확인"}</small></div></section>
    <section className="admin-order-card"><header><span>OPERATION</span><h3>배송관리·내부 메모</h3></header><div className="admin-shipping-form"><label>주문상태<select value={status} onChange={(event) => setStatus(event.target.value)}>{statuses.map((item) => <option key={item} value={item} disabled={isOperationOrderStatus(order.status) && !canAdminChangeOrderStatus(order.status, item as OperationOrderStatus, payment)}>{statusLabels[item]}</option>)}</select></label><label>택배사<select value={carrier} onChange={(event) => setCarrier(event.target.value)}>{carriers.map((item) => <option key={item}>{item}</option>)}</select></label><label>송장번호<input value={trackingNumber} onChange={(event) => setTrackingNumber(event.target.value)} /></label><label className="wide">관리자 내부 메모<textarea maxLength={1000} value={internalNote} onChange={(event) => setInternalNote(event.target.value)} placeholder="고객 교환 예정, 재발송 완료, 출고 보류 등" /><small>고객 화면에는 노출되지 않습니다.</small></label></div></section>
    {message && <p className="admin-order-toast" role="status">{message}</p>}
  </div><footer className="admin-order-modal-actions">
    {order.status === "paid" && payment?.status === "paid" && (
      <button className="button danger" disabled={saving || refunding || refundBlocked || !hasApprovedPayment(payment) || order.security_version !== 2} onClick={() => void refund()}>
        {refunding ? "환불 중" : refundBlocked ? "환불 상태 확인 중" : "환불"}
      </button>
    )}
    {order.status === "refunded" && <strong className="admin-order-refunded">환불완료</strong>}
    <button disabled={saving || refunding} onClick={onClose}>취소</button>
    <button className="button teal" disabled={saving || refunding} onClick={() => void save()}>{saving ? "저장 중" : "저장"}</button>
  </footer></section></div>;
}
