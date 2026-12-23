"use client";

import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import type { AddressFormInput, UserAddress } from "@/lib/addresses/types";

type PostcodeResult = {
  zonecode: string;
  roadAddress: string;
  jibunAddress: string;
  address: string;
  userSelectedType: "R" | "J";
};

type PostcodeConstructor = new (options: {
  oncomplete: (result: PostcodeResult) => void;
  width: string;
  height: string;
}) => { embed: (element: HTMLElement) => void };

let postcodeLoad: Promise<PostcodeConstructor> | undefined;

function loadPostcode(): Promise<PostcodeConstructor> {
  const getPostcode = () => (window as Window & { kakao?: { Postcode?: PostcodeConstructor } }).kakao?.Postcode;
  const available = getPostcode();
  if (available) return Promise.resolve(available);

  postcodeLoad ??= new Promise<PostcodeConstructor>((resolve, reject) => {
    const script = document.createElement("script");
    const fail = () => {
      window.clearTimeout(timeout);
      script.remove();
      reject(new Error("Postcode service unavailable"));
    };
    const timeout = window.setTimeout(fail, 10000);

    script.src = "https://t1.kakaocdn.net/mapjsapi/bundle/postcode/prod/postcode.v2.js";
    script.async = true;
    script.onerror = fail;
    script.onload = () => {
      window.clearTimeout(timeout);
      const Postcode = getPostcode();
      if (Postcode) resolve(Postcode);
      else fail();
    };
    document.head.appendChild(script);
  }).catch(error => {
    postcodeLoad = undefined;
    throw error;
  });

  return postcodeLoad;
}

const emptyForm: AddressFormInput = { label: "", recipient: "", phone: "", zipcode: "", address: "", detailAddress: "", memo: "", isDefault: false, isGift: false };

export default function AddressManager() {
  const [addresses, setAddresses] = useState<UserAddress[]>([]);
  const [form, setForm] = useState<AddressFormInput>(emptyForm);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState("");
  const [searchMessage, setSearchMessage] = useState("");
  const formDialog = useRef<HTMLDialogElement>(null);
  const [formMessage, setFormMessage] = useState("");
  const searchDialog = useRef<HTMLDialogElement>(null);
  const searchFrame = useRef<HTMLDivElement>(null);
  const detailInput = useRef<HTMLInputElement>(null);
  const searchVersion = useRef(0);

  const searchStartedFromAdd = useRef(false);
  const openAddressSearch = async (fromAdd = false) => {
    const dialog = searchDialog.current;
    const frame = searchFrame.current;
    if (!dialog || !frame || dialog.open) return;
    searchStartedFromAdd.current = fromAdd;
    const version = ++searchVersion.current;
    frame.replaceChildren();
    setSearchMessage("주소 검색을 불러오는 중입니다.");
    dialog.showModal();

    try {
      const Postcode = await loadPostcode();
      if (!dialog.open || version !== searchVersion.current) return;
      new Postcode({
        width: "100%",
        height: "100%",
        oncomplete: (result) => {
          if (!dialog.open || version !== searchVersion.current) return;
          const address = (result.userSelectedType === "R" ? result.roadAddress : result.jibunAddress) || result.address;
          if (!address || !/^\d{5}$/.test(result.zonecode)) {
            setSearchMessage("선택한 주소를 확인할 수 없습니다. 다른 주소를 선택하거나 직접 입력해 주세요.");
            return;
          }
          setForm(current => ({
            ...current,
            zipcode: result.zonecode,
            address,
            detailAddress: current.address === address ? current.detailAddress : ""
          }));
          dialog.close();
          detailInput.current?.focus();
        }
      }).embed(frame);
      setSearchMessage("");
    } catch {
      if (dialog.open && version === searchVersion.current) {
        setSearchMessage("주소 검색을 불러오지 못했습니다. 창을 닫고 다시 시도하거나 주소를 직접 입력해 주세요.");
      }
    }
  };

  const load = useCallback(async () => {
    const response = await fetch("/api/address", { cache: "no-store" });
    const result = await response.json();
    if (!response.ok) return setMessage(result.message ?? "배송지를 불러오지 못했습니다.");
    setAddresses(result.addresses ?? []);
  }, []);
  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    if (!open || !window.visualViewport) return;
    const viewport = window.visualViewport;
    const update = () => {
      for (const dialog of [formDialog.current, searchDialog.current]) {
        dialog?.style.setProperty("--address-viewport-height", `${viewport.height}px`);
        dialog?.style.setProperty("--address-viewport-top", `${viewport.offsetTop}px`);
      }
    };
    update();
    viewport.addEventListener("resize", update);
    viewport.addEventListener("scroll", update);
    return () => {
      viewport.removeEventListener("resize", update);
      viewport.removeEventListener("scroll", update);
    };
  }, [open]);

  const showForm = () => {
    setFormMessage("");
    formDialog.current?.showModal();
    setOpen(true);
  };

  const add = () => {
    setEditingId(null);
    setForm(emptyForm);
    showForm();
    void openAddressSearch(true);
  };

  const edit = (address: UserAddress) => {
    setEditingId(address.id);
    setForm({ label: address.label, recipient: address.recipient, phone: address.phone, zipcode: address.zipcode, address: address.address, detailAddress: address.detailAddress, memo: address.memo, isDefault: address.isDefault, isGift: address.isGift });
    showForm();
  };
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const response = await fetch(editingId ? `/api/address/${editingId}` : "/api/address", { method: editingId ? "PATCH" : "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(form) });
    const result = await response.json();
    if (!response.ok) return setFormMessage(result.message ?? "배송지 저장에 실패했습니다.");
    setMessage("배송지를 저장했습니다."); formDialog.current?.close(); setEditingId(null); setForm(emptyForm); await load();
  };
  const remove = async (address: UserAddress) => {
    const warning = address.isDefault && addresses.length === 1 ? "마지막 배송지입니다. 삭제하시겠습니까?" : `'${address.label}' 배송지를 삭제하시겠습니까?`;
    if (!window.confirm(warning)) return;
    const response = await fetch(`/api/address/${address.id}`, { method: "DELETE" });
    const result = await response.json();
    if (!response.ok) return setMessage(result.message ?? "배송지 삭제에 실패했습니다.");
    setMessage("배송지를 삭제했습니다."); await load();
  };
  const makeDefault = async (address: UserAddress) => {
    const response = await fetch(`/api/address/${address.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ label: address.label, recipient: address.recipient, phone: address.phone, zipcode: address.zipcode, address: address.address, detailAddress: address.detailAddress, memo: address.memo, isDefault: true, isGift: address.isGift }) });
    const result = await response.json();
    if (!response.ok) return setMessage(result.message ?? "기본배송지 변경에 실패했습니다.");
    setMessage("기본배송지를 변경했습니다."); await load();
  };

  return <section className="mypage-addresses" id="addresses">
    <header><div><span className="eyebrow">ADDRESS BOOK</span><h2>배송지 관리</h2><p>자주 받는 배송지를 저장하고 기본배송지를 관리하세요.</p></div><button type="button" className="button teal" onClick={add}>+ 배송지 추가</button></header>
    {message && <p className="address-message" role="status">{message}</p>}
    {!addresses.length && !open && <div className="address-empty mypage-address-empty"><strong>등록된 배송지가 없습니다.</strong><span>첫 배송지를 등록하면<br />주문 시 자동으로 사용됩니다.</span><button type="button" onClick={add}>+ 배송지 등록</button></div>}
    {!!addresses.length && <div className="mypage-address-grid">{addresses.map((item) => <article key={item.id}><div><strong>{item.label}</strong>{item.isDefault && <em>기본배송지</em>}</div><b>{item.recipient}</b><span>{item.phone}</span><p>{item.address} {item.detailAddress}</p>{item.memo && <small>배송메모 · {item.memo}</small>}<footer><button type="button" onClick={() => edit(item)}>수정</button><button type="button" onClick={() => void remove(item)}>삭제</button>{!item.isDefault && <button type="button" onClick={() => void makeDefault(item)}>기본배송지로 설정</button>}</footer></article>)}</div>}
    <dialog ref={formDialog} className="pado-address-dialog" aria-labelledby="mypage-address-form-title"
      onClose={() => { if (!formDialog.current?.open) setOpen(false); }}>
      <form className="pado-address-editor" onSubmit={submit}>
        <h3 id="mypage-address-form-title" tabIndex={-1} autoFocus>{editingId ? "배송지 수정" : "새 배송지 추가"}</h3>
        <div className="pado-address-fields">
          <button type="button" className="button teal address-wide" onClick={() => void openAddressSearch()}>주소 검색</button>
          <label>우편번호<input autoComplete="postal-code" inputMode="numeric" value={form.zipcode} onChange={e => setForm({...form,zipcode:e.target.value})}/></label>
          <label>배송지 이름<input required placeholder="예: 우리집" value={form.label} onChange={e => setForm({...form,label:e.target.value})}/></label>
          <label className="address-wide">주소<input required autoComplete="address-line1" value={form.address} onChange={e => setForm({...form,address:e.target.value})}/></label>
          <label className="address-wide">상세주소<input ref={detailInput} autoComplete="address-line2" placeholder="동·호수 등" value={form.detailAddress} onChange={e => setForm({...form,detailAddress:e.target.value})}/></label>
          <label>받는 분<input required autoComplete="shipping name" value={form.recipient} onChange={e => setForm({...form,recipient:e.target.value})}/></label>
          <label>전화번호<input required type="tel" autoComplete="shipping tel" value={form.phone} onChange={e => setForm({...form,phone:e.target.value})}/></label>
          <details className="address-wide" open={form.memo ? true : undefined}>
            <summary>배송메모 (선택)</summary>
            <label><textarea aria-label="배송메모" rows={2} value={form.memo} onChange={e => setForm({...form,memo:e.target.value})}/></label>
          </details>
          <label className="address-wide pado-address-default"><input type="checkbox" checked={form.isDefault} onChange={e => setForm({...form,isDefault:e.target.checked})}/> 기본 배송지로 설정</label>
        </div>
        {formMessage && <p role="alert">{formMessage}</p>}
        <div className="pado-address-actions">
          <button type="button" className="button" onClick={() => formDialog.current?.close()}>취소</button>
          <button type="submit" className="button teal">저장</button>
        </div>
      </form>
    </dialog>
    <dialog ref={searchDialog} className="pado-address-dialog" aria-labelledby="mypage-address-search-title"
      onClose={() => { if (!searchDialog.current?.open) searchFrame.current?.replaceChildren(); }}>
      <div style={{ display: "flex", gap: 12, alignItems: "center", justifyContent: "space-between" }}>
        <h3 id="mypage-address-search-title">배송지 주소 검색</h3>
        <div className="pado-address-search-actions">
          <button type="button" className="button" onClick={() => searchDialog.current?.close()}>직접 입력</button>
          <button type="button" className="button" onClick={() => {
            searchDialog.current?.close();
            if (searchStartedFromAdd.current) formDialog.current?.close();
          }}>닫기</button>
        </div>
      </div>
      {searchMessage && <p role="status">{searchMessage}</p>}
      <div ref={searchFrame} className="pado-address-search-frame" />
    </dialog>
    <style jsx>{`
      .pado-address-dialog {
        box-sizing: border-box;
        width: min(480px, calc(100% - 24px));
        max-height: min(90dvh, calc(var(--address-viewport-height, 100dvh) - 16px));
        padding: 12px;
        border: 1px solid #d7e2e1;
        border-radius: 14px;
        background: white;
        color: inherit;
        overscroll-behavior: contain;
      }
      .pado-address-dialog::backdrop { background: rgb(13 37 43 / 42%); }
      .pado-address-editor {
        display: flex;
        flex-direction: column;
        gap: 10px;
        max-height: min(calc(90dvh - 26px), calc(var(--address-viewport-height, 100dvh) - 42px));
      }
      h3, .pado-address-editor p { margin: 0; }
      .pado-address-fields {
        min-height: 0;
        overflow-y: auto;
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 8px;
      }
      .address-wide { grid-column: 1 / -1; }
      label { display: grid; gap: 3px; font-size: 14px; }
      input:not([type="checkbox"]), textarea {
        box-sizing: border-box;
        width: 100%;
        min-height: 44px;
        padding: 6px 8px;
        border: 1px solid #d7e2e1;
        border-radius: 8px;
        font: inherit;
        font-size: 16px;
      }
      .pado-address-default { display: flex; align-items: center; min-height: 34px; }
      .pado-address-actions { display: flex; justify-content: flex-end; gap: 8px; }
      button { min-height: 44px; }
      .pado-address-search-actions { display: flex; gap: 6px; flex-shrink: 0; }
      .pado-address-search-actions > button { padding-inline: 10px; white-space: nowrap; }
      .pado-address-search-frame {
        height: min(480px, max(180px, calc(var(--address-viewport-height, 100dvh) - 120px)));
        margin-top: 8px;
      }
      @media (max-width: 600px) {
        .pado-address-dialog {
          inset: calc(var(--address-viewport-top, 0px) + 8px) 0 auto;
          margin: 0 auto;
        }
        .pado-address-actions > button { flex: 1; }
      }
    `}</style>
  </section>;
}
