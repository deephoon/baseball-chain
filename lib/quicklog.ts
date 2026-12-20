// 빠른 기록 묶음 상태(순수 함수). components/QuickLog.tsx가 씀, scripts/quicklog.test.ts가 시험
// 묶음 = 같은 역할로 이어서 남긴 기록. 역할(타자 ↔ 투수)이 바뀌면 새 묶음(n 증가): 개수 · 방금 기록(되돌리기 대상) 초기화
// 저장 · 되돌리기는 시작 때 묶음 번호(n)를 들고 끝남. 그 사이 묶음이 바뀌었으면 결과를 새 묶음에 반영하지 않음

export type Run<R> = { role: string; n: number; count: number; last: R | null };

// 역할 확인. 다르면 새 묶음
export function withRole<R>(run: Run<R>, role: string): Run<R> {
  return run.role === role ? run : { role, n: run.n + 1, count: 0, last: null };
}

// 저장 완료. 시작 때 묶음(n)과 같을 때만 개수 +1, 방금 기록 교체
export function afterSave<R>(run: Run<R>, n: number, rec: R): Run<R> {
  return run.n === n ? { ...run, count: run.count + 1, last: rec } : run;
}

// 되돌리기 완료. 같은 묶음이고 방금 기록이 지운 그 기록일 때만 개수 −1, 방금 기록 비움
export function afterUndo<R extends { id: string }>(run: Run<R>, n: number, id: string): Run<R> {
  return run.n === n && run.last?.id === id ? { ...run, count: Math.max(0, run.count - 1), last: null } : run;
}
