"use client";

// 배트 지표 패널(호크아이·블라스트식). 값: public/data/bat-ref.json(pipeline/poi_ref.py가 OBP POI에서 만듦)
// 배트 속도(센서) = Blast 센서 실측, 접촉 배트 속도·어택 앵글 = 모션캡처 마커 기반 계산, 타구 속도 = 실측
// 위치: 측정 선수 677스윙 전체와 같은 수준 선수 안에서의 백분위

import { useEffect, useState, type ReactNode } from "react";
import { percentileOf, quantile } from "@/lib/chain";
import { LEVEL_LABELS } from "@/lib/levels";
import { Card, CardHeader, EvidenceBadge } from "./ui";

type BatRow = {
  id: string;
  level: string | null;
  hand: string;
  batSensorKmh: number | null;
  batContactKmh: number | null;
  attackDeg: number | null;
  exitKmh: number | null;
};
type BatRef = { swing: BatRow[] };
type Key = "batSensorKmh" | "batContactKmh" | "attackDeg" | "exitKmh";

const METRICS: { key: Key; label: string; unit: string; kind: "실측" | "계산"; hint: string }[] = [
  { key: "batSensorKmh", label: "배트 속도", unit: "km/h", kind: "실측", hint: "임팩트 순간, 배트 센서(Blast)" },
  { key: "batContactKmh", label: "배트 속도(마커)", unit: "km/h", kind: "계산", hint: "임팩트 순간 배트 마커로 계산" },
  { key: "attackDeg", label: "어택 앵글", unit: "°", kind: "계산", hint: "임팩트 때 배트가 올라가는(+)·내려가는(−) 각도" },
  { key: "exitKmh", label: "타구 속도", unit: "km/h", kind: "실측", hint: "공이 맞고 나간 속도" },
];

let refPromise: Promise<BatRef> | null = null;
function loadBatRef(): Promise<BatRef> {
  refPromise ??= fetch("/data/bat-ref.json").then((r) => {
    if (!r.ok) throw new Error("배트 기준표를 불러오지 못했습니다.");
    return r.json() as Promise<BatRef>;
  });
  return refPromise;
}

export default function BatPanel({ id }: { id: string }) {
  const [ref, setRef] = useState<BatRef | "error" | null>(null);
  useEffect(() => {
    let alive = true;
    loadBatRef()
      .then((r) => alive && setRef(r))
      .catch(() => {
        refPromise = null;
        if (alive) setRef("error");
      });
    return () => {
      alive = false;
    };
  }, []);

  const me = ref && ref !== "error" ? ref.swing.find((r) => r.id === id) : null;
  let body: ReactNode;
  if (ref === null) body = <p className="text-sm text-ink-3">불러오는 중…</p>;
  else if (ref === "error") body = <p className="text-sm text-ink-3">배트 기준표를 불러오지 못했습니다.</p>;
  else if (!me) body = <p className="text-sm text-ink-3">이 시행에는 배트 지표가 없습니다.</p>;
  else {
    const all = ref.swing;
    const peers = me.level ? all.filter((r) => r.level === me.level) : [];
    body = (
      <div className="grid grid-cols-2 gap-x-4 gap-y-5 md:grid-cols-4">
        {METRICS.map((m) => {
          const v = me[m.key];
          const vals = all.map((r) => r[m.key]).filter((x): x is number => x !== null);
          const pv = peers.map((r) => r[m.key]).filter((x): x is number => x !== null);
          return (
            <div key={m.key} className="flex flex-col gap-1">
              <div className="flex items-center gap-1.5 text-xs text-ink-3">
                {m.label} <EvidenceBadge kind={m.kind} />
              </div>
              <p className="text-2xl font-semibold tabular-nums text-ink">
                {v === null ? "—" : v.toFixed(1)}
                <span className="ml-1 text-sm font-normal text-ink-3">{m.unit}</span>
              </p>
              {v !== null && (
                <p className="text-[11px] leading-relaxed text-ink-3">
                  전체 {Math.round(percentileOf(vals, v))}번째 백분위 · 중앙값 {quantile(vals, 0.5).toFixed(1)}
                  {pv.length >= 10 && me.level && (
                    <>
                      <br />
                      {LEVEL_LABELS[me.level] ?? me.level} {pv.length}스윙 중 {Math.round(percentileOf(pv, v))}번째
                    </>
                  )}
                </p>
              )}
              <p className="text-[11px] text-ink-3">{m.hint}</p>
            </div>
          );
        })}
      </div>
    );
  }

  return (
    <Card>
      <CardHeader
        title="배트 지표"
        hint="측정 선수 677스윙(고교~마이너)과 비교한 위치입니다. 3D 화면의 색 관은 임팩트 250 ms 전부터의 배트 궤도이며, 빠를수록 붉습니다."
      />
      <div className="px-4 pb-4 pt-4 md:px-5 md:pb-5">{body}</div>
    </Card>
  );
}
