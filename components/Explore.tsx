"use client";

// 기록 찾기: 종목·수준·손 방향 필터링 및 속도 정렬, 조건을 URL 쿼리에 반영함

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { LEVEL_LABELS, LEVEL_ORDER, type TrialRow } from "@/lib/levels";
import { kmh } from "@/lib/trial";
import { Badge, Button, Card } from "./ui";

const STEP = 48;
type Sort = "fast" | "slow" | "id";

export default function Explore({ rows }: { rows: TrialRow[] }) {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const [, startTransition] = useTransition();

  // 투구 구속과 타구 속도는 다른 값이라 섞지 않습니다. 기본은 투구입니다.
  const motion = (params.get("m") === "swing" ? "swing" : "pitch") as "pitch" | "swing";
  const levels = (params.get("lv") ?? "").split(",").filter(Boolean);
  const hand = params.get("h") ?? "";
  const sort = (params.get("s") ?? "fast") as Sort;
  const q = params.get("q") ?? "";
  const [shown, setShown] = useState(STEP);
  const [query, setQuery] = useState(q);

  const set = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    setShown(STEP);
    startTransition(() => router.replace(`${pathname}?${next.toString()}`, { scroll: false }));
  };

  const counts = useMemo(
    () => ({
      pitch: rows.filter((r) => r.motion === "pitch").length,
      swing: rows.filter((r) => r.motion === "swing").length,
    }),
    [rows],
  );

  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const out = rows.filter(
      (r) =>
        r.motion === motion &&
        (levels.length === 0 || (r.level && levels.includes(r.level))) &&
        (!hand || r.hand === hand) &&
        (!needle || r.id.toLowerCase().includes(needle) || r.athlete.toLowerCase().includes(needle)),
    );
    out.sort((a, b) =>
      sort === "id" ? a.id.localeCompare(b.id) : sort === "fast" ? (b.mph ?? -1) - (a.mph ?? -1) : (a.mph ?? 999) - (b.mph ?? 999),
    );
    return out;
  }, [rows, motion, levels, hand, sort, q]);

  const hist = useMemo(() => histogram(list), [list]);
  // 종목별 속도 범위(카드의 속도 막대 기준)
  const range = useMemo(() => {
    const r: Record<string, [number, number]> = {};
    for (const x of rows) {
      if (x.mph == null) continue;
      const cur = r[x.motion] ?? [Infinity, -Infinity];
      r[x.motion] = [Math.min(cur[0], x.mph), Math.max(cur[1], x.mph)];
    }
    return r;
  }, [rows]);
  const filtered = levels.length > 0 || !!hand || !!q;

  return (
    <div className="flex flex-col gap-5">
      {/* 종목 탭 */}
      <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label="종목">
        {(["pitch", "swing"] as const).map((m) => (
          <button
            key={m}
            type="button"
            role="tab"
            aria-selected={motion === m}
            onClick={() => set({ m: m === "pitch" ? null : m })}
            className={`min-h-10 rounded-full px-4 text-sm font-medium transition-[background-color,color,transform] duration-150 ease-out active:scale-[0.98] sm:min-h-9 ${
              motion === m ? "bg-ink text-canvas" : "bg-raised text-ink-2 ring-1 ring-inset ring-line hover:bg-[#1b1b24] hover:text-ink"
            }`}
          >
            {m === "pitch" ? "투구 · 구속" : "타격 · 타구 속도"}
            <span className={`ml-1.5 tabular-nums ${motion === m ? "text-canvas/70" : "text-ink-3"}`}>{counts[m].toLocaleString()}</span>
          </button>
        ))}
      </div>

      {/* 필터 */}
      <div className="sticky top-14 z-20 flex flex-col gap-3 rounded-card border border-line bg-surface/90 p-3 backdrop-blur-xl md:flex-row md:items-center md:justify-between md:p-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-ink-3">수준</span>
          {LEVEL_ORDER.map((lv) => {
            const on = levels.includes(lv);
            return (
              <button
                key={lv}
                type="button"
                aria-pressed={on}
                onClick={() => set({ lv: (on ? levels.filter((x) => x !== lv) : [...levels, lv]).join(",") || null })}
                className={`min-h-10 rounded-lg border px-3 text-xs font-medium transition-[background-color,border-color,color,transform] duration-150 ease-out active:scale-[0.98] sm:min-h-8 sm:px-2.5 ${
                  on ? "border-sky-400 bg-sky-400/12 text-sky-200" : "border-line-strong text-ink-2 hover:border-ink-3 hover:text-ink"
                }`}
              >
                {LEVEL_LABELS[lv]}
              </button>
            );
          })}
          <span className="ml-1 text-xs font-medium text-ink-3">손</span>
          {[
            ["R", "오른손"],
            ["L", "왼손"],
          ].map(([v, label]) => (
            <button
              key={v}
              type="button"
              aria-pressed={hand === v}
              onClick={() => set({ h: hand === v ? null : v })}
              className={`min-h-10 rounded-lg border px-3 text-xs font-medium transition-[background-color,border-color,color,transform] duration-150 ease-out active:scale-[0.98] sm:min-h-8 sm:px-2.5 ${
                hand === v ? "border-sky-400 bg-sky-400/12 text-sky-200" : "border-line-strong text-ink-2 hover:border-ink-3 hover:text-ink"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              set({ q: query.trim() || null });
            }}
          >
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onBlur={() => query !== q && set({ q: query.trim() || null })}
              placeholder="선수·기록 번호 검색"
              aria-label="선수 또는 기록 번호 검색"
              data-global-search
              className="min-h-10 w-44 rounded-lg border border-line-strong bg-raised px-3 text-sm text-ink placeholder:text-ink-3 sm:min-h-8 sm:py-1"
            />
          </form>
          <select
            value={sort}
            onChange={(e) => set({ s: e.target.value === "fast" ? null : e.target.value })}
            aria-label="정렬"
            className="min-h-10 rounded-lg border border-line-strong bg-raised px-2.5 text-sm text-ink sm:min-h-8 sm:py-1"
          >
            <option value="fast">속도 빠른 순</option>
            <option value="slow">속도 느린 순</option>
            <option value="id">번호 순</option>
          </select>
          {filtered && (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setQuery("");
                set({ lv: null, h: null, q: null });
              }}
            >
              조건 지우기
            </Button>
          )}
        </div>
      </div>

      {/* 요약 + 분포 */}
      <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
        <p className="text-sm text-ink-2">
          <span className="text-lg font-semibold tabular-nums text-ink">{list.length.toLocaleString()}</span>개 기록
          {hist && (
            <span className="ml-2 text-ink-3">
              · {kmh(hist.min).toFixed(1)}–{kmh(hist.max).toFixed(1)} km/h · 중간값 {kmh(hist.median).toFixed(1)} km/h
            </span>
          )}
        </p>
        {hist && (
          <div className="flex h-10 items-end gap-px" aria-label="속도 분포" role="img">
            {hist.bins.map((b, i) => (
              <span
                key={i}
                className="w-2.5 rounded-t-sm bg-ink-3"
                style={{ height: `${Math.max(4, (b / hist.peak) * 100)}%` }}
                title={`${kmh(hist.min + i * hist.width).toFixed(1)}–${kmh(hist.min + (i + 1) * hist.width).toFixed(1)} km/h: ${b}개`}
              />
            ))}
          </div>
        )}
      </div>

      {list.length === 0 ? (
        <Card className="flex flex-col items-center gap-3 border-dashed py-16 text-center">
          <p className="text-sm text-ink-2">조건에 맞는 기록이 없습니다.</p>
          <Button
            variant="primary"
            size="sm"
            onClick={() => {
              setQuery("");
              set({ lv: null, h: null, q: null });
            }}
          >
            조건 지우기
          </Button>
        </Card>
      ) : (
        <>
          <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {list.slice(0, shown).map((r) => (
              <li key={r.id}>
                <TrialCard r={r} range={range[r.motion]} />
              </li>
            ))}
          </ul>
          {shown < list.length && (
            <Button variant="secondary" size="md" onClick={() => setShown((s) => s + STEP)} className="mx-auto">
              더 보기 ({(list.length - shown).toLocaleString()}개 남음)
            </Button>
          )}
        </>
      )}
    </div>
  );
}

function TrialCard({ r, range }: { r: TrialRow; range?: [number, number] }) {
  const pct = range && r.mph != null ? (r.mph - range[0]) / (range[1] - range[0] || 1) : null;
  const pitch = r.motion === "pitch";
  return (
    <Link
      href={`/trial/${r.id}`}
      className="group flex h-full flex-col gap-3 rounded-card border border-line bg-surface p-4 transition-[background-color,border-color,transform] duration-150 ease-out hover:border-line-strong hover:bg-raised active:scale-[0.99]"
    >
      <div className="flex items-center justify-between">
        <Badge tone={pitch ? "brand" : "neutral"}>{pitch ? "투구" : "타격"}</Badge>
        <span className="font-mono text-xs text-ink-3">{r.id.replace(/^(pitch|swing)-/, "#")}</span>
      </div>
      <div>
        <p className="text-2xl font-semibold tabular-nums text-ink">
          {r.mph != null ? kmh(r.mph).toFixed(1) : "—"}
          <span className="ml-1 text-sm font-normal text-ink-3">km/h</span>
        </p>
        <p className="text-xs text-ink-3">{pitch ? "구속" : "타구 속도"}</p>
        {pct != null && (
          <div className="mt-3 h-1 rounded-full bg-raised" title="같은 종목 안에서의 위치">
            <div className="heat-bar h-1 rounded-full" style={{ width: `${Math.max(4, pct * 100)}%` }} />
          </div>
        )}
      </div>
      <div className="mt-auto flex flex-wrap items-center gap-1.5 text-xs text-ink-2">
        {r.level && <Badge>{LEVEL_LABELS[r.level] ?? r.level}</Badge>}
        {r.hand && <Badge>{r.hand === "R" ? "오른손" : "왼손"}</Badge>}
        {!r.force && (
          <span className="rounded-md bg-raised px-2 py-0.5 text-xs text-ink-3" title="땅을 미는 힘(지면 반력) 데이터 없음">
            반력 없음
          </span>
        )}
        <span className="ml-auto text-ink-3 transition-colors duration-150 group-hover:text-ink">보기 →</span>
      </div>
    </Link>
  );
}

function histogram(list: TrialRow[]) {
  const v = list.map((r) => r.mph).filter((x): x is number => x != null).sort((a, b) => a - b);
  if (v.length < 2) return null;
  const min = v[0], max = v[v.length - 1];
  const n = 24;
  const width = (max - min) / n || 1;
  const bins = new Array(n).fill(0);
  for (const x of v) bins[Math.min(n - 1, Math.floor((x - min) / width))]++;
  return { min, max, width, bins, peak: Math.max(...bins), median: v[v.length >> 1] };
}
