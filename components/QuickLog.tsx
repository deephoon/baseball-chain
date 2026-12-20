"use client";

// 빠른 기록: 영상 없이 공 하나마다 칸·결과를 탭해서 남김. 약점·강점 지도와 제구 지도의 재료
// 타자: 칸 탭 → 결과 탭(저장). 투수: 노린 칸 탭 → 들어간 칸 탭(저장). 구종·상황은 직전 값 유지
// 화면을 연 동안 같은 역할로 남긴 기록은 같은 묶음(captureId)과 순서(repIndex)를 가짐. 역할을 바꾸면 새 묶음

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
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
import ZonePad, { zoneName } from "./ZonePad";
import { Button, Card, CardHeader, Segmented, cx } from "./ui";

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
  { value: "offspeed", label: "체인지업·포크" },
  { value: "unknown", label: "모름" },
];
const SETTING_OPTS: { value: LogPrefs["setting"]; label: string }[] = [
  { value: "machine", label: "머신" },
  { value: "live", label: "라이브" },
  { value: "game", label: "경기" },
];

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
    void syncCloud().then((s) => {
      if (alive && !s.ok) setSyncNote(s.reason);
    });
    return () => {
      alive = false;
    };
  }, []);
  // 마지막 클라우드 저장 실패 사유(성공 · 지운 기록 건너뜀이면 지움). 화면을 닫은 뒤 도착한 결과는 버림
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
      setError("이 기기에 저장하지 못했습니다. 브라우저 저장 공간을 확인하세요.");
      return;
    }
    setError(null);
    setRun((r) => afterSave(r, n, stored, sel));
    // 클라우드는 뒤에서(완료 표시는 saveCloud가 기기 기록이 그대로일 때만 함). 실패한 기록은 다음 동기화 때 다시 올림
    // 저장은 차례로 끝나므로 마지막에 도착한 결과가 마지막 저장의 결과
    void saveCloud(stored).then((c) => {
      if (mounted.current) setCloudNote(c.ok ? null : c.reason);
    });
  };

  const undo = async () => {
    const n = run.n;
    if (!last) return;
    try {
      // 기기에서 먼저 지움. 클라우드는 진행 중 저장이 끝난 뒤 차례로 지움(실패하면 다음 동기화가 다시 지움)
      await removeRecord(last.id);
    } catch {
      setError("이 기기에서 지우지 못했습니다. 브라우저 저장 공간을 확인한 뒤 다시 되돌리기를 누르세요.");
      return;
    }
    setError(null);
    setRun((r) => afterUndo(r, n, last.id));
  };

  const pickPitcher = (z: Zone) => {
    // 노린 칸은 존 안만(존 밖 버튼은 비활성). 제구 지도가 존 안 칸별로만 셈
    if (!intended) {
      if (z !== "out") setIntended(z);
    } else exclusive(() => save({ intendedZone: intended, zone: z, swingResult: null, contactQuality: null }));
  };

  return (
    <Card as="section">
      <CardHeader
        title="빠른 기록"
        hint={
          batter
            ? "공이 들어온 칸을 누르고 결과를 누르면 바로 저장됩니다. 영상 없이도 쌓이고, 50스윙부터 약점·강점 지도가 열립니다."
            : "노린 칸을 누르고, 실제로 들어간 칸을 누르면 저장됩니다. 칸별 제구 지도가 쌓입니다."
        }
        right={
          <Segmented
            label="역할"
            value={prefs.role}
            onChange={(role) => setPrefs({ role })}
            options={[{ value: "batter", label: "타자" }, { value: "pitcher", label: "투수" }]}
          />
        }
      />
      <div className="grid gap-5 px-4 pb-4 pt-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] md:px-5 md:pb-5">
        <div className="flex flex-col items-start gap-3 text-xs text-ink-3">
          <div className="flex flex-col items-start gap-1">
            {batter ? "타석" : "던지는 손"}
            <Segmented label={batter ? "타석" : "던지는 손"} value={prefs.side} onChange={(side) => setPrefs({ side })} options={batter ? [{ value: "R", label: "우타" }, { value: "L", label: "좌타" }] : [{ value: "R", label: "오른손" }, { value: "L", label: "왼손" }]} />
          </div>
          <div className="flex flex-col items-start gap-1">
            상황
            <Segmented label="상황" value={prefs.setting} onChange={(setting) => setPrefs({ setting })} options={SETTING_OPTS} />
          </div>
          <div className="flex flex-col items-start gap-1">
            구종
            <Segmented label="구종" value={prefs.pitchType} onChange={(pitchType) => setPrefs({ pitchType })} options={PITCH_OPTS} className="flex-wrap" />
          </div>
          <p className="mt-1 tabular-nums text-ink-2">
            오늘 {batter ? "타격" : "투구"} 기록 <span className="font-semibold text-ink">{todayCount}</span>개
            {run.count > 0 && <span className="text-ink-3"> · 이번 묶음 {run.count}개</span>}
          </p>
          {last && (
            <div className="flex flex-wrap items-center gap-2 text-ink-2">
              <span>
                방금: {last.context?.intendedZone ? `노림 ${zoneName(last.context.intendedZone)} → ` : ""}
                {last.context?.zone ? zoneName(last.context.zone) : "—"}
                {last.context?.swingResult ? ` · ${RESULTS.find((r) => r.swing === last.context?.swingResult && r.quality === (last.context?.contactQuality ?? null))?.label ?? ""}` : ""}
              </span>
              <Button size="sm" disabled={busy} onClick={() => exclusive(undo)}>되돌리기</Button>
            </div>
          )}
          {error && <p role="alert" className="font-medium text-ink">{error}</p>}
          {storeError && <p role="alert" className="font-medium text-ink">{storeError}</p>}
          {syncNote && <p>클라우드와 맞추지 못함 · {syncNote} 기기 기록은 그대로 남아 있습니다.</p>}
          {cloudNote && <p>클라우드에 올리지 못함 · {cloudNote} 기기 기록은 그대로 남아 있고, 다음 동기화 때 다시 올립니다.</p>}
        </div>

        <div className="flex flex-col gap-3">
          {batter ? (
            <>
              <ZonePad label="공이 들어온 칸" value={zone} onPick={setZone} />
              <div role="group" aria-label="결과" className="grid grid-cols-3 gap-1.5">
                {RESULTS.map((r) => (
                  <button
                    key={r.key}
                    type="button"
                    disabled={!zone || busy}
                    onClick={() => zone && exclusive(() => save({ zone, swingResult: r.swing, contactQuality: r.quality, intendedZone: null }))}
                    className={cx(
                      "h-12 rounded-lg text-sm font-medium ring-1 ring-inset transition-[background-color,color,transform] duration-150 active:scale-[0.97]",
                      zone && !busy ? "bg-raised text-ink ring-line-strong hover:bg-ink hover:text-canvas" : "cursor-not-allowed bg-canvas/40 text-ink-3 ring-line",
                    )}
                  >
                    {r.label}
                  </button>
                ))}
              </div>
              <p className="text-[11px] text-ink-3">{zone ? `${zoneName(zone)} 선택됨 · 결과를 누르면 저장` : "먼저 칸을 누르세요"}</p>
            </>
          ) : (
            <>
              <ZonePad
                label={intended ? "실제로 들어간 칸" : "노린 칸"}
                value={null}
                onPick={pickPitcher}
                outDisabled={!intended}
                mark={(z) => (z === intended ? <span className="text-[11px]">노림</span> : null)}
              />
              <p className="text-[11px] text-ink-3">
                {intended ? `노린 칸: ${zoneName(intended)} · 실제로 들어간 칸을 누르면 저장` : "먼저 노린 칸을 누르세요"}
                {intended && (
                  <button type="button" className="ml-2 underline" onClick={() => setIntended(null)}>
                    다시 고르기
                  </button>
                )}
              </p>
            </>
          )}
        </div>
      </div>
    </Card>
  );
}
