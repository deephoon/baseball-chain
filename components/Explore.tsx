"use client";

// 동작 탐색: 필터 바 · KPI 4타일 · 비교 도크 · 결과 표(쪽당 12줄, 표 폭 760px 미만이면 카드 목록)
// 화면 상태는 URL 쿼리 하나에 둠(lib/explore.ts). 읽기는 useSearchParams, 쓰기는 history.replaceState(서버 왕복 없음)
// 핸들러는 누른 순간의 window.location을 다시 읽어 바꿈(빠르게 연달아 눌러도 앞 변경을 잃지 않게)

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useId, useMemo, useRef, useState, type MouseEvent, type ReactNode } from "react";
import {
  clearSelection,
  DEFAULT_STATE,
  exploreKpis,
  filterRows,
  filterSummary,
  hasFilter,
  paginate,
  parseExploreState,
  resetFilters,
  selectedIn,
  serializeExploreState,
  sortRows,
  toggleSelect,
  withFilter,
  withMode,
  withSort,
  type ExploreRow,
  type ExploreState,
  type SortKey,
  type SearchDraft,
  effectiveState,
  reconcileDraft,
  draftWrote,
  searchTimerAlive,
} from "@/lib/explore";
import { LEVEL_ORDER } from "@/lib/levels";
import { handLabel, levelLabel, shortId, signedInt, SPEED_BUCKETS, bucketLabel, type Mode } from "@/lib/obp";
import { canOpenTrial } from "@/lib/trial";
import { fixedNum, unitLabel } from "@/lib/units";
import ChainStrip, { ChainLegend } from "./ChainStrip";
import ExploreKpis from "./ExploreKpis";
import { ConfirmDialog, toast } from "./overlays";
import { Speed, useSpeedUnit } from "./Speed";
import type { Evidence } from "@/lib/glossary";
import { Badge, Button, ButtonLink, Chip, EvidenceBadge, ErrorState, ORDER_LABELS, Segmented, SortTh, StatusMark, TableRegion, cx } from "./ui";

// 검색어를 주소에 반영하기까지 기다리는 시간(글자마다 주소를 바꾸지 않게. Safari는 30초에 100회 넘게 바꾸면 막음)
const SEARCH_DEBOUNCE_MS = 250;
// 속도 막대 기준(km/h): 95에서 시작해 투구 155 · 타격 175에서 가득. 82% 넘으면 브랜드색
const BAR_FROM = 95;
const BAR_REF: Record<Mode, number> = { pitch: 155, swing: 175 };

// 수치 열 근거(README 「근거 라벨」, lib/compare.ts METRICS와 같은 값). 구속 · 타구 속도 · Blast 배트 속도 = 실측, 마커 계산값 = 계산
const COL_EVIDENCE = { speed: "실측", batSpeed: "실측", tp: "계산", sepMax: "계산", attackDeg: "계산" } as const satisfies Record<string, Evidence>;

// 카드형(표 폭 760px 미만, 열 머리 숨김)에서만 보이는 칸 근거 라벨. 표형은 열 머리 라벨로 충분
function CardEvidence({ kind }: { kind: Evidence }) {
  return <EvidenceBadge kind={kind} className="@min-[760px]:hidden" />;
}

export type ExploreFallback = { reason: string; samples: { id: string; label: string }[] };

export default function Explore({
  rows,
  athletesKnown,
  storage,
  fallback,
}: {
  rows: ExploreRow[];
  // 카탈로그 선수 번호가 붙었는지. 거짓이면 "선수별 대표 1건"을 숨김
  athletesKnown: boolean;
  // 3D 파일 저장소 연결 여부. 거짓이면 앱 내장 샘플만 열림(lib/trial.ts canOpenTrial)
  storage: boolean;
  // Supabase 목록을 못 읽어 기준표로 대신 보일 때 안내
  fallback: ExploreFallback | null;
}) {
  const params = useSearchParams();
  const router = useRouter();
  const unit = useSpeedUnit();
  const url = useMemo(() => parseExploreState(params), [params]);
  // 지금 주소(직렬화 쿼리). update가 쓰는 형식과 같아 "내가 쓴 주소"와 견줄 수 있음
  const addr = useMemo(() => serializeExploreState(url), [url]);
  // 입력 중인 검색어(주소 반영 전 · 끝 공백 등 정규화 전 글자). null이면 주소 값
  const [draft, setDraft] = useState<SearchDraft | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const [confirm, setConfirm] = useState(false);
  const [live, setLive] = useState("");
  const tableRef = useRef<HTMLElement>(null);

  // 주소가 바뀌면 입력 상태를 맞춤(바깥에서 바뀐 주소면 입력을 버림, lib/explore.ts reconcileDraft)
  const nextDraft = reconcileDraft(draft, url.q, addr);
  if (nextDraft !== draft) setDraft(nextDraft);
  const state: ExploreState = effectiveState(url, nextDraft?.text ?? null);
  const { mode, level, hand, bucket, broken, q } = state;
  const pitch = mode === "pitch";
  const unique = state.unique && athletesKnown;

  // draft를 버렸으면(바깥 주소 변화 · 반영 완료) 대기 중인 검색 반영도 취소(lib/explore.ts searchTimerAlive)
  useEffect(() => {
    if (!searchTimerAlive(draft, url.q, addr)) window.clearTimeout(timer.current);
  }, [draft, url.q, addr]);

  // 화면을 떠나면(Next가 이전 화면을 숨겨 두는 경우 포함) 주소에 아직 못 넣은 입력은 버림
  // 다른 주소로 돌아왔을 때 예전 검색어가 남아 목록을 거르지 않게 함
  useEffect(
    () => () => {
      window.clearTimeout(timer.current);
      setDraft(null);
    },
    [],
  );

  // 누른 순간의 주소에서 다음 상태를 만들어 반영
  const update = (fn: (s: ExploreState) => ExploreState) => {
    const cur = parseExploreState(new URLSearchParams(window.location.search));
    const qs = serializeExploreState(fn(cur));
    // 이 화면이 쓴 주소는 입력 중 draft를 버리는 바깥 변화가 아님
    setDraft((d) => draftWrote(d, qs));
    window.history.replaceState(null, "", `${window.location.pathname}${qs ? `?${qs}` : ""}`);
  };

  const onSearch = (v: string) => {
    // 이어 치는 중이면 이미 기록한 주소(시작 주소 · 내가 쓴 주소)를 이어 받음. 반영 직후 렌더 전에 쳐도 내 주소를 바깥 변화로 보지 않게
    setDraft((d) => ({ text: v, base: url.q, addrs: d?.addrs ?? [addr] }));
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => update((s) => withFilter(s, { q: v })), SEARCH_DEBOUNCE_MS);
  };

  const byMode = useMemo(() => rows.filter((r) => r.mode === mode), [rows, mode]);
  const ids = useMemo(() => new Set(byMode.map((r) => r.id)), [byMode]);
  const canOpen = useMemo(() => (id: string) => canOpenTrial(id, storage), [storage]);
  const filtered = useMemo(
    () => filterRows(byMode, { ...DEFAULT_STATE, mode, level, hand, bucket, broken, unique: state.unique, q }, athletesKnown),
    [byMode, mode, level, hand, bucket, broken, state.unique, q, athletesKnown],
  );
  const sorted = useMemo(() => sortRows(filtered, state.sort, state.dir), [filtered, state.sort, state.dir]);
  const kpis = useMemo(() => exploreKpis(filtered), [filtered]);
  const pg = paginate(sorted, state.page);
  const selected = selectedIn(state, ids).filter(canOpen);
  // 선수 번호가 없으면 대표 1건 칩이 없으므로 조건으로 세지 않음
  const filteredNow = hasFilter({ ...state, unique: athletesKnown ? state.unique : true });

  const resetAll = () => {
    window.clearTimeout(timer.current);
    setDraft(null);
    if (selected.length >= 2) {
      setConfirm(true);
      return;
    }
    update((s) => resetFilters(s));
  };

  const onToggle = (id: string) => {
    let replaced = false;
    update((s) => {
      const r = toggleSelect(s, id);
      replaced = r.replaced;
      return r.state;
    });
    if (replaced) toast("최대 2건까지 비교할 수 있어 가장 먼저 고른 기록을 바꿨어요.");
  };

  const onSort = (key: SortKey, label: string) => {
    let dir = "";
    update((s) => {
      const n = withSort(s, key);
      dir = n.dir === "asc" ? "오름차순" : "내림차순";
      return n;
    });
    setLive(`${label} ${dir}으로 정렬했어요`);
  };

  const goPage = (page: number) => {
    update((s) => ({ ...s, page }));
    // 표 머리가 화면 위로 지나갔으면 표 처음으로 올림(아래쪽 쪽 단추를 누른 경우)
    const el = tableRef.current;
    if (el && el.getBoundingClientRect().top < 0) el.scrollIntoView({ block: "start" });
  };

  const onRowClick = (id: string) => (e: MouseEvent<HTMLTableRowElement>) => {
    if ((e.target as HTMLElement).closest("a, button, input, label")) return;
    router.push(`/trial/${id}`);
  };

  const sortTh = (key: SortKey, label: string, opts: { right?: boolean; text?: ReactNode } = {}) => (
    <SortTh
      label={opts.text ?? label}
      active={state.sort === key}
      dir={state.dir}
      align={opts.right ? "right" : "left"}
      onSort={() => onSort(key, label)}
    />
  );

  const handName = pitch ? "투구 손" : "타석";
  const speedName = pitch ? "구속" : "타구 속도";
  const u = unitLabel(unit);

  return (
    <>
      {/* 머리 */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <p className="text-eyebrow text-ink-3">01 · 모션캡처 실측 기록</p>
          <h1 className="mt-3 text-h1 text-ink">동작 탐색</h1>
          <p className="mt-1 max-w-[680px] text-ink-2">
            {pitch
              ? "리그와 투구 손으로 좁혀 보고, 궁금한 투구를 골라 같은 구속대 비교군이나 다른 선수와 견줘 보세요."
              : "리그와 타석으로 좁혀 보고, 타구 속도 · 배트 속도 · 어택 앵글과 힘 전달 순서를 한눈에 살펴보세요."}
          </p>
        </div>
        <Segmented
          label="동작 종류"
          value={mode}
          onChange={(m) => {
            window.clearTimeout(timer.current);
            update((s) => withMode(draft != null ? { ...s, q: draft.text } : s, m));
            setDraft(null);
          }}
          options={(["pitch", "swing"] as const).map((m) => ({
            value: m,
            label: `${m === "pitch" ? "투구" : "타격"} · ${rows.filter((r) => r.mode === m).length.toLocaleString("ko-KR")}`,
          }))}
        />
      </div>

      {fallback && <FallbackNotice fallback={fallback} samplesOnly={!storage} />}

      {/* 필터 바 */}
      <div className="card flex flex-wrap items-center gap-x-3.5 gap-y-2.5 px-3.5 py-3">
        <div role="group" aria-label="리그 필터" className="flex flex-wrap items-center gap-1.5">
          <span className="mr-0.5 text-sup text-ink-3">리그</span>
          <Chip neutral pressed={!state.level} onClick={() => update((s) => withFilter(s, { level: null }))}>
            전체
          </Chip>
          {LEVEL_ORDER.map((lv) => (
            <Chip key={lv} pressed={state.level === lv} onClick={() => update((s) => withFilter(s, { level: s.level === lv ? null : lv }))}>
              {levelLabel(lv, true)}
            </Chip>
          ))}
        </div>
        <Divider />
        <div role="group" aria-label="투타 유형 필터" className="flex flex-wrap items-center gap-1.5">
          <span className="mr-0.5 text-sup text-ink-3">{handName}</span>
          <Chip neutral pressed={!state.hand} onClick={() => update((s) => withFilter(s, { hand: null }))}>
            전체
          </Chip>
          {(["R", "L"] as const).map((h) => (
            <Chip key={h} pressed={state.hand === h} onClick={() => update((s) => withFilter(s, { hand: s.hand === h ? null : h }))}>
              {handLabel(h, mode)}
            </Chip>
          ))}
        </div>
        <Divider />
        <div role="group" aria-label="구간 및 상태 필터" className="flex flex-wrap items-center gap-1.5">
          <select
            className="select h-7 text-xs"
            aria-label="속도 구간 필터"
            value={state.bucket ?? ""}
            onChange={(e) => update((s) => withFilter(s, { bucket: e.target.value || null }))}
          >
            <option value="">{pitch ? `전체 구속대 (${u})` : `전체 타구 속도 (${u})`}</option>
            {SPEED_BUCKETS[mode].map((b) => (
              <option key={b.id} value={b.id}>
                {bucketLabel(b, unit)} {u}
              </option>
            ))}
          </select>
          <Chip pressed={state.broken} onClick={() => update((s) => withFilter(s, { broken: !s.broken }))}>
            순서 역전만
          </Chip>
          {athletesKnown && (
            <Chip
              neutral
              pressed={state.unique}
              onClick={() => update((s) => withFilter(s, { unique: !s.unique }))}
              title={`같은 선수의 반복 ${pitch ? "투구" : "스윙"} 대신 선수별 최고 속도 1건만 보기`}
            >
              선수별 대표 1건
            </Chip>
          )}
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2 max-tablet:ml-0 max-tablet:w-full">
          <SearchBox value={state.q} onChange={onSearch} />
          {filteredNow && (
            <Button variant="ghost" size="sm" onClick={resetAll}>
              필터 초기화
            </Button>
          )}
        </div>
      </div>

      <ExploreKpis k={kpis} mode={mode} unique={unique} total={byMode.length} />

      {/* 결과 표 + 비교 도크 */}
      <section ref={tableRef} aria-label="동작 기록 목록" className="card scroll-mt-28 overflow-hidden">
        <CompareDock
          mode={mode}
          selected={selected}
          onClear={() => update(clearSelection)}
        />

        {pg.items.length === 0 ? (
          <div className="flex flex-col items-center gap-3 px-6 py-12 text-center">
            <Badge>0건</Badge>
            <h2 className="text-h3 text-ink">조건에 맞는 동작 기록이 없어요</h2>
            {filterSummary(state, unit) && <p className="text-sup text-ink-3">지금 조건: {filterSummary(state, unit)}</p>}
            <p className="max-w-[420px] text-ink-2">선택한 조건을 조금 넓히거나 필터를 초기화해 보세요.</p>
            <Button size="md" onClick={resetAll}>
              조건 모두 초기화
            </Button>
          </div>
        ) : (
          <TableRegion label="조건에 맞는 동작 기록 표">
            <table className="tbl tbl-responsive">
              <caption className="sr-only">조건에 맞는 야구 동작 측정 기록 목록</caption>
              <thead>
                <tr>
                  <th scope="col" className="w-[42px]">
                    <span className="sr-only">비교 선택</span>
                  </th>
                  {sortTh("id", "기록 번호")}
                  {sortTh("level", "리그")}
                  {sortTh("hand", handName)}
                  {sortTh("speed", speedName, { right: true, text: <>{`${speedName} (${u})`} <EvidenceBadge kind={COL_EVIDENCE.speed} /></> })}
                  {!pitch && sortTh("batSpeed", "배트 속도", { right: true, text: <>{`배트 속도 (${u})`} <EvidenceBadge kind={COL_EVIDENCE.batSpeed} /></> })}
                  <th scope="col">
                    힘 전달 타임라인 <span className="font-normal text-ink-3">(손=0 ms)</span>
                  </th>
                  {sortTh("tp", "골반 → 몸통", { right: true, text: <>골반 → 몸통 <EvidenceBadge kind={COL_EVIDENCE.tp} /></> })}
                  {sortTh("sepMax", "최대 분리각", { right: true, text: <>최대 분리각 <EvidenceBadge kind={COL_EVIDENCE.sepMax} /></> })}
                  {!pitch && sortTh("attackDeg", "어택 앵글", { right: true, text: <>어택 앵글 <EvidenceBadge kind={COL_EVIDENCE.attackDeg} /></> })}
                  {sortTh("inOrder", "연쇄 판정")}
                  <th scope="col" className="ra">
                    <span className="sr-only">상세 보기</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {pg.items.map((r) => {
                  const open = canOpen(r.id);
                  const checked = selected.includes(r.id);
                  const sid = shortId(r.id);
                  const [session, rep] = sid.split("_");
                  return (
                    <tr key={r.id} className={cx(open && "clickable", checked && "selected")} onClick={open ? onRowClick(r.id) : undefined}>
                      <td data-label="비교 선택" className="col-check">
                        <label className="-m-2 inline-flex cursor-pointer p-2" title={open ? undefined : "3D 파일이 없는 기록은 비교할 수 없어요"}>
                          <input
                            type="checkbox"
                            checked={checked}
                            disabled={!open}
                            onChange={() => onToggle(r.id)}
                            aria-label={`#${sid} 비교 선택`}
                            className="size-4 cursor-pointer accent-brand disabled:cursor-not-allowed"
                          />
                        </label>
                      </td>
                      <td data-label="기록 번호">
                        <span className="flex flex-col gap-px @max-[760px]:items-end">
                          <span className="font-mono text-h4 text-ink">#{sid}</span>
                          <span className="text-[11px] leading-4 text-ink-3">
                            {r.athlete ? `선수 ${r.athlete}` : `세션 ${session}`} · {rep ?? 1}번째
                          </span>
                        </span>
                      </td>
                      <td data-label="리그">
                        <Badge>{levelLabel(r.level, true)}</Badge>
                      </td>
                      <td data-label={handName} className="text-ink-2">
                        {handLabel(r.hand, mode)}
                      </td>
                      <td data-label={`${speedName} (${u})`} className="ra">
                        <span className="inline-flex items-center justify-end gap-2">
                          <CardEvidence kind={COL_EVIDENCE.speed} />
                          <SpeedBar kmh={r.kmh} mode={mode} />
                          <span className="min-w-[46px] font-mono font-semibold tabular-nums text-ink">
                            <Speed kmh={r.kmh} withUnit={false} />
                          </span>
                        </span>
                      </td>
                      {!pitch && (
                        <td data-label={`배트 속도 (${u})`} className="ra font-mono tabular-nums text-ink-2">
                          <span className="inline-flex items-center gap-2">
                            <CardEvidence kind={COL_EVIDENCE.batSpeed} />
                            <Speed kmh={r.batSpeedKmh} withUnit={false} />
                          </span>
                        </td>
                      )}
                      <td data-label="힘 전달 타임라인">
                        <ChainStrip chain={r} inOrder={r.inOrder} motion={mode} />
                      </td>
                      <td data-label="골반 → 몸통" className={cx("ra font-mono tabular-nums", r.tp < 0 ? "text-range-out" : "text-ink")}>
                        <span className="inline-flex items-center gap-2">
                          <CardEvidence kind={COL_EVIDENCE.tp} />
                          {signedInt(r.tp)} ms
                        </span>
                      </td>
                      <td data-label="최대 분리각" className="ra font-mono tabular-nums text-ink">
                        <span className="inline-flex items-center gap-2">
                          <CardEvidence kind={COL_EVIDENCE.sepMax} />
                          {fixedNum(r.sepMax, 1)}°
                        </span>
                      </td>
                      {!pitch && (
                        <td data-label="어택 앵글" className="ra font-mono tabular-nums text-ink-2">
                          <span className="inline-flex items-center gap-2">
                            <CardEvidence kind={COL_EVIDENCE.attackDeg} />
                            {r.attackDeg != null ? `${fixedNum(r.attackDeg, 1)}°` : "—"}
                          </span>
                        </td>
                      )}
                      <td data-label="연쇄 판정">
                        <StatusMark status={r.inOrder ? "in" : "out"} labels={ORDER_LABELS} />
                      </td>
                      <td className="ra">
                        {open ? (
                          <ButtonLink href={`/trial/${r.id}`} variant="ghost" size="sm" className="ml-auto" aria-label={`#${sid} 분석 보기`}>
                            분석 →
                          </ButtonLink>
                        ) : (
                          <span className="ml-auto text-sup text-ink-3" title="이 기록의 3D 파일은 앱에 들어 있지 않아요">
                            3D 없음
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </TableRegion>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-4 py-3">
          <ChainLegend />
          <nav aria-label="쪽 이동" className="flex items-center gap-2">
            <span className="font-mono text-sup tabular-nums text-ink-3" aria-live="polite">
              {sorted.length ? `총 ${sorted.length.toLocaleString("ko-KR")}건 중 ${pg.start + 1}–${pg.start + pg.items.length}` : "0건"}
            </span>
            <Button size="sm" disabled={pg.page <= 1} onClick={() => goPage(pg.page - 1)} aria-label="이전 쪽">
              이전
            </Button>
            <Button size="sm" disabled={pg.page >= pg.pages} onClick={() => goPage(pg.page + 1)} aria-label="다음 쪽">
              다음
            </Button>
          </nav>
        </div>
      </section>

      <div className="sr-only" role="status" aria-live="polite">
        {live}
      </div>

      <ConfirmDialog
        open={confirm}
        title="비교 목록을 초기화할까요?"
        body="지금 고른 비교 동작과 필터 조건이 기본값으로 돌아가요. 원본 데이터는 지우지 않아요."
        confirmLabel="초기화하기"
        onResult={(ok) => {
          setConfirm(false);
          if (!ok) return;
          update((s) => resetFilters(s, true));
          toast("비교 목록과 필터를 초기화했어요.");
        }}
      />
    </>
  );
}

function Divider() {
  return <span className="hide-mobile h-5 w-px bg-line-default" aria-hidden="true" />;
}

// 검색칸. / 키(components/HeaderUtils.tsx)가 data-global-search로 찾아 초점을 줌
function SearchBox({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const id = useId();
  return (
    <span className="max-tablet:w-full">
      <label htmlFor={id} className="sr-only">
        선수 또는 기록 번호 검색
      </label>
      <input
        id={id}
        type="search"
        className="input w-[184px] max-tablet:w-full"
        placeholder="번호 검색 (예: 1031)  /"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        data-global-search
        autoComplete="off"
        enterKeyHint="search"
      />
    </span>
  );
}

// 속도 막대 62×4(좁은 화면에서는 숨김)
function SpeedBar({ kmh, mode }: { kmh: number | null; mode: Mode }) {
  if (kmh == null) return <span className="hide-mobile inline-block w-[62px]" aria-hidden="true" />;
  const pct = Math.min(100, Math.max(8, ((kmh - BAR_FROM) / (BAR_REF[mode] - BAR_FROM)) * 100));
  return (
    <span className="hide-mobile relative inline-block h-1 w-[62px] rounded-sm bg-raised" aria-hidden="true">
      <span className="absolute inset-y-0 left-0 rounded-sm" style={{ width: `${pct}%`, background: pct > 82 ? "var(--brand-primary)" : "#8d8da2" }} />
    </span>
  );
}

// 비교 도크: 0건 안내 · 1건 비교군 분석 · 2건 1:1 맞비교
function CompareDock({ mode, selected, onClear }: { mode: Mode; selected: string[]; onClear: () => void }) {
  const [a, b] = selected.map(shortId);
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line bg-white/[0.025] px-4 py-3">
      {selected.length === 0 ? (
        <>
          <p className="text-sup text-ink-3">비교할 동작을 최대 2건 체크하세요. 1건이면 같은 {mode === "pitch" ? "구속대" : "타구 속도대"} 비교군과, 2건이면 1:1 맞비교로 이어져요.</p>
          <Button size="md" disabled>
            2건을 고르면 1:1 맞비교
          </Button>
        </>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <Badge tone="brand">{selected.length}건 선택됨</Badge>
            <span className="font-mono text-h4 text-ink">
              #{a}
              {b && (
                <>
                  {" "}
                  <span className="text-ink-3">vs</span> #{b}
                </>
              )}
            </span>
            {!b && <span className="text-sup text-ink-3">한 건 더 체크하면 1:1 맞비교가 열려요.</span>}
          </div>
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="md" onClick={onClear}>
              선택 해제
            </Button>
            {b ? (
              <ButtonLink variant="primary" size="md" href={`/trial/${selected[0]}?vs=${encodeURIComponent(selected[1])}&cmp=h2h`}>
                1:1 맞비교 열기 →
              </ButtonLink>
            ) : (
              <ButtonLink variant="primary" size="md" href={`/trial/${selected[0]}`}>
                비교군 분석 열기 →
              </ButtonLink>
            )}
          </div>
        </>
      )}
    </div>
  );
}

// Supabase 목록을 못 읽었을 때(오류 상태): 무엇이 + 왜 + 대신 보이는 것 + 바로 열 수 있는 샘플
// samplesOnly = 3D 파일도 못 받는 경우(Storage 미연결). 이때만 "샘플만 열림"을 알림
function FallbackNotice({ fallback, samplesOnly }: { fallback: ExploreFallback; samplesOnly: boolean }) {
  return (
    <ErrorState
      title="선수 목록을 불러오지 못했어요"
      detail={
        <>
          {fallback.reason} 대신 OBP 기준표로 목록을 보여 드려요. 선수 번호가 없어 ‘선수별 대표 1건’은 쓸 수 없어요.
          {samplesOnly && ` 3D 동작은 앱에 든 샘플 ${fallback.samples.length}건만 열려요.`}
        </>
      }
      action={
        samplesOnly && (
          <div className="flex flex-wrap gap-2 pt-1">
            {fallback.samples.map((s) => (
              <ButtonLink key={s.id} href={`/trial/${s.id}`} size="sm">
                {s.label} →
              </ButtonLink>
            ))}
          </div>
        )
      }
    />
  );
}
