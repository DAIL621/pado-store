import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/api/request";
import { requireAdminApi } from "@/lib/auth/admin-api";
import { requireTrustedOrigin } from "@/lib/security/origin";
import { enforceRateLimit } from "@/lib/security/rate-limit";
import { createAdminClient } from "@/lib/supabase/admin";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const origin = requireTrustedOrigin(request);
  if (!origin.ok) return origin.response;
  const admin = await requireAdminApi();
  if (!admin.ok) return admin.response;

  const { id } = await params;
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) {
    return NextResponse.json({ ok: false, message: "주문번호를 확인해 주세요." }, { status: 400 });
  }
  const limit = await enforceRateLimit(request, "adminOrderWrite", { userId: admin.session.user.id, resourceId: id });
  if (!limit.ok) return limit.response;
  const parsed = await readJsonBody(request);
  if (!parsed.ok) return parsed.response;
  const { archived } = parsed.body;
  if (typeof archived !== "boolean") {
    return NextResponse.json({ ok: false, message: "삭제 또는 복구를 선택해 주세요." }, { status: 400 });
  }

  const { data, error } = await createAdminClient().rpc("pado_set_order_archive", {
    p_order_id: id, p_archived: archived, p_admin_id: admin.session.user.id
  });
  if (error) return NextResponse.json({ ok: false, message: "주문 목록을 변경하지 못했습니다." }, { status: 500 });
  if (!data) return NextResponse.json({ ok: false, message: "주문을 찾을 수 없습니다." }, { status: 404 });
  return NextResponse.json({ ok: true });
}
