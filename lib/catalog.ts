// 시행 목록(Supabase trials + athletes.level)을 읽습니다. 서버에서만 부릅니다.
// 결과는 1시간 동안 캐시합니다. 데이터는 업로드할 때만 바뀝니다.

import { cacheLife } from "next/cache";
import type { TrialRow } from "./levels";
import type { MotionType } from "./trial";

export type { TrialRow };


export type Catalog = { ok: true; rows: TrialRow[] } | { ok: false; reason: string };

type Raw = {
  id: string;
  athlete_id: string;
  motion_type: MotionType;
  handedness: string | null;
  result_mph: number | null;
  has_force: boolean;
  frame_count: number;
  athletes: { level: string | null } | null;
};

const PAGE = 1000; // Supabase 기본 최대 행 수

export async function getCatalog(): Promise<Catalog> {
  "use cache";
  cacheLife("hours");
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return { ok: false, reason: "데이터베이스 연결 정보가 없습니다." };
  const select = "id,athlete_id,motion_type,handedness,result_mph,has_force,frame_count,athletes(level)";
  const seen = new Map<string, TrialRow>();
  try {
    for (let offset = 0; offset < 10 * PAGE; offset += PAGE) {
      const res = await fetch(
        `${url}/rest/v1/trials?select=${select}&order=id.asc&limit=${PAGE}&offset=${offset}`,
        { headers: { apikey: key, Authorization: `Bearer ${key}` } },
      );
      if (!res.ok) return { ok: false, reason: `목록 요청 실패 (HTTP ${res.status})` };
      const page = (await res.json()) as Raw[];
      for (const r of page) {
        seen.set(r.id, {
          id: r.id,
          athlete: r.athlete_id,
          motion: r.motion_type,
          hand: r.handedness === "L" || r.handedness === "R" ? r.handedness : null,
          mph: r.result_mph,
          level: r.athletes?.level ?? null,
          force: r.has_force,
          frames: r.frame_count,
        });
      }
      if (page.length < PAGE) break;
    }
  } catch (e) {
    return { ok: false, reason: `목록을 읽지 못했습니다. ${(e as Error).message}` };
  }
  return { ok: true, rows: [...seen.values()] };
}

