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
  const searchDialog = useRef<HTMLDialogElement>(null);
  const searchFrame = useRef<HTMLDivElement>(null);
  const detailInput = useRef<HTMLInputElement>(null);
  const searchVersion = useRef(0);

  const openAddressSearch = async () => {
    const dialog = searchDialog.current;
    const frame = searchFrame.current;
    if (!dialog || !frame || dialog.open) return;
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

  const edit = (address: UserAddress) => {
    setEditingId(address.id);
    setForm({ label: address.label, recipient: address.recipient, phone: address.phone, zipcode: address.zipcode, address: address.address, detailAddress: address.detailAddress, memo: address.memo, isDefault: address.isDefault, isGift: address.isGift });
    setOpen(true);
  };
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const response = await fetch(editingId ? `/api/address/${editingId}` : "/api/address", { method: editingId ? "PATCH" : "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(form) });
    const result = await response.json();
    if (!response.ok) return setMessage(result.message ?? "배송지 저장에 실패했습니다.");
    setMessage("배송지를 저장했습니다."); setOpen(false); setEditingId(null); setForm(emptyForm); await load();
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
    <header><div><span className="eyebrow">ADDRESS BOOK</span><h2>배송지 관리</h2><p>자주 받는 배송지를 저장하고 기본배송지를 관리하세요.</p></div><button type="button" className="button teal" onClick={() => { setEditingId(null); setForm(emptyForm); setOpen(true); }}>+ 배송지 추가</button></header>
    {message && <p className="address-message" role="status">{message}</p>}
    {!addresses.length && !open && <div className="address-empty mypage-address-empty"><strong>등록된 배송지가 없습니다.</strong><span>첫 배송지를 등록하면<br />주문 시 자동으로 사용됩니다.</span><button type="button" onClick={() => setOpen(true)}>+ 배송지 등록</button></div>}
    {!!addresses.length && <div className="mypage-address-grid">{addresses.map((item) => <article key={item.id}><div><strong>{item.label}</strong>{item.isDefault && <em>기본배송지</em>}</div><b>{item.recipient}</b><span>{item.phone}</span><p>{item.address} {item.detailAddress}</p>{item.memo && <small>배송메모 · {item.memo}</small>}<footer><button type="button" onClick={() => edit(item)}>수정</button><button type="button" onClick={() => void remove(item)}>삭제</button>{!item.isDefault && <button type="button" onClick={() => void makeDefault(item)}>기본배송지로 설정</button>}</footer></article>)}</div>}
    {open && <form className="mypage-address-form" onSubmit={submit}><h3>{editingId ? "배송지 수정" : "새 배송지 추가"}</h3><div className="address-form-grid"><label>배송지 이름<input required value={form.label} onChange={e => setForm({...form,label:e.target.value})}/></label><label>받는 분<input required value={form.recipient} onChange={e => setForm({...form,recipient:e.target.value})}/></label><label>전화번호<input required inputMode="tel" value={form.phone} onChange={e => setForm({...form,phone:e.target.value})}/></label><div className="wide"><button type="button" className="button teal" onClick={() => void openAddressSearch()}>주소 검색</button> <small>도로명, 지번, 건물·아파트 이름으로 찾을 수 있어요.</small></div><label>우편번호<input autoComplete="postal-code" inputMode="numeric" value={form.zipcode} onChange={e => setForm({...form,zipcode:e.target.value})}/></label><label className="wide">주소<input required value={form.address} onChange={e => setForm({...form,address:e.target.value})}/></label><label className="wide">상세주소<input ref={detailInput} placeholder="동·호수 등" value={form.detailAddress} onChange={e => setForm({...form,detailAddress:e.target.value})}/></label><label className="wide">배송메모<textarea value={form.memo} onChange={e => setForm({...form,memo:e.target.value})}/></label></div><div className="address-form-actions address-form-actions-with-default"><label className="address-default-check"><input type="checkbox" checked={form.isDefault} onChange={e => setForm({...form,isDefault:e.target.checked})}/> 기본 배송지로 설정</label><button type="button" onClick={() => setOpen(false)}>취소</button><button type="submit" className="button teal">저장</button></div></form>}
    <dialog ref={searchDialog} aria-labelledby="mypage-address-search-title" onClose={() => searchFrame.current?.replaceChildren()}
      style={{ width: "min(480px, 94vw)", maxHeight: "90dvh", padding: 16, border: "1px solid #d7e2e1", borderRadius: 14 }}>
      <div style={{ display: "flex", gap: 12, alignItems: "center", justifyContent: "space-between" }}>
        <h3 id="mypage-address-search-title">배송지 주소 검색</h3>
        <button type="button" className="button" onClick={() => searchDialog.current?.close()}>닫기</button>
      </div>
      {searchMessage && <p role="status">{searchMessage}</p>}
      <div ref={searchFrame} style={{ height: "min(480px, 62dvh)", marginTop: 12 }} />
    </dialog>
  </section>;
}
