import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

if (!url || !anonKey) {
  throw new Error(
    "NEXT_PUBLIC_SUPABASE_URL 또는 NEXT_PUBLIC_SUPABASE_ANON_KEY가 없습니다. .env.local을 확인하세요.",
  );
}

// flowType pkce: 메일 요청 때 이 브라우저 저장소에 code verifier를 남기고, 돌아온 주소의 code는 그 verifier로만 세션 교환
// → 다른 기기 · 다른 사람이 요청한 링크나 주소 조각 토큰으로는 이 기기 계정이 바뀌지 않음
// 메일 링크 주소는 자동으로 읽지 않음(detectSessionInUrl false). 합치기 전 사용자 확인 · 순서가 필요해 lib/session.ts finishLink가 처리
export const supabase = createClient(url, anonKey, { auth: { detectSessionInUrl: false, flowType: "pkce" } });
