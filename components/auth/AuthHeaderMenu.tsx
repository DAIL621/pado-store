"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import type { User } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/client";
import { KakaoLoginButton } from "@/components/auth/KakaoLoginButton";

function UserIcon() {
  return (
    <svg className="login-profile-icon" viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="8" r="3.4" />
      <path d="M5.8 19.2c1.1-3.1 3.2-4.7 6.2-4.7s5.1 1.6 6.2 4.7" />
    </svg>
  );
}

export function AuthHeaderMenu() {
  const pathname = usePathname();
  const loginNext = pathname === "/" ? "/" : "/mypage";
  const [showKakaoSuccess, setShowKakaoSuccess] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const supabase = createClient();

    supabase.auth.getUser().then(({ data }) => {
      setUser(data.user ?? null);
      setLoading(false);
    });

    const {
      data: { subscription }
    } = supabase.auth.onAuthStateChange((_event, session) => {
      setUser(session?.user ?? null);
      setLoading(false);
    });

    return () => subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!user || pathname !== "/") return;
    const url = new URL(window.location.href);
    if (url.searchParams.get("login") !== "kakao-success") return;
    url.searchParams.delete("login");
    window.history.replaceState(null, "", url.pathname + url.search + url.hash);
    setShowKakaoSuccess(true);
  }, [pathname, user]);

  useEffect(() => {
    if (!showKakaoSuccess) return;
    const timeout = window.setTimeout(() => setShowKakaoSuccess(false), 4000);
    return () => window.clearTimeout(timeout);
  }, [showKakaoSuccess]);

  if (loading) {
    return <span className="auth-loading">확인중</span>;
  }

  if (!user) {
    return (
      <div className="auth-menu">
        <Link href={`/login?next=${encodeURIComponent(loginNext)}`} className="mini-link" aria-label="로그인 화면 열기">
          로그인
        </Link>
        <KakaoLoginButton nextPath={loginNext} />
      </div>
    );
  }

  return (
    <div className="auth-menu">
      {showKakaoSuccess && pathname === "/" && (
        <div role="status" style={{
          position: "fixed", top: 92, left: "50%", transform: "translateX(-50%)",
          zIndex: 100, padding: "12px 18px", borderRadius: 12, whiteSpace: "nowrap",
          background: "#103b49", color: "#fff", boxShadow: "0 4px 16px #0003"
        }}>
          카카오 로그인이 완료됐어요
        </div>
      )}
      <span className="user-email">{user.email ?? "파도스토리 고객"}</span>
      <Link href="/mypage" className="mini-link profile-mini-link" aria-label="마이페이지">
        <UserIcon />
        <span>마이페이지</span>
      </Link>
      <form action="/auth/logout" method="post">
        <button type="submit" className="mini-link logout-button">로그아웃</button>
      </form>
    </div>
  );
}
