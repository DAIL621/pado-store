"use client";

import { FormEvent, useCallback, useRef, useState } from "react";
import Script from "next/script";
import Link from "next/link";
import { useCart, type CartItem } from "@/components/cart/CartProvider";
import { formatPrice } from "@/data/products";
import { calculateShipping } from "@/lib/order/pricing";
import { normalizeDeliveryPhone } from "@/lib/phone/normalize";
import AddressBookModal from "@/components/checkout/AddressBookModal";
import type { CheckoutDeliverySelection, UserAddress } from "@/lib/addresses/types";

type TossPayment = {
  requestPayment: (paymentRequest: {
    method: "CARD";
    amount: { currency: "KRW"; value: number };
    orderId: string;
    orderName: string;
    customerName?: string;
    customerMobilePhone?: string;
    successUrl: string;
    failUrl: string;
  }) => Promise<void>;
};

type TossPaymentsInstance = {
  payment: (params: { customerKey: string }) => TossPayment;
};

declare global {
  interface Window {
    TossPayments?: (clientKey: string) => TossPaymentsInstance;
  }
}

function makeOrderName(items: CartItem[]) {
  if (items.length === 1) return items[0].name;
  return `${items[0].name} 외 ${items.length - 1}건`;
}

function makeCustomerKey() {
  const webCrypto = globalThis.crypto;
  if (webCrypto?.randomUUID) {
    return `PADO_${webCrypto.randomUUID().replaceAll("-", "")}`;
  }
  const values = new Uint32Array(2);
  webCrypto.getRandomValues(values);
  return `PADO_${Date.now()}_${Array.from(values, (value) => value.toString(36)).join("")}`;
}

function getRequiredText(formData: FormData, key: string) {
  return String(formData.get(key) ?? "").trim();
}

function focusField(form: HTMLFormElement, key: string) {
  const field = form.elements.namedItem(key);
  if (field instanceof HTMLElement) field.focus();
}

function paymentErrorMessage(error: unknown) {
  if (!error || typeof error !== "object") return "결제창 연결에 실패했습니다. 잠시 후 다시 시도해주세요.";
  const paymentError = error as { code?: unknown; message?: unknown };
  const message = typeof paymentError.message === "string" ? paymentError.message.trim() : "";
  if (message && message !== "알 수 없는 에러가 발생했습니다.") return message;
  const code = typeof paymentError.code === "string" ? paymentError.code : "UNKNOWN_PAYMENT_ERROR";
  return `결제창 연결에 실패했습니다. (${code})`;
}

export default function CheckoutPage() {
  const { selectedItems: items } = useCart();
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [freshFoodPolicyAccepted, setFreshFoodPolicyAccepted] = useState(false);
  const [addressBookOpen, setAddressBookOpen] = useState(false);
  const [selectedAddress, setSelectedAddress] = useState<UserAddress | null>(null);
  const [deliverySelection, setDeliverySelection] = useState<CheckoutDeliverySelection>({ addressId: null, isGift: false });
  const [recipient, setRecipient] = useState({ recipientName: "", recipientPhone: "", postcode: "", address: "", addressDetail: "", memo: "" });
  const [saveNewAddress, setSaveNewAddress] = useState(false);
  const [newAddressLabel, setNewAddressLabel] = useState("우리집");
  const orderIdempotencyKey = useRef<string | null>(null);
  const subtotal = items.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0);
  const coupangSavings = items.reduce((sum, item) => sum + Math.max(0, (item.coupangPrice ?? item.unitPrice) - item.unitPrice) * item.quantity, 0);
  const regularSubtotal = items.reduce((sum, item) => sum + (item.regularPrice ?? item.unitPrice) * item.quantity, 0);
  const productDiscount = Math.max(0, regularSubtotal - subtotal);
  const shipping = calculateShipping(subtotal);
  const hasFreeShippingBenefit = items.length > 0 && shipping === 0;
  const total = subtotal + shipping;
  const unavailableItems = items.filter((item) => Number.isFinite(Number(item.stock)) && Number(item.stock) <= 0);
  const canPay = items.length > 0 && unavailableItems.length === 0 && freshFoodPolicyAccepted;

  const applyAddress = useCallback((savedAddress: UserAddress) => {
    setSelectedAddress(savedAddress);
    setDeliverySelection((current) => ({ addressId: savedAddress.id, isGift: current.isGift || savedAddress.isGift }));
    setRecipient({
      recipientName: savedAddress.recipient,
      recipientPhone: savedAddress.phone,
      postcode: savedAddress.zipcode,
      address: savedAddress.address,
      addressDetail: savedAddress.detailAddress,
      memo: savedAddress.memo
    });
  }, []);

  const startNewAddress = () => {
    setSelectedAddress(null);
    setDeliverySelection((current) => ({ addressId: null, isGift: current.isGift }));
    setRecipient({ recipientName: "", recipientPhone: "", postcode: "", address: "", addressDetail: "", memo: "" });
    setSaveNewAddress(false);
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!items.length) {
      setMessage("장바구니가 비어 있습니다.");
      return;
    }
    if (unavailableItems.length) {
      setMessage("품절된 상품을 장바구니에서 삭제한 뒤 주문해주세요.");
      return;
    }
    if (!freshFoodPolicyAccepted) {
      setMessage("신선식품 취소·교환·반품 제한 안내를 확인해주세요.");
      return;
    }

    const formData = new FormData(event.currentTarget);
    const recipientName = getRequiredText(formData, "recipientName");
    const recipientPhone = getRequiredText(formData, "recipientPhone");
    const address = getRequiredText(formData, "address");
    const phoneDigits = normalizeDeliveryPhone(recipientPhone);
    const buyerPhone = getRequiredText(formData, "buyerPhone");

    if (!recipientName) {
      setMessage("받는 분 이름을 입력해주세요.");
      focusField(event.currentTarget, "recipientName");
      return;
    }
    if (!phoneDigits) {
      setMessage("연락처 형식을 확인해주세요. 예: 010-1234-5678");
      focusField(event.currentTarget, "recipientPhone");
      return;
    }
    if (buyerPhone && !/^010[0-9]{8}$/.test(normalizeDeliveryPhone(buyerPhone) ?? "")) {
      setMessage("주문 안내를 받을 휴대폰 번호를 확인해주세요.");
      focusField(event.currentTarget, "buyerPhone");
      return;
    }
    if (!address) {
      setMessage("배송지 주소를 입력해주세요.");
      focusField(event.currentTarget, "address");
      return;
    }

    const clientKey = process.env.NEXT_PUBLIC_TOSS_PAYMENTS_CLIENT_KEY;
    if (!clientKey) {
      setMessage("결제 설정이 준비되지 않았습니다. 고객센터로 문의해주세요.");
      return;
    }
    if (!window.TossPayments) {
      setMessage("결제 모듈을 불러오는 중입니다. 잠시 후 다시 시도해주세요.");
      return;
    }

    setSaving(true);
    setMessage("주문을 생성하는 중입니다...");

    try {
      let effectiveSelection = deliverySelection;
      if (!deliverySelection.addressId && saveNewAddress) {
        const addressResponse = await fetch("/api/address", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ label: newAddressLabel, recipient: recipientName, phone: phoneDigits, zipcode: getRequiredText(formData, "postcode"), address, detailAddress: getRequiredText(formData, "addressDetail"), memo: getRequiredText(formData, "memo"), isDefault: false, isGift: deliverySelection.isGift })
        });
        const addressResult = await addressResponse.json();
        if (!addressResponse.ok) {
          setMessage(addressResult.message ?? "배송지 저장에 실패했습니다.");
          setSaving(false);
          return;
        }
        effectiveSelection = { ...deliverySelection, addressId: addressResult.address.id };
        setDeliverySelection(effectiveSelection);
        setSelectedAddress(addressResult.address);
      }
      const response = await fetch("/api/orders", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": orderIdempotencyKey.current ??= globalThis.crypto.randomUUID()
        },
        body: JSON.stringify({
          idempotencyKey: orderIdempotencyKey.current,
          items,
          recipientName,
          recipientPhone: phoneDigits,
          buyerPhone,
          postcode: getRequiredText(formData, "postcode"),
          address,
          addressDetail: getRequiredText(formData, "addressDetail"),
          memo: getRequiredText(formData, "memo"),
          deliverySelection: effectiveSelection
        })
      });
      const result = await response.json();

      if (!response.ok) {
        if (response.status >= 400 && response.status < 500) {
          orderIdempotencyKey.current = null;
        }
        setMessage(result.message ?? "주문 생성에 실패했습니다.");
        setSaving(false);
        return;
      }

      setMessage("안전 결제창을 여는 중입니다...");
      const origin = window.location.origin;
      const order = result.order;
      const tossPayments = window.TossPayments(clientKey);
      const payment = tossPayments.payment({ customerKey: makeCustomerKey() });
      const paymentRequest = {
        method: "CARD",
        amount: { currency: "KRW", value: Number(order.total_amount) },
        orderId: order.order_no,
        orderName: makeOrderName(items),
        customerName: recipientName,
        customerMobilePhone: phoneDigits,
        successUrl: `${origin}/payments/toss/success`,
        failUrl: `${origin}/payments/toss/fail`
      } as const;
      await payment.requestPayment(paymentRequest);
    } catch (error) {
      setMessage(paymentErrorMessage(error));
      setSaving(false);
    }
  };

  return (
    <div className="page-wrap">
      <Script src="https://js.tosspayments.com/v2/standard" strategy="afterInteractive" />
      <section className="page-hero compact">
        <div className="shell">
          <span className="eyebrow">CHECKOUT</span>
          <h1>주문서 작성</h1>
        </div>
      </section>

      <form className="shell checkout-layout" onSubmit={submit}>
        <section className="checkout-form">
          <div className="checkout-recipient-head"><h2>받는 분 정보</h2><div className="checkout-address-actions"><button type="button" onClick={() => setAddressBookOpen(true)}>저장된 배송지</button><button type="button" onClick={startNewAddress}>새 배송지 입력</button></div></div>
          <p className="checkout-helper">오후 1시 이전 결제 완료 주문은 산지에서 당일 출고를 준비합니다.</p>
          {!items.length && (
            <div className="checkout-empty-note" role="status">
              <strong>장바구니가 비어 있습니다</strong>
              <span>상품을 먼저 담으면 주문서와 결제를 이어서 진행할 수 있어요.</span>
              <Link href="/products">상품 보러 가기</Link>
            </div>
          )}
          {!!unavailableItems.length && (
            <div className="checkout-empty-note" role="status">
              <strong>품절된 상품이 포함되어 있습니다</strong>
              <span>장바구니에서 품절 상품을 삭제하면 결제를 진행할 수 있습니다.</span>
              <Link href="/cart">장바구니에서 확인하기</Link>
            </div>
          )}
          {message && <p className="form-message" role="status" aria-live="polite">{message}</p>}
          <label>이름<input name="recipientName" required placeholder="홍길동" autoComplete="name" value={recipient.recipientName} onChange={(event) => setRecipient({ ...recipient, recipientName: event.target.value })} /></label>
          <label>연락처<input type="tel" name="recipientPhone" required placeholder="010-0000-0000" autoComplete="tel" inputMode="tel" value={recipient.recipientPhone} onChange={(event) => setRecipient({ ...recipient, recipientPhone: event.target.value })} /></label>
          <label>우편번호<input name="postcode" placeholder="00000" autoComplete="postal-code" inputMode="numeric" value={recipient.postcode} onChange={(event) => setRecipient({ ...recipient, postcode: event.target.value })} /></label>
          <label>주소<input name="address" required placeholder="배송지 주소" autoComplete="street-address" value={recipient.address} onChange={(event) => setRecipient({ ...recipient, address: event.target.value })} /></label>
          <label>상세주소<input name="addressDetail" placeholder="동/호수 등" autoComplete="address-line2" value={recipient.addressDetail} onChange={(event) => setRecipient({ ...recipient, addressDetail: event.target.value })} /></label>
          <label>배송 메모<textarea name="memo" rows={3} placeholder="부재 시 문 앞에 놓아주세요." value={recipient.memo} onChange={(event) => setRecipient({ ...recipient, memo: event.target.value })} /></label>
          {!selectedAddress && <div className="checkout-save-address"><label><input type="checkbox" checked={saveNewAddress} onChange={(event) => setSaveNewAddress(event.target.checked)} /> 배송지 목록에 저장</label>{saveNewAddress && <label>배송지 이름<input value={newAddressLabel} maxLength={40} required onChange={(event) => setNewAddressLabel(event.target.value)} placeholder="우리집, 회사 등" /></label>}</div>}
          <label>주문 안내를 받을 주문자 휴대폰 번호 (선택)<input type="tel" name="buyerPhone" inputMode="tel" placeholder="010-0000-0000" maxLength={20} aria-describedby="buyer-phone-help" /></label>
          <p id="buyer-phone-help" className="checkout-helper">주문자 본인 번호를 입력하면 결제 완료 안내를 알림톡으로 보내드립니다. 알림톡 전송이 실패하면 문자로 안내합니다.</p>
          <div className="checkout-delivery-note">
            <strong>배송 전 확인</strong>
            <span>냉장 상품은 수령 가능한 주소와 연락처를 꼭 확인해주세요.</span>
          </div>
        </section>

        <aside className="order-summary">
          <h2>주문 상품</h2>
          {items.length ? (
            items.map((item) => (
              <div key={`${item.productSlug}-${item.optionId}`}>
                <span>{item.name} × {item.quantity}{item.bundleApplied && <small> · 묶음 할인 적용 (쿠팡 2kg 단가 환산)</small>}</span>
                <b>{formatPrice(item.unitPrice * item.quantity)}</b>
              </div>
            ))
          ) : (
            <div className="checkout-empty-items">
              <span>담긴 상품 없음</span>
              <Link href="/products">상품 선택하기</Link>
            </div>
          )}
          <div className="checkout-selected-address">
            <span>받는 분</span>
            {recipient.recipientName || recipient.address ? (
              <>
                <strong>{selectedAddress ? `${deliverySelection.isGift ? "🎁" : "🏠"} ${selectedAddress.label}` : "새 배송지"}</strong>
                <b>{recipient.recipientName || "받는 분 입력 중"}</b>
                <p>{recipient.address || "주소 입력 중"}</p>
                {deliverySelection.isGift && <em>선물 배송</em>}
              </>
            ) : <><strong>배송지를 입력해주세요</strong><p>저장된 배송지를 선택하거나 새 배송지를 입력해주세요.</p></>}
          </div>
          <div><span>상품 정상가 합계</span><b>{formatPrice(regularSubtotal)}</b></div>
          <div className="summary-discount"><span>상품 할인</span><b>-{formatPrice(productDiscount)}</b></div>
          {coupangSavings > 0 && (
            <div className="summary-coupang-saving checkout-saving-card">
              <span>쿠팡 판매가 대비 구매 혜택</span>
              <strong>{formatPrice(coupangSavings)}</strong>
              <small>결제 예정 금액에 이미 반영되어 있습니다.</small>
            </div>
          )}
          <div><span>배송비</span><b>{formatPrice(shipping)}</b></div>
          <div className="summary-discount"><span>무료배송 혜택</span><b>{hasFreeShippingBenefit ? "적용" : "-"}</b></div>
          <div className="summary-total"><span>총 결제 금액</span><strong>{formatPrice(total)}</strong></div>
          <div className="checkout-trust-list" aria-label="결제 전 확인 사항">
            <span>안전결제</span>
            <span>냉장배송</span>
            <span>산지출고</span>
          </div>
          <div className="fresh-food-policy checkout-policy">
            <strong>신선식품 주문 전 확인해주세요</strong>
            <p>일반적인 청약철회는 상품 수령 후 7일 이내가 원칙입니다. 신선식품은 시간 경과에 따른 가치 감소 등 법령상 사유가 있는 경우 청약철회가 제한될 수 있습니다. 상품 하자·오배송 등은 별도 기준으로 처리합니다.</p>
            <p><Link href="/support#delivery" className="text-link">배송기간 및 교환·환불 정책 자세히 보기 →</Link></p>
            <label><input type="checkbox" checked={freshFoodPolicyAccepted} onChange={(event) => setFreshFoodPolicyAccepted(event.target.checked)} /> 신선식품의 취소·교환·반품 제한 안내를 확인했습니다.</label>
          </div>
          <button type="submit" className="button teal full" disabled={saving || !canPay}>{!items.length ? "상품을 먼저 담아주세요" : unavailableItems.length ? "품절 상품을 삭제해주세요" : saving ? "처리 중..." : "안전하게 결제하기"}</button>
          <p>결제는 Toss Payments 안전 결제창에서 진행됩니다.</p>
        </aside>
      </form>
      <AddressBookModal
        open={addressBookOpen}
        selectedId={deliverySelection.addressId}
        gift={deliverySelection.isGift}
        onGiftChange={(isGift) => setDeliverySelection((current) => ({ ...current, isGift }))}
        onClose={() => setAddressBookOpen(false)}
        onSelect={applyAddress}
        onDefaultLoaded={applyAddress}
      />
    </div>
  );
}
