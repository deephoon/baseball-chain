"use client";

// 메일 링크가 Site URL(/)로 돌아온 경우(Redirect URL 허용 목록에 /analyze가 없을 때 Supabase 기본 동작) 처리
// 주소의 code · 오류를 그대로 /analyze로 넘김. 교환 · 확인은 그 화면의 AccountLink(lib/session.ts finishLink)가 함
// 다른 화면의 ?code는 건드리지 않음(/에서만)

import { useEffect } from "react";

export default function LinkReturn() {
  useEffect(() => {
    const { pathname, search, hash } = window.location;
    if (pathname !== "/") return;
    const q = new URLSearchParams(search);
    const h = new URLSearchParams(hash.replace(/^#/, ""));
    if (!q.has("code") && !q.has("error_code") && !h.has("error_code") && !h.has("access_token")) return;
    window.location.replace(`/analyze${search}${hash || "#records"}`);
  }, []);
  return null;
}
