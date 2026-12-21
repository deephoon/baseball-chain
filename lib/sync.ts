// 기기 기록 · 클라우드 동기화 판단(순수 함수). lib/session.ts가 IndexedDB · Supabase와 묶어서 씀
// Node 시험(scripts/sync.test.ts)에서 바로 읽도록 실행 시점 import 없음

import type { SessionRecord } from "./session";

// 진행 중 Promise 공유. 끝나기 전 호출은 새로 실행하지 않고(인자 무시) 같은 결과를 받음. 끝나면 다음 호출은 새로 실행
export function singleFlight<A extends unknown[], T>(fn: (...a: A) => Promise<T>): (...a: A) => Promise<T> {
  let running: Promise<T> | null = null;
  return (...a) => {
    running ??= fn(...a).finally(() => {
      running = null;
    });
    return running;
  };
}

// 작업을 들어온 순서대로 하나씩 실행. 앞 작업 실패는 다음 작업을 막지 않음
export function serialQueue(): <T>(fn: () => Promise<T>) => Promise<T> {
  let tail: Promise<unknown> = Promise.resolve();
  return (fn) => {
    const next = tail.then(fn);
    tail = next.catch(() => {});
    return next;
  };
}

// 클라우드 저장 완료 뒤 기기 기록에 쓸 값. 지금 기기 기록이 있고 보낸 때와 rev가 같을 때만 saved + 올린 계정(owner)
// 지운 기록(없음)이나 보낸 뒤 고친 기록(rev 다름)은 null → 그대로 둠
export function savedCopy(current: SessionRecord | undefined, rev: string | undefined, owner?: string): SessionRecord | null {
  if (!current || current.rev !== rev) return null;
  return owner === undefined ? { ...current, cloud: "saved" } : { ...current, cloud: "saved", owner };
}

// 다른 곳(같은 계정의 다른 기기)에서 지운 기록. 전체 받아 오기가 끝까지 성공했을 때만 부름
// 대상: 이 계정(owner) 소유로 저장 완료(saved)인데 받아 온 목록에 없는 id
// 제외: 미업로드(local) · 다른 계정 소유(세션을 잃기 전 계정 등) · 소유 모름(owner 기록 전 예전 기록)
export function goneElsewhere(current: Map<string, SessionRecord>, pulled: SessionRecord[], owner: string): string[] {
  const live = new Set(pulled.map((r) => r.id));
  return [...current.values()].filter((r) => r.cloud === "saved" && r.owner === owner && !live.has(r.id)).map((r) => r.id);
}

// 클라우드에서 받아 온 행 중 기기에 쓸 것. 지운 기록(tombstone)과 기기 쪽 미업로드 기록(cloud local)은 건너뜀
// 클라우드에 칸이 없는 기기 전용 값(device)은 기기 기록 값 유지
export function mergePulled(current: Map<string, SessionRecord>, pulled: SessionRecord[], tombs: Set<string>): SessionRecord[] {
  return pulled
    .filter((r) => !tombs.has(r.id) && current.get(r.id)?.cloud !== "local")
    .map((r) => {
      // 기기 전용 장비 값(device · externalId)은 기기 값 유지
      const { device, externalId } = current.get(r.id) ?? {};
      return device ? { ...r, device, ...(externalId ? { externalId } : {}) } : r;
    });
}

// size개씩 올림. 성공한 묶음마다 onSaved
// 행 거부(push가 rejected로 알림: value = 그 행 값 문제, session = 권한 문제)로 묶음이 실패하면 그 묶음만 한 행씩 다시 올림
// → 정상 행은 저장, 값 거부 행은 건너뛰고 다음 묶음 계속. rejected = 첫 값 거부 사유(값 거부가 없으면 칸 없음)
// 한 행에서도 권한 거부(session)면 세션 전체 문제로 보고 거기서 멈춤(행마다 요청이 쏟아지지 않게, 호출 ≤ 묶음 수 + 1)
// 행 거부가 아닌 실패(네트워크 · 서버)는 거기서 멈추고 error 반환(앞 묶음 표시는 남음)
// pushed는 push가 알린 실제로 보낸 개수의 합(올리기 직전 지워 건너뛴 항목 제외)
export async function pushInBatches<R>(
  items: R[],
  size: number,
  push: (part: R[]) => Promise<{ error: string | null; sent: number; rejected?: "value" | "session" }>,
  onSaved: (part: R[]) => Promise<void>,
): Promise<{ pushed: number; error: string | null; rejected?: string }> {
  let pushed = 0;
  let rejected: string | undefined;
  const done = (error: string | null) => (rejected === undefined ? { pushed, error } : { pushed, error, rejected });
  for (let i = 0; i < items.length; i += size) {
    const part = items.slice(i, i + size);
    const r = await push(part);
    if (!r.error) {
      await onSaved(part);
      pushed += r.sent;
      continue;
    }
    if (!r.rejected) return done(r.error);
    // 한 행만 든 묶음은 다시 보내도 같은 결과
    if (part.length === 1) {
      if (r.rejected === "session") return done(r.error);
      rejected ??= r.error;
      continue;
    }
    for (const item of part) {
      const one = await push([item]);
      if (!one.error) {
        await onSaved([item]);
        pushed += one.sent;
      } else if (one.rejected === "value") {
        rejected ??= one.error;
      } else {
        return done(one.error);
      }
    }
  }
  return done(null);
}
