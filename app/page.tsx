// 개요(홈): 히어로 · 사용자 세 그룹 · 숫자를 읽는 네 가지 표시 · 화면 바로가기
// 숫자는 모두 OBP 데이터(chain-ref + bat-ref)에서 계산. 고정 숫자 없음

import type { CSSProperties, ReactNode } from "react";
import ChainStrip from "@/components/ChainStrip";
import { GuideButton } from "@/components/HeaderUtils";
import { TermTip } from "@/components/overlays";
import RangeBar from "@/components/RangeBar";
import { Speed } from "@/components/Speed";
import { Badge, ButtonLink, CardLink, Container, EvidenceBadge, ORDER_LABELS, StatusMark, TableRegion } from "@/components/ui";
import { DEFAULT_TRIAL } from "@/lib/nav";
import { calcStats, chainFunnel, getPeerCohort, judgeRange, shortId, type ObpRow } from "@/lib/obp";
import { OBP } from "@/lib/obp-data";
import { SAMPLE_TRIALS } from "@/lib/trial";

const HERO_BG: CSSProperties = {
  padding: 28,
  background: "linear-gradient(145deg, rgba(215,25,47,0.11) 0%, rgba(14,14,20,0.96) 44%, rgba(14,14,20,0.99) 100%)",
};

const pct = (a: number, b: number) => Math.round((a / b) * 100);
const fmtCount = (n: number) => n.toLocaleString("ko-KR");

function chainOf(r: ObpRow) {
  return { pelvis: r.pelvis, torso: r.torso, arm: r.arm, tp: r.tp, at: r.at };
}

export default function Home() {
  const total = OBP.pitch.length + OBP.swing.length;
  const pitchFunnel = chainFunnel(OBP.pitch);
  const swingFunnel = chainFunnel(OBP.swing);

  // 대표 투구와 그 비교군(같은 리그 + 같은 10 km/h 구간)
  const sample = OBP.pitch.find((r) => r.id === DEFAULT_TRIAL) ?? OBP.pitch[0];
  const swingSample = SAMPLE_TRIALS.find((s) => s.id.startsWith("swing-"))?.id ?? OBP.swing[0].id;
  const cohort = getPeerCohort(sample, OBP.pitch);
  const kneeStats = calcStats(cohort.peers.map((r) => r.kneeFoot));
  const kneeStatus = judgeRange(sample.kneeFoot, kneeStats);
  // 같은 비교군 안에서 골반 → 몸통 순서가 가장 크게 뒤집힌 기록
  const reversed = [...cohort.peers].filter((r) => !r.inOrder).sort((a, b) => a.tp - b.tp)[0];

  return (
    <main>
      <Container className="flex flex-col gap-5 pb-20 pt-7">
        {/* 히어로 */}
        <section className="card relative overflow-hidden" style={HERO_BG} aria-labelledby="hero-title">
          <div className="relative flex max-w-[860px] flex-col gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="brand">투구 · 타격 3D 동작 분석</Badge>
              <Badge tone="measured">OBP 실측 {fmtCount(total)}건</Badge>
              <span className="text-sup text-ink-3">
                기준일 {OBP.built} · 투구 {fmtCount(OBP.pitch.length)}구 · 타격 {fmtCount(OBP.swing.length)}스윙
              </span>
            </div>
            <h1 id="hero-title" className="text-d1 text-ink">
              기준이 보이는 숫자,
              <br />
              현장에서 바로 읽히는 힘 전달 분석
            </h1>
            <p className="max-w-[740px] text-[15px] leading-[1.65] text-ink-2">
              모션캡처와 힘판으로 잰 투구 · 타격 {fmtCount(total)}건으로 골반에서 손끝까지 힘이 이어지는 순서를 보여 줘요. 같은 리그 · 같은 구속대
              비교군의 기준 범위(10~90%)에 내 동작을 겹쳐서{" "}
              <strong className="font-semibold text-ink">힘이 어디서 만들어져 어디로 넘어가는지 5초 안에 파악</strong>할 수 있어요.
            </p>
            <div className="mt-1 flex flex-wrap gap-2">
              <ButtonLink href="/explore" variant="primary">
                동작 탐색 시작하기 →
              </ButtonLink>
              <ButtonLink href={`/trial/${sample.id}`}>대표 투구 #{shortId(sample.id)} 분석 보기</ButtonLink>
              <ButtonLink href={`/trial/${swingSample}`}>대표 타격 #{shortId(swingSample)} 스윙 보기</ButtonLink>
            </div>
          </div>
        </section>

        {/* 사용자 세 그룹 */}
        <section className="flex flex-col gap-3" aria-labelledby="persona-title">
          <div>
            <h2 id="persona-title" className="text-h2 text-ink">
              누가, 어떻게 쓰나요?
            </h2>
            <p className="mt-0.5 text-sup text-ink-3">선수 · 코치 · 야구팬이 현장에서 움직이는 순서대로 화면을 이어 두었어요.</p>
          </div>
          <div className="grid grid-cols-3 gap-4 max-tablet:grid-cols-1">
            <CardLink href={`/trial/${sample.id}`} className="gap-3">
              <span className="flex items-center justify-between gap-2">
                <Badge tone="brand">선수 · 투수 / 타자</Badge>
                <span className="text-sup text-ink-3">불펜 · 타격 훈련 직후</span>
              </span>
              <h3 className="text-h3 text-ink">내 구속대 기준과 견줘 보기</h3>
              <p className="text-[13px] text-ink-2">
                <Speed kmh={sample.kmh} />
                라는 숫자만 보지 않고, 같은 구속대 비교군 기록 {cohort.peers.length}건의 기준 범위(10~90%)와 내 동작을 겹쳐 어디가 다른지 바로
                확인해요.
              </p>
              <Tags items={["기준 범위 비교", "코칭(선수 사이 연관)", "영상 진단"]} />
            </CardLink>
            <CardLink href="/explore" className="gap-3">
              <span className="flex items-center justify-between gap-2">
                <Badge>코치 · 감독 / 파트 코치</Badge>
                <span className="text-sup text-ink-3">선수 피드백 · 패턴 점검</span>
              </span>
              <h3 className="text-h3 text-ink">순서 역전 패턴 선별 &amp; 1:1 맞비교</h3>
              <p className="text-[13px] text-ink-2">
                리그 · 투타 · 구속대로 좁히고 순서 역전 동작만 골라낸 뒤, 두 선수의 힘 전달 타임라인과 3D 체인 모션을 나란히 틀어 놓고 바로 피드백해요.
              </p>
              <Tags items={["선수별 대표 1건", "1:1 맞비교", "열지도 드릴다운"]} />
            </CardLink>
            <CardLink href="/analyze" className="gap-3">
              <span className="flex items-center justify-between gap-2">
                <Badge>야구팬 · 동호인 / 사회인야구</Badge>
                <span className="text-sup text-ink-3">경기 관전 · 취미 연습</span>
              </span>
              <h3 className="text-h3 text-ink">어려운 역학을 쉬운 야구 말로 체감</h3>
              <p className="text-[13px] text-ink-2">
                ‘상·하체 분리각’, ‘앞다리 버팀’ 같은 용어를 눌러 바로 이해하고, 슬로모션 타임라인을 넘기며 하체 → 상체 → 팔로 이어지는 힘 전달 흐름을 눈으로 익혀요.
              </p>
              <Tags items={["용어 설명", "km/h ↔ mph 전환", "9분할 존 기록"]} />
            </CardLink>
          </div>
        </section>

        {/* 숫자를 읽는 네 가지 표시 */}
        <section className="card overflow-hidden" aria-labelledby="read-title">
          <div className="card-p pb-3">
            <h2 id="read-title" className="text-h2 text-ink">
              한눈에 읽는 네 가지 표시
            </h2>
            <p className="mt-1 text-sup text-ink-3">
              모든 화면이 같은 표시 규칙을 써요. 예시는 대표 투구 #{shortId(sample.id)}와 같은 비교군 기록으로 그렸어요.
            </p>
          </div>
          <TableRegion label="화면 표시 규칙과 실제 예시">
            <table className="tbl tbl-responsive">
              <caption className="sr-only">화면 표시 규칙과 실제 예시</caption>
              <thead>
                <tr>
                  <th scope="col" className="w-[18%]">
                    표시
                  </th>
                  <th scope="col" className="w-[40%]">
                    무엇을 보나요
                  </th>
                  <th scope="col" className="w-[30%]">
                    실제 예시
                  </th>
                  <th scope="col" className="w-[12%]">
                    <span className="sr-only">바로 확인</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td data-label="표시">
                    <strong className="text-h4">힘 전달 타임라인</strong>
                  </td>
                  <Explain>
                    손이 가장 빠른 순간을 0 ms로 두고 골반 · 몸통 · 팔이 언제 최고 속도에 닿았는지 찍어요. 붙은 점은 위아래로 가르고, 순서가 뒤집힌 구간은 코랄 점선으로
                    이어요.
                  </Explain>
                  <td data-label="실제 예시" className="py-3">
                    <span className="flex flex-col gap-2">
                      <span className="flex items-center gap-1.5 text-sup text-ink-3">
                        <EvidenceBadge kind="계산" />
                        부위별 최고 속도 시점
                      </span>
                      <Example id={sample.id} mark={<StatusMark status="in" labels={ORDER_LABELS} />}>
                        <ChainStrip chain={chainOf(sample)} inOrder={sample.inOrder} motion="pitch" />
                      </Example>
                      {reversed && (
                        <Example id={reversed.id} mark={<StatusMark status="out" labels={ORDER_LABELS} />}>
                          <ChainStrip chain={chainOf(reversed)} inOrder={reversed.inOrder} motion="pitch" />
                        </Example>
                      )}
                    </span>
                  </td>
                  <td>
                    <ButtonLink href="/explore" variant="ghost" size="sm">
                      탐색 →
                    </ButtonLink>
                  </td>
                </tr>
                <tr>
                  <td data-label="표시">
                    <strong className="text-h4">기준 범위 판정</strong>
                  </td>
                  <Explain>
                    비교군 가운데 80%(10~90%)를 회색 막대로, 중앙값을 세로 눈금으로 깔고 내 값을 점으로 올려요. 색 · 모양 · 글자를 함께 써서 ‘나쁨’ 대신 위치만
                    알려 줘요.
                  </Explain>
                  <td data-label="실제 예시" className="py-3">
                    <span className="flex flex-col gap-1.5">
                      <span className="flex flex-wrap items-center gap-1.5 text-sup text-ink-3">
                        <EvidenceBadge kind="계산" />
                        <TermTip term="knee">착지 시 앞무릎 각도</TermTip> <span className="font-mono text-ink">{sample.kneeFoot?.toFixed(1)}°</span>{" "}
                        {kneeStats && (
                          <span className="font-mono">
                            (비교군 {kneeStats.p10.toFixed(1)}~{kneeStats.p90.toFixed(1)}°)
                          </span>
                        )}
                      </span>
                      <span className="flex flex-wrap items-center gap-3">
                        <RangeBar value={sample.kneeFoot} stats={kneeStats} width={200} format={(v) => `${v.toFixed(1)}°`} />
                        {kneeStatus && <StatusMark status={kneeStatus} />}
                      </span>
                    </span>
                  </td>
                  <td>
                    <ButtonLink href={`/trial/${sample.id}`} variant="ghost" size="sm">
                      비교 →
                    </ButtonLink>
                  </td>
                </tr>
                <tr>
                  <td data-label="표시">
                    <strong className="text-h4">근거 라벨</strong>
                  </td>
                  <Explain>장비로 직접 잰 값은 실측, 실측 좌표로 구한 값은 계산, 영상 · 모델로 추론한 값은 추정으로 나눠요. 추정치는 단정하지 않아요.</Explain>
                  <td data-label="실제 예시" className="py-3">
                    <span className="flex flex-wrap items-center gap-1.5">
                      <EvidenceBadge kind="실측" />
                      <span className="text-sup text-ink-3">구속</span>
                      <EvidenceBadge kind="계산" />
                      <span className="text-sup text-ink-3">분리각</span>
                      <EvidenceBadge kind="추정" />
                      <span className="text-sup text-ink-3">영상 진단</span>
                    </span>
                  </td>
                  <td>
                    <GuideButton className="btn btn-g btn-sm">가이드 →</GuideButton>
                  </td>
                </tr>
                <tr>
                  <td data-label="표시">
                    <strong className="text-h4">정상 연쇄 비율</strong>
                  </td>
                  <Explain>
                    골반이 몸통보다, 몸통이 팔보다 먼저 최고 속도에 닿은 기록의 비율이에요. 같은 프레임(0 ms 차)은 순서를 지킨 것으로 세요.
                  </Explain>
                  <td data-label="실제 예시" className="py-3">
                    <span className="flex flex-col gap-2">
                      <span className="flex items-center gap-1.5 text-sup text-ink-3">
                        <EvidenceBadge kind="계산" />
                        정상 연쇄 비율
                      </span>
                      <FunnelBar label="투구" count={pitchFunnel.stage3} total={pitchFunnel.total} unit="구" />
                      <FunnelBar label="타격" count={swingFunnel.stage3} total={swingFunnel.total} unit="스윙" />
                    </span>
                  </td>
                  <td>
                    <ButtonLink href="/patterns" variant="ghost" size="sm">
                      패턴 →
                    </ButtonLink>
                  </td>
                </tr>
              </tbody>
            </table>
          </TableRegion>
        </section>

        {/* 화면 바로가기 */}
        <nav aria-label="화면 바로가기" className="grid grid-cols-4 gap-3 max-desktop:grid-cols-2">
          {[
            { n: "01", t: "동작 탐색", d: `${fmtCount(total)}건 필터 · 정렬`, href: "/explore" },
            { n: "02", t: "동작 비교 · 3D", d: "체인 플레이어 · 1:1 비교", href: `/trial/${sample.id}` },
            { n: "03", t: "연쇄 패턴 분석", d: "단계별 통과율 · 리그 × 구속대 열지도", href: "/patterns" },
            { n: "04", t: "영상 진단 · 기록", d: "촬영 분석 · 9분할 존 패드", href: "/analyze" },
          ].map((s) => (
            <CardLink key={s.n} href={s.href} pad="sm" className="gap-1">
              <span className="font-mono text-sup tabular-nums text-ink-3">{s.n}</span>
              <span className="text-h4 text-ink">{s.t}</span>
              <span className="text-sup text-ink-3">{s.d}</span>
            </CardLink>
          ))}
        </nav>
      </Container>
    </main>
  );
}

function Tags({ items }: { items: string[] }) {
  return (
    <span className="mt-auto flex flex-wrap gap-1.5 pt-1.5">
      {items.map((t) => (
        <Badge key={t}>{t}</Badge>
      ))}
    </span>
  );
}

function Explain({ children }: { children: ReactNode }) {
  return (
    <td data-label="무엇을 보나요" className="whitespace-normal py-3 text-ink-2">
      {children}
    </td>
  );
}

function Example({ id, mark, children }: { id: string; mark: ReactNode; children: ReactNode }) {
  return (
    <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
      {children}
      <span className="font-mono text-sup tabular-nums text-ink-3">#{shortId(id)}</span>
      {mark}
    </span>
  );
}

function FunnelBar({ label, count, total, unit }: { label: string; count: number; total: number; unit: string }) {
  const p = pct(count, total);
  return (
    <span className="grid grid-cols-[32px_minmax(0,1fr)_auto] items-center gap-2.5">
      <span className="text-[13px] text-ink-2">{label}</span>
      <span className="h-2 overflow-hidden rounded-full bg-raised">
        <span className="block h-full rounded-full bg-brand" style={{ width: `${p}%` }} />
      </span>
      <span className="font-mono text-[13px] font-semibold tabular-nums text-ink">
        {p}% <span className="font-normal text-ink-3">({fmtCount(count)}/{fmtCount(total)}{unit})</span>
      </span>
    </span>
  );
}
