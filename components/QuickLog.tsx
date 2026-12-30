"use client";

// 빠른 기록: 영상 없이 공 하나마다 칸 · 결과를 탭해서 남김. 약점 · 강점 지도와 제구 지도의 재료
// 타자: 칸 탭 → 결과 탭(저장). 투수: 노린 칸 탭 → 들어간 칸 탭(저장). 손 · 상황 · 구종은 직전 값 유지
// 화면을 연 동안 같은 역할로 남긴 기록은 같은 묶음(captureId)과 순서(repIndex)를 가짐. 역할을 바꾸면 새 묶음
// 화면 구성(시안 9분할 존 카드): 기록 대상 세그먼트 → 기록 조건 줄 → 1 칸 패드 · 2 결과 → 저장 · 동기화 상태 줄

import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { cloudLines, nextCloudNote, padCounts, politeReason } from "@/lib/field";
import { prefsServerSnapshot, prefsSnapshot, setPrefs, subscribePrefs, type LogPrefs } from "@/lib/prefs";
import {
  newId,
  recordsError,
  recordsServerSnapshot,
  recordsSnapshot,
  removeRecord,
  saveCloud,
  subscribeRecords,
  syncCloud,
  today,
  upsertLocal,
  type PitchContext,
  type SessionRecord,
  type Zone,
} from "@/lib/session";
import { afterSave, afterUndo, choose, withRole, type Run } from "@/lib/quicklog";
import { singleFlight } from "@/lib/sync";
import { toast } from "./overlays";
import ZonePad, { zoneName } from "./ZonePad";
import { Button, Card, ErrorState, Segmented, Spinner, buttonClass, cx } from "./ui";

type Result = { key: string; label: string; swing: NonNullable<PitchContext["swingResult"]>; quality: PitchContext["contactQuality"] };
const RESULTS: Result[] = [
  { key: "take", label: "지켜봄", swing: "take", quality: null },
  { key: "whiff", label: "헛스윙", swing: "whiff", quality: null },
  { key: "foul", label: "파울", swing: "foul", quality: null },
  { key: "weak", label: "약한 타구", swing: "in_play", quality: "weak" },
  { key: "medium", label: "보통 타구", swing: "in_play", quality: "medium" },
  { key: "hard", label: "강한 타구", swing: "in_play", quality: "hard" },
];

const PITCH_OPTS: { value: LogPrefs["pitchType"]; label: string }[] = [
  { value: "fastball", label: "직구" },
  { value: "breaking", label: "변화구" },
  { value: "offspeed", label: "체인지업 · 포크" },
  { value: "unknown", label: "모름" },
];
const SETTING_OPTS: { value: LogPrefs["setting"]; label: string }[] = [
  { value: "machine", label: "머신" },
  { value: "live", label: "라이브" },
  { value: "game", label: "경기" },
];

// 클라우드 호출이 예외로 끝난 경우의 사유(라이브러리는 실패를 값으로 돌려주지만, 예외도 기기 기록과 무관하게 안내만 함)
const CLOUD_THROWN = "클라우드 작업 중 오류가 생겼어요.";

export default function QuickLog() {
  const prefs = useSyncExternalStore(subscribePrefs, prefsSnapshot, prefsServerSnapshot);
  const records = useSyncExternalStore(subscribeRecords, recordsSnapshot, recordsServerSnapshot);
  // 묶음 상태(lib/quicklog.ts). 역할이 바뀌면(이 화면 · 다른 탭) 새 묶음: 묶음 id · 순서 · 되돌리기 대상 · 고른 칸 새로 시작
  // 고른 칸(zone · intended)도 묶음 상태에 둠. 저장 완료는 묶음 번호 · 선택 횟수가 그대로일 때만 칸을 비움
  const [run, setRun] = useState<Run<SessionRecord, Zone>>({ role: prefs.role, n: 0, count: 0, last: null, zone: null, intended: null, sel: 0 });
  if (run.role !== prefs.role) setRun(withRole(run, prefs.role));
  const { zone, intended } = run;
  const setZone = (z: Zone) => setRun((r) => choose(r, { zone: z }));
  const setIntended = (z: Zone | null) => setRun((r) => choose(r, { intended: z }));
  // 묶음 id는 첫 저장 때 만듦(렌더 중 난수 생성은 사전 렌더와 충돌). 묶음 번호가 바뀌면 새 id
  const captureRef = useRef<{ n: number; id: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const storeError = useSyncExternalStore(subscribeRecords, recordsError, () => null);
  // 저장 · 되돌리기 잠금. 진행 중 연타는 새로 실행하지 않음(같은 공 2건 저장 막기)
  const lock = useRef(singleFlight((job: () => Promise<void>) => job()));
  const [busy, setBusy] = useState(false);
  // 저장 · 되돌리기 동안 결과 버튼이 잠기면 키보드 초점이 페이지 맨 앞으로 빠짐. 끝나면 칸 패드 첫 칸으로 되돌림
  // 잠금이 풀린 때만 되돌림. 화면을 처음 열 때(busy 처음 false)는 초점을 옮기지 않음(머리 · 주 메뉴 건너뜀 방지)
  const padRef = useRef<HTMLDivElement>(null);
  const wasBusy = useRef(false);
  useEffect(() => {
    const released = wasBusy.current && !busy;
    wasBusy.current = busy;
    if (!released || document.activeElement !== document.body) return;
    padRef.current?.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus({ preventScroll: true });
  }, [busy]);
  const exclusive = (job: () => Promise<void>) =>
    void lock.current(async () => {
      setBusy(true);
      try {
        await job();
      } finally {
        setBusy(false);
      }
    });

  // 화면을 열 때 한 번 클라우드와 맞춤(지난번에 못 올린 기록 올리기). 실패해도 기기 기록은 그대로, 사유는 화면에 표시
  const [syncNote, setSyncNote] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    void syncCloud()
      .then((s) => {
        if (alive && !s.ok) setSyncNote(s.reason);
      })
      .catch(() => {
        if (alive) setSyncNote(CLOUD_THROWN);
      });
    return () => {
      alive = false;
    };
  }, []);
  // 마지막 클라우드 저장 안내(lib/field.ts nextCloudNote: 건너뜀은 유지, 업로드 성공만 지움). 화면을 닫은 뒤 도착한 결과는 버림
  const [cloudNote, setCloudNote] = useState<string | null>(null);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const batter = prefs.role === "batter";
  const last = run.last;
  const motion = batter ? "swing" : "pitch";
  const todayCount = records.filter((r) => r.source === "manual" && r.motion === motion && r.recordedOn === today()).length;
  const counts = padCounts(records, prefs.role);

  const save = async (ctx: Omit<PitchContext, "setting" | "pitchType">) => {
    const { n, sel } = run;
    if (captureRef.current?.n !== n) captureRef.current = { n, id: newId() };
    const captureId = captureRef.current.id;
    const rec: SessionRecord = {
      id: newId(),
      createdAt: new Date().toISOString(),
      recordedOn: today(),
      label: null,
      source: "manual",
      captureId,
      repIndex: run.count,
      motion,
      side: prefs.side,
      swingKind: batter ? "ball" : null,
      realHz: null,
      fileFps: null,
      frameCount: null,
      detectRate: null,
      poseModel: null,
      algoVersion: null,
      metrics: null,
      pitchSpeedKmh: null,
      exitVeloKmh: null,
      batSpeedKmh: null,
      outcomeSource: null,
      context: { setting: prefs.setting, pitchType: prefs.pitchType, ...ctx },
      note: null,
      cloud: "local",
    };
    let stored: SessionRecord;
    try {
      stored = await upsertLocal(rec);
    } catch {
      setError("이 기기에 저장하지 못했어요. 브라우저 저장 공간을 확인해 주세요.");
      return;
    }
    setError(null);
    setRun((r) => afterSave(r, n, stored, sel));
    // 클라우드는 뒤에서(완료 표시는 saveCloud가 기기 기록이 그대로일 때만 함). 실패한 기록은 다음 동기화 때 다시 올림
    // 저장은 차례로 끝나므로 마지막에 도착한 결과가 마지막 저장의 결과
    void saveCloud(stored)
      .then((c) => {
        if (mounted.current) setCloudNote((prev) => nextCloudNote(prev, c));
      })
      .catch(() => {
        if (mounted.current) setCloudNote(CLOUD_THROWN);
      });
  };

  const undo = async () => {
    const n = run.n;
    if (!last) return;
    try {
      // 기기에서 먼저 지움. 클라우드는 진행 중 저장이 끝난 뒤 차례로 지움(실패하면 다음 동기화가 다시 지움)
      await removeRecord(last.id);
    } catch {
      setError("이 기기에서 지우지 못했어요. 브라우저 저장 공간을 확인한 뒤 되돌리기를 다시 눌러 주세요.");
      return;
    }
    setError(null);
    setRun((r) => afterUndo(r, n, last.id));
    const where = last.context?.zone ? zoneName(last.context.zone) : null;
    toast(where ? `방금 남긴 ${where} 기록을 되돌렸어요.` : "방금 남긴 기록을 되돌렸어요.");
  };

  const pickPitcher = (z: Zone) => {
    // 노린 칸은 존 안만(존 밖 버튼은 비활성). 제구 지도가 존 안 칸별로만 셈
    if (!intended) {
      if (z !== "out") setIntended(z);
    } else exclusive(() => save({ intendedZone: intended, zone: z, swingResult: null, contactQuality: null }));
  };

  const lastText = last
    ? (last.context?.intendedZone ? `노림 ${zoneName(last.context.intendedZone)} → ` : "") +
      (last.context?.zone ? zoneName(last.context.zone) : "—") +
      (last.context?.swingResult
        ? ` · ${RESULTS.find((r) => r.swing === last.context?.swingResult && r.quality === (last.context?.contactQuality ?? null))?.label ?? ""}`
        : "")
    : null;
  const lines = cloudLines(syncNote, cloudNote);

  return (
    <Card as="section" pad="p" className="flex flex-col gap-4" aria-labelledby="quicklog-title">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 basis-[240px]">
          <h2 id="quicklog-title" className="text-h3 text-ink">
            9분할 존 빠른 기록
          </h2>
          <p className="mt-1 text-sup text-ink-3">
            {batter
              ? "공이 들어온 칸과 결과를 차례로 누르면 바로 저장돼요. 영상 없이도 쌓이고, 존 안 50스윙부터 약점 · 강점 지도가 열려요."
              : "노린 칸과 실제로 들어간 칸을 차례로 누르면 저장돼요. 노린 칸별 제구 지도가 쌓여요."}
          </p>
        </div>
        <Segmented
          label="기록 대상"
          value={prefs.role}
          onChange={(role) => setPrefs({ role })}
          options={[
            { value: "batter", label: "타자 스윙" },
            { value: "pitcher", label: "투수 제구" },
          ]}
        />
      </div>

      {/* 기록 조건: 다음 공에도 그대로 씀 */}
      <div role="group" aria-label="기록 조건" className="card-inset flex flex-wrap items-center gap-x-4 gap-y-2.5 px-3 py-2.5">
        <Cond label={batter ? "타석" : "던지는 손"}>
          <Segmented
            label={batter ? "타석" : "던지는 손"}
            value={prefs.side}
            onChange={(side) => setPrefs({ side })}
            options={
              batter
                ? [
                    { value: "R", label: "우타" },
                    { value: "L", label: "좌타" },
                  ]
                : [
                    { value: "R", label: "우투" },
                    { value: "L", label: "좌투" },
                  ]
            }
          />
        </Cond>
        <Cond label="상황">
          <Segmented label="상황" value={prefs.setting} onChange={(setting) => setPrefs({ setting })} options={SETTING_OPTS} />
        </Cond>
        <Cond label="구종">
          <Segmented label="구종" value={prefs.pitchType} onChange={(pitchType) => setPrefs({ pitchType })} options={PITCH_OPTS} className="flex-wrap" />
        </Cond>
      </div>

      <div className="grid gap-5 tablet:grid-cols-2 tablet:items-start">
        <div ref={padRef} className="flex flex-col gap-2">
          <Step n={1} on={batter ? !zone : !intended} done={batter ? !!zone : !!intended}>
            {batter ? "공이 들어온 칸" : "노린 칸"}
          </Step>
          {batter ? (
            <ZonePad label="공이 들어온 칸" value={zone} onPick={setZone} count={(z) => counts[z] ?? 0} />
          ) : (
            <ZonePad
              label={intended ? "실제로 들어간 칸" : "노린 칸"}
              value={null}
              onPick={pickPitcher}
              outDisabled={!intended}
              note={(z) => (z === intended ? "노림" : null)}
              count={intended ? undefined : (z) => counts[z] ?? 0}
            />
          )}
          <p className="text-[11px] text-ink-3">{batter ? "칸 숫자는 그 칸에 남긴 기록 수예요(타자 기준 몸쪽 · 바깥쪽)." : intended ? "노린 칸은 금색 ‘노림’으로 보여요." : "칸 숫자는 그 칸을 노린 투구 수예요."}</p>
        </div>

        <div className="flex flex-col gap-2">
          <Step n={2} on={batter ? !!zone : !!intended} done={false}>
            {batter ? "결과 · 누르면 바로 저장" : "실제로 들어간 칸 · 누르면 바로 저장"}
          </Step>
          {batter ? (
            <>
              <div role="group" aria-label="결과" className="grid grid-cols-3 gap-1.5">
                {RESULTS.map((r) => (
                  <button
                    key={r.key}
                    type="button"
                    disabled={!zone || busy}
                    onClick={() => zone && exclusive(() => save({ zone, swingResult: r.swing, contactQuality: r.quality, intendedZone: null }))}
                    className={cx(buttonClass({ variant: "secondary" }), "h-12 w-full px-1 text-[13px] whitespace-normal")}
                  >
                    {r.label}
                  </button>
                ))}
              </div>
              <p className="text-sup text-ink-3" aria-live="polite">
                {zone ? (
                  <>
                    <span className="font-semibold text-ink">{zoneName(zone)}</span> 선택됨 · 결과를 누르면 저장돼요.
                  </>
                ) : (
                  "먼저 공이 들어온 칸을 눌러 주세요."
                )}
              </p>
            </>
          ) : (
            <div className="card-inset flex flex-col gap-2 p-3.5" aria-live="polite">
              <span className="text-sup text-ink-3">노린 칸</span>
              <p className="text-h3 text-ink">{intended ? zoneName(intended) : "—"}</p>
              <p className="text-sup text-ink-3">
                {intended ? "같은 패드에서 실제로 들어간 칸(존 밖 포함)을 누르면 저장돼요." : "먼저 패드에서 노린 칸을 눌러 주세요. 노린 칸은 존 안만 고를 수 있어요."}
              </p>
              {intended && (
                <Button size="sm" variant="ghost" className="self-start" onClick={() => setIntended(null)}>
                  노린 칸 다시 고르기
                </Button>
              )}
            </div>
          )}

          {/* 이번 기록: 오늘 개수 · 방금 남긴 공 · 되돌리기(결과 버튼 가까이) */}
          <div className="card-inset mt-1 flex flex-col gap-2 px-3.5 py-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-sup tabular-nums text-ink-2">
                오늘 {batter ? "타격" : "투구"} 기록 <span className="font-mono font-semibold text-ink">{todayCount}</span>건
                {run.count > 0 && <span className="text-ink-3"> · 이번에 {run.count}건</span>}
              </p>
              <Spinner className={busy ? undefined : "invisible"} />
            </div>
            <p className="min-h-[18px] text-sup text-ink-3" aria-live="polite">
              {lastText ? (
                <>
                  방금 <span className="text-ink">{lastText}</span>
                </>
              ) : (
                "이번에 남긴 기록은 아직 없어요."
              )}
            </p>
            <Button size="sm" disabled={!last || busy} onClick={() => exclusive(undo)} className="self-start">
              방금 기록 되돌리기
            </Button>
          </div>
        </div>
      </div>

      {/* 저장 · 동기화 상태 줄 */}
      <div className="flex flex-col gap-2 border-t border-line pt-3">
        <div role="status">
          <ul className="flex flex-col gap-1 text-sup text-ink-3">
            {(lines.length ? lines : ["이 기기에 먼저 저장해요. 클라우드와도 자동으로 맞춰요."]).map((l) => (
              <li key={l} className="flex items-start gap-2">
                <span className={cx("dot mt-[5px]", lines.length ? "bg-range-edge" : "bg-ink-3")} aria-hidden="true" />
                {l}
              </li>
            ))}
          </ul>
        </div>
        {error && <ErrorState title={error} />}
        {storeError && <ErrorState title="이 기기 기록을 읽지 못했어요" detail={politeReason(storeError)} />}
      </div>
    </Card>
  );
}

function Cond({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-sup text-ink-3">{label}</span>
      {children}
    </div>
  );
}

// 단계 표시: 지금 할 단계는 밝게, 끝난 단계는 체크
function Step({ n, on, done, children }: { n: number; on: boolean; done: boolean; children: ReactNode }) {
  return (
    <p className={cx("flex items-center gap-2 text-lab", on ? "text-ink" : "text-ink-3")}>
      <span
        aria-hidden="true"
        className={cx(
          "inline-flex size-5 items-center justify-center rounded-full font-mono text-[11px] font-bold transition-colors duration-150",
          on ? "bg-brand text-on-brand" : done ? "bg-raised text-ink" : "bg-raised text-ink-3",
        )}
      >
        {done ? "✓" : n}
      </span>
      {children}
    </p>
  );
}
