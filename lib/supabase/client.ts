import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

if (!url || !anonKey) {
  throw new Error(
    "NEXT_PUBLIC_SUPABASE_URL 또는 NEXT_PUBLIC_SUPABASE_ANON_KEY가 없습니다. .env.local을 확인하세요.",
  );
}

// 메일 링크 주소의 토큰은 자동으로 읽지 않음. 계정이 바뀌기 전에 이 기기 익명 기록을 옮겨야 해서 lib/session.ts finishLink가 처리
export const supabase = createClient(url, anonKey, { auth: { detectSessionInUrl: false } });
