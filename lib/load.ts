// 키(동작 · 기록 id)별 비동기 로드 상태. 화면 부품의 useEffect에서 씀(React 없음, scripts/screens.test.ts)
// - startLoad: 효과 정리(키 바뀜 · 화면 닫힘) 뒤 늦게 온 응답은 버림
// - loadedFor: 결과의 키가 지금 키와 다르면 null(= 불러오는 중). 키가 바뀐 직후 이전 자료를 그리지 않기 위함

export type Loaded<K, T> = { key: K; ok: true; value: T } | { key: K; ok: false; message: string };

export function loadedFor<K, T>(s: Loaded<K, T> | null, key: K): Loaded<K, T> | null {
  return s && Object.is(s.key, key) ? s : null;
}

// 돌려준 함수 = 효과 정리(useEffect가 그대로 반환)
export function startLoad<K, T>(key: K, load: (key: K) => Promise<T>, set: (s: Loaded<K, T>) => void): () => void {
  let alive = true;
  load(key).then(
    (value) => {
      if (alive) set({ key, ok: true, value });
    },
    (e: unknown) => {
      if (alive) set({ key, ok: false, message: e instanceof Error ? e.message : String(e) });
    },
  );
  return () => {
    alive = false;
  };
}
