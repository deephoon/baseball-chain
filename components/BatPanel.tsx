"use client";

// 배트 지표 패널. 값: public/data/bat-ref.json(pipeline/poi_ref.py가 OBP POI에서 만듦), 서버에서 같은 리그 분포까지 계산해 받음
// 배트 속도(센서) = Blast 센서 실측, 접촉 배트 속도 · 어택 앵글 = 모션캡처 마커 기반 계산, 타구 속도 = 실측
// 위치: 같은 리그 스윙 분포(10~90%) 위 점. 판정은 색 + 모양 + 글자

import { judgeRange, type Stats } from "@/lib/obp";
import { statsIn, type BatKey, type BatSummary } from "@/lib/compare";
import { levelLabel } from "@/lib/obp";
import { fixedNum, speedIn, unitLabel } from "@/lib/units";
import type { Evidence } from "@/lib/glossary";
import RangeBar from "./RangeBar";
import { useSpeedUnit } from "./Speed";
import { Card, EmptyState, EvidenceBadge, StatusMark } from "./ui";

const METRICS: { key: BatKey; label: string; speed: boolean; kind: Evidence; hint: string }[] = [
  { key: "batSensorKmh", label: "배트 속도", speed: true, kind: "실측", hint: "임팩트 순간, 배트 센서(Blast)" },
  { key: "batContactKmh", label: "배트 속도 (마커)", speed: true, kind: "계산", hint: "임팩트 순간 배트 마커로 계산" },
  { key: "attackDeg", label: "어택 앵글", speed: false, kind: "계산", hint: "임팩트 때 배트가 올라가는(+) · 내려가는(−) 각도" },
  { key: "exitKmh", label: "타구 속도", speed: true, kind: "실측", hint: "공이 맞고 나간 속도" },
];

export default function BatPanel({ bat }: { bat: BatSummary | null }) {
  const unit = useSpeedUnit();
  const who = bat ? `${bat.level ? `${levelLabel(bat.level)} ` : "전체 "}${bat.peers}스윙` : "";
  return (
    <Card as="section" pad="p" className="flex flex-col gap-4" aria-labelledby="bat-title">
      <div>
        <h2 id="bat-title" className="text-h3 text-ink">
          배트 지표
        </h2>
        <p className="mt-1 text-sup text-ink-3">
          {bat ? `${who}과 비교한 위치예요. ` : ""}3D 화면의 색 띠는 임팩트 250 ms 전부터 그린 배트 궤도예요. 빠를수록 붉어요.
        </p>
      </div>
      {!bat ? (
        <EmptyState title="이 기록에는 배트 지표가 없어요" detail="배트 센서나 배트 마커 값이 없는 스윙이에요. 회전 순서와 지표 표는 위에서 확인해 보세요." />
      ) : (
        <div className="grid grid-cols-4 gap-3 max-desktop:grid-cols-2 max-tablet:grid-cols-1">
          {METRICS.map((m) => {
            const raw = bat.row[m.key];
            const st0: Stats | null = bat.stats[m.key] ?? null;
            const v = raw == null ? null : m.speed ? speedIn(raw, unit) : raw;
            const st = st0 && m.speed ? statsIn(st0, unit) : st0;
            const u = m.speed ? ` ${unitLabel(unit)}` : "°";
            const status = judgeRange(v, st);
            return (
              <div key={m.key} className="card-inset flex flex-col gap-2 p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-lab text-ink-2">{m.label}</span>
                  <EvidenceBadge kind={m.kind} />
                </div>
                <p className="font-mono text-h2 tabular-nums text-ink">
                  {v == null ? "—" : fixedNum(v, 1)}
                  {v != null && <span className="ml-1 text-sup font-normal text-ink-3">{u.trim()}</span>}
                </p>
                <RangeBar value={v} stats={st} width={200} format={(x) => `${fixedNum(x, 1)}${u}`} />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  {status ? <StatusMark status={status} /> : <span className="text-sup text-ink-3">값 없음</span>}
                  {st && <span className="font-mono text-sup tabular-nums text-ink-3">중앙값 {fixedNum(st.med, 1)}{u.trim() === "°" ? "°" : ""}</span>}
                </div>
                <p className="text-sup text-ink-3">{m.hint}</p>
              </div>
            );
          })}
        </div>
      )}
    </Card>
  );
}
