"use client";

// 빠른 가이드 대화상자(헤더 버튼 · ? 키): 단축키 · 근거 라벨 읽는 법 · 야구 용어 사전 12개 · 데이터 출처

import Link from "next/link";
import { useId, useState } from "react";
import { GLOSSARY, GLOSSARY_GROUPS, type GlossaryGroup } from "@/lib/glossary";
import { Dialog } from "./overlays";
import { Chip, EvidenceBadge, Kbd } from "./ui";

const SHORTCUTS: { label: string; keys: string[] }[] = [
  { label: "동작 재생 / 일시정지", keys: ["Space"] },
  { label: "한 프레임씩 앞뒤로 이동", keys: ["←", "→"] },
  { label: "번호 검색 바로가기", keys: ["/"] },
  { label: "속도 단위 전환", keys: ["U"] },
  { label: "빠른 가이드 열기 · 닫기", keys: ["?"] },
];

const EVIDENCE = [
  { kind: "실측", body: "센서 · 레이더 · 힘판 장비로 직접 잰 값 (구속, 타구 속도, 지면 반력)" },
  { kind: "계산", body: "실측 마커 좌표로 계산한 값 (부위별 회전 순서, 분리각, 어택 앵글)" },
  { kind: "추정", body: "스마트폰 영상 1개나 표준 신체 질량 비율로 추론한 값" },
] as const;

export default function GuideDialog({ open, onClose, counts }: { open: boolean; onClose: () => void; counts: { pitch: number; swing: number } }) {
  const titleId = useId();
  const [group, setGroup] = useState<GlossaryGroup | "all">("all");
  const terms = GLOSSARY.filter((g) => group === "all" || g.group === group);
  const total = (counts.pitch + counts.swing).toLocaleString("ko-KR");

  return (
    <Dialog open={open} onClose={onClose} labelledBy={titleId}>
      <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-[18px]">
        <div>
          <h1 id={titleId} className="text-h3">
            Baseball Chain 빠른 가이드
          </h1>
          <p className="mt-0.5 text-sup text-ink-3">단축키 · 근거 라벨 · 야구 용어 사전</p>
        </div>
        <form method="dialog">
          <button type="submit" className="btn btn-g btn-sm" aria-label="가이드 닫기">
            닫기 ✕
          </button>
        </form>
      </div>

      <div className="flex flex-col gap-5 overflow-y-auto overscroll-contain p-5">
        <section className="flex flex-col gap-2" aria-labelledby={`${titleId}-keys`}>
          <h2 id={`${titleId}-keys`} className="text-h4">
            키보드 단축키
          </h2>
          <div className="grid grid-cols-2 gap-2 max-tablet:grid-cols-1">
            {SHORTCUTS.map((s) => (
              <div key={s.label} className="card-inset flex items-center justify-between gap-2 px-3 py-2">
                <span className="text-ink-2">{s.label}</span>
                <span className="flex gap-1">
                  {s.keys.map((k) => (
                    <Kbd key={k}>{k}</Kbd>
                  ))}
                </span>
              </div>
            ))}
          </div>
          <p className="text-sup text-ink-3">Space와 ← →는 3D 동작 비교 화면에서 써요. 입력칸에 글을 쓰는 동안에는 단축키가 꺼져요.</p>
        </section>

        <section className="flex flex-col gap-2" aria-labelledby={`${titleId}-ev`}>
          <h2 id={`${titleId}-ev`} className="text-h4">
            근거 라벨 읽는 법
          </h2>
          <div className="flex flex-col gap-1.5">
            {EVIDENCE.map((e) => (
              <div key={e.kind} className="card-inset flex items-center gap-3 px-3 py-2.5">
                <EvidenceBadge kind={e.kind} />
                <span className="text-ink-2">{e.body}</span>
              </div>
            ))}
          </div>
        </section>

        <section className="flex flex-col gap-2" aria-labelledby={`${titleId}-terms`}>
          <h2 id={`${titleId}-terms`} className="text-h4">
            야구 용어 사전
          </h2>
          <div role="group" aria-label="용어 분류" className="flex flex-wrap gap-1.5">
            {GLOSSARY_GROUPS.map((g) => (
              <Chip key={g.key} pressed={group === g.key} neutral={g.key === "all"} onClick={() => setGroup(g.key)}>
                {g.label}
              </Chip>
            ))}
          </div>
          <dl className="flex flex-col">
            {terms.map((t) => (
              <div key={t.term} className="flex flex-col gap-1 border-b border-line py-2.5 last:border-b-0">
                <dt className="flex items-center justify-between gap-2">
                  <span className="text-h4 text-ink">{t.term}</span>
                  <EvidenceBadge kind={t.evidence} />
                </dt>
                <dd className="text-ink-2">{t.body}</dd>
                <dd className="text-sup text-ink-3">이렇게는 쓰지 않아요: {t.avoid}</dd>
              </div>
            ))}
          </dl>
        </section>

        <Link href="/guide" className="link self-start font-semibold">
          사용 안내 전체 보기
        </Link>

        <section className="flex flex-col gap-2" aria-labelledby={`${titleId}-src`}>
          <h2 id={`${titleId}-src`} className="text-h4">
            데이터 출처
          </h2>
          <p className="text-sup leading-relaxed text-ink-3">
            Driveline Baseball OpenBiomechanics Project(CC BY-NC-SA 4.0)의 공개 모션캡처 데이터 {total}건(투구 {counts.pitch}구 · 타격 {counts.swing}스윙)을 써요. 원본
            라이선스상 프로 구단 직원은 별도 허가 없이 쓸 수 없어요.
          </p>
          <p className="text-sup leading-relaxed text-ink-3">
            3D 사람 모델은 MakeHuman(CC0), 영상 3D 보정은 MotionBERT(Apache-2.0, Human3.6M 학습 가중치 · 비상업 연구용)를 써요.
          </p>
        </section>
      </div>
    </Dialog>
  );
}
