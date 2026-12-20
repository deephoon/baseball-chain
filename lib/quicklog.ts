// 빠른 기록 묶음 상태(순수 함수). components/QuickLog.tsx가 씀, scripts/quicklog.test.ts가 시험
// 묶음 = 같은 역할로 이어서 남긴 기록. 역할(타자 ↔ 투수)이 바뀌면 새 묶음(n 증가): 개수 · 방금 기록(되돌리기 대상) · 고른 칸 초기화
// 저장 · 되돌리기는 시작 때 묶음 번호(n)를 들고 끝남. 그 사이 묶음이 바뀌었으면 결과를 새 묶음에 반영하지 않음
// 고른 칸(zone · intended)도 같은 상태에 묶음. sel = 칸 선택 횟수. 저장 시작 뒤 다시 고른 칸은 저장 완료가 지우지 않음

export type Run<R, Z = string> = { role: string; n: number; count: number; last: R | null; zone: Z | null; intended: Z | null; sel: number };

// 역할 확인. 다르면 새 묶음(고른 칸도 비움)
export function withRole<R, Z>(run: Run<R, Z>, role: string): Run<R, Z> {
  return run.role === role ? run : { role, n: run.n + 1, count: 0, last: null, zone: null, intended: null, sel: run.sel };
}

// 칸 고르기(타자: 들어온 칸, 투수: 노린 칸). 선택 횟수 +1
export function choose<R, Z>(run: Run<R, Z>, pick: { zone?: Z | null; intended?: Z | null }): Run<R, Z> {
  return { ...run, ...pick, sel: run.sel + 1 };
}

// 저장 완료. 시작 때 묶음(n)과 같을 때만 개수 +1, 방금 기록 교체
// 고른 칸은 시작 때 선택 횟수(sel)와 같을 때만 비움(저장 중 새로 고른 칸 유지)
export function afterSave<R, Z>(run: Run<R, Z>, n: number, rec: R, sel: number): Run<R, Z> {
  if (run.n !== n) return run;
  const next = { ...run, count: run.count + 1, last: rec };
  return run.sel === sel ? { ...next, zone: null, intended: null } : next;
}

// 되돌리기 완료. 같은 묶음이고 방금 기록이 지운 그 기록일 때만 개수 −1, 방금 기록 비움
export function afterUndo<R extends { id: string }, Z>(run: Run<R, Z>, n: number, id: string): Run<R, Z> {
  return run.n === n && run.last?.id === id ? { ...run, count: Math.max(0, run.count - 1), last: null } : run;
}
