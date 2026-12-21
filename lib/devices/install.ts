// 이 기기 설치 고유값. 장비 기록 id 이름 공간에 넣어 다른 익명 계정(다른 기기)과 기본 키가 겹치지 않게 함
// 처음 한 번 무작위 UUID를 만들어 localStorage에 보관. 같은 기기에서 같은 파일을 다시 가져오면 같은 id
// 보관 실패(사생활 보호 모드 · 저장 공간 부족 · 막힘)면 이 탭 세션 동안만 같은 값(persisted false → 화면 안내)
// 한계: 사이트 데이터를 지우면 새 값이 생겨 같은 파일을 다시 가져올 때 중복이 생김. 0004 유일 제약 적용 뒤 externalId로 해소

const KEY = "bc-device-install-id";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

type Store = Pick<Storage, "getItem" | "setItem">;

// 보관 실패 때 세션 동안 쓰는 값
let memo: string | null = null;

const browserStore = (): Store | null => {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
};

export function installId(store: Store | null = browserStore()): { id: string; persisted: boolean } {
  try {
    const v = store?.getItem(KEY);
    if (v && UUID.test(v)) return { id: v, persisted: true };
  } catch {
    // 읽기 막힘 → 아래에서 세션 값
  }
  const fresh = memo ?? crypto.randomUUID();
  try {
    store?.setItem(KEY, fresh);
    // 저장 뒤 다시 읽어 같은지 확인(조용히 버리는 저장소 대비)
    if (store && store.getItem(KEY) === fresh) return { id: fresh, persisted: true };
  } catch {
    // 저장 실패 → 세션 값
  }
  memo = fresh;
  return { id: memo, persisted: false };
}
