"use client";

// 장비 기록 가져오기(시험 중): 장비 CSV → 판별 · 미리보기 → 이 기기 저장 → 클라우드 동기화
// 기본 숨김. 주소에 ?import=1이 있을 때만 보임(IMPORT_PARAM)
// 흐름: 파일 고르기 → 장비 · 행 수 · 경고 → "나"인 선수 고르기 → 단위 · 상황 · 손 · 날짜 확인 → 앞 5행 미리보기(변환 후 값) → N건 저장
// 날짜를 못 읽은 행이 있으면 날짜 입력 전까지 저장 막음. 선택을 빨리 바꿔도 마지막 선택의 변환 결과만 씀(keepLatest)
// 실험 형식(Rapsodo · Blast)은 확인 체크 뒤에만 저장. 변환 규칙은 lib/devices/import.ts

import { useId, useRef, useState, useSyncExternalStore } from "react";
import {
  DEVICES,
  SZ_BOT_M,
  SZ_TOP_M,
  choiceKey,
  guessSetting,
  keepLatest,
  parseDateTime,
  rapsodoSide,
  readDeviceFile,
  toRecords,
  type DeviceFile,
  type ImportChoice,
  type ImportResult,
  type Units,
} from "@/lib/devices/import";
import { installId } from "@/lib/devices/install";
import { cloudLines } from "@/lib/field";
import { recordsServerSnapshot, recordsSnapshot, subscribeRecords, syncCloud, upsertLocal, type PitchContext, type SessionRecord } from "@/lib/session";
import type { Side } from "@/lib/pose";
import { zoneName } from "./ZonePad";
import { Badge, Button, Card, ErrorState, EvidenceBadge, Segmented, TableRegion, cx } from "./ui";

// 카드를 여는 주소 표시(/report?import=1)
export const IMPORT_PARAM = "import";

// 파일 크기 상한(경기 1개 TrackMan CSV 약 0.5MB)
const MAX_BYTES = 20 * 1024 * 1024;
const PREVIEW_ROWS = 5;

const PITCH_LABEL: Record<NonNullable<PitchContext["pitchType"]>, string> = { fastball: "직구", breaking: "변화구", offspeed: "체인지업 · 포크", unknown: "모름" };
const SWING_LABEL: Record<NonNullable<PitchContext["swingResult"]>, string> = { take: "지켜봄", whiff: "헛스윙", foul: "파울", in_play: "인플레이" };

const noop = () => () => {};
const flagOn = () => new URLSearchParams(window.location.search).get(IMPORT_PARAM) === "1";

const fmt = (v: number | null | undefined, digits: number) => (v === null || v === undefined ? "—" : v.toFixed(digits));

type Ok = Extract<DeviceFile, { ok: true }>;

export default function DeviceImport() {
  const visible = useSyncExternalStore(noop, flagOn, () => false);
  if (!visible) return null;
  return <ImportCard />;
}

// 변환 선택값. units null = 파일 판정값, setting undefined = 파일 추정값
type Opts = { person: string; side: Side; units: Pick<Units, "length" | "speed"> | null; setting: PitchContext["setting"] | undefined; date: string };
const START: Opts = { person: "", side: "R", units: null, setting: undefined, date: "" };

function ImportCard() {
  const fileId = useId();
  const personId = useId();
  const dateId = useId();
  const records = useSyncExternalStore(subscribeRecords, recordsSnapshot, recordsServerSnapshot);
  const [file, setFile] = useState<{ name: string; parsed: DeviceFile } | null>(null);
  const [opts, setOpts] = useState<Opts>(START);
  // 변환 결과 + 그 결과를 만든 선택 키
  const [tagged, setTagged] = useState<{ key: string; result: ImportResult } | null>(null);
  // 지금 원하는 선택 키. 늦게 끝난 이전 변환 결과를 버릴 때 씀(keepLatest)
  const want = useRef("");
  const [installKept, setInstallKept] = useState(true);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const ok: Ok | null = file?.parsed.ok ? file.parsed : null;
  const experimental = ok ? DEVICES[ok.device].support === "experimental" : false;
  const radar = ok?.device === "trackman" || ok?.device === "yakkertech";
  const result = tagged?.result ?? null;

  // 선택을 바꾸고 다시 변환(id 계산이 비동기). 결과는 마지막 선택 것만 받음
  const update = async (f: Ok, o: Opts) => {
    setOpts(o);
    setConfirmed(false);
    setTagged(null);
    if (!o.person) {
      want.current = "";
      return;
    }
    const install = installId();
    setInstallKept(install.persisted);
    const choice: ImportChoice = { person: o.person, side: o.side, install: install.id, units: o.units ?? undefined, setting: o.setting, fallbackDate: o.date || null };
    const key = choiceKey(choice);
    want.current = key;
    const next = await toRecords(f, choice);
    const latest = want.current;
    setTagged((prev) => keepLatest(prev, { key, result: next }, latest));
  };

  const onPick = async (picked: File | null) => {
    setFile(null);
    setTagged(null);
    want.current = "";
    setOpts(START);
    setConfirmed(false);
    setStatus(null);
    setError(null);
    if (!picked) return;
    if (picked.size > MAX_BYTES) {
      setError("파일이 너무 커요. 20MB까지 가져올 수 있어요.");
      return;
    }
    let text: string;
    try {
      text = await picked.text();
    } catch {
      setError("파일을 읽지 못했어요. 다시 골라 주세요.");
      return;
    }
    const parsed = readDeviceFile(text);
    setFile({ name: picked.name, parsed });
    if (!parsed.ok) return;
    // 선수가 한 명이면(Rapsodo · Blast · 한 명만 있는 파일) 바로 고름. Rapsodo 손 기본값은 릴리스 위치 추정값
    const first: Opts = { ...START, person: parsed.people.length === 1 ? parsed.people[0].key : "", side: rapsodoSide(parsed) ?? "R" };
    await update(parsed, first);
  };

  const recs = result?.records ?? [];
  const existing = recs.filter((r) => records.some((x) => x.id === r.id)).length;
  // 날짜를 못 읽은 행이 있으면 날짜 입력 전까지 저장 막음(오늘 날짜로 저장하지 않음)
  const needsDate = !!result && result.undated > 0 && !parseDateTime(opts.date);
  const canSave = !!ok && recs.length > 0 && !busy && !needsDate && (!experimental || confirmed);
  const units = opts.units ?? ok?.units ?? null;
  const guess = ok ? guessSetting(ok) : null;
  const setting = opts.setting === undefined ? (guess?.setting ?? null) : opts.setting;
  const swing = ok?.device === "blast" || recs[0]?.motion === "swing";

  const save = async () => {
    if (!canSave) return;
    setBusy(true);
    setError(null);
    setStatus(null);
    let saved = 0;
    try {
      // ponytail: 1건씩 저장(저장마다 목록 다시 읽음). 수천 건 파일은 느림, 느려지면 session.ts에 묶음 저장 함수 추가
      for (const r of recs) {
        await upsertLocal(r);
        saved++;
      }
    } catch {
      setError(`이 기기에 ${saved}건까지만 저장했어요. 브라우저 저장 공간을 확인해 주세요.`);
      setBusy(false);
      return;
    }
    // 클라우드는 기존 동기화 경로(못 올린 기기 기록을 묶음으로 올림). 실패해도 기기 기록은 그대로
    const sync = await syncCloud().catch(() => ({ ok: false as const, reason: "클라우드 작업 중 오류가 생겼어요." }));
    const cloud = sync.ok ? "클라우드와도 맞췄어요." : cloudLines(sync.reason, null)[0];
    setStatus(`${saved}건을 이 기기에 저장했어요. ${cloud}`);
    setBusy(false);
  };

  return (
    <Card as="section" pad="p" className="flex flex-col gap-4" aria-labelledby="device-import-title">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 basis-[240px]">
          <h2 id="device-import-title" className="text-h3 text-ink">
            장비 기록 가져오기
          </h2>
          <p className="mt-1 text-sup text-ink-3">
            TrackMan · Yakkertech에서 내보낸 CSV를 공 하나당 기록 1건으로 가져와요. 이 기기에서 같은 파일을 다시 가져와도 기존 기록에 덮어써서 두 번 쌓이지 않아요.
          </p>
        </div>
        <Badge tone="neutral">시험 중</Badge>
      </div>

      <div className="flex flex-col gap-1.5">
        <label htmlFor={fileId} className="text-lab text-ink-2">
          장비 CSV 파일
        </label>
        <input
          id={fileId}
          type="file"
          accept=".csv,text/csv"
          disabled={busy}
          onChange={(e) => void onPick(e.target.files?.[0] ?? null)}
          className="block w-full min-w-0 text-sup text-ink-2 file:mr-3 file:h-9 file:cursor-pointer file:rounded-el file:border file:border-line file:bg-raised file:px-3 file:text-ink"
        />
        <p className="text-[11px] text-ink-3">파일은 이 기기 안에서만 읽고, 저장한 기록만 클라우드에도 보내요. 파일 속 선수 이름은 고르는 데만 쓰고 저장하지 않아요.</p>
      </div>

      {error && <ErrorState title={error} />}

      {file && !file.parsed.ok && <ErrorState title={file.parsed.reason} detail={`파일: ${file.name}`} />}

      {ok && (
        <div className="flex flex-col gap-3">
          <div role="status" className="card-inset flex flex-col gap-2 px-3.5 py-3">
            <p className="flex flex-wrap items-center gap-2 text-sup text-ink-2">
              <span className="font-semibold text-ink">{DEVICES[ok.device].name}</span>
              <Badge tone={experimental ? "out" : "ok"}>{experimental ? "형식 확인 중" : "정식 지원"}</Badge>
              <span className="tabular-nums">행 {ok.rows.length}개</span>
              <span className="min-w-0 break-all text-ink-3">· {file?.name}</span>
            </p>
            {[...ok.warnings, ...(result?.warnings ?? [])].length > 0 && (
              <ul className="flex flex-col gap-1 text-sup text-ink-2">
                {[...new Set([...ok.warnings, ...(result?.warnings ?? [])])].map((w) => (
                  <li key={w} className="flex items-start gap-2">
                    <span className="dot mt-[5px] bg-range-edge" aria-hidden="true" />
                    {w}
                  </li>
                ))}
              </ul>
            )}
            {!installKept && (
              <p className="text-sup text-ink-2">이 브라우저에서는 기기 저장소가 막혀 있어 가져온 이력을 이번 방문 동안만 기억해요. 다음에 같은 파일을 다시 가져오면 기록이 두 번 쌓일 수 있어요.</p>
            )}
          </div>

          {ok.people.length > 1 && (
            <div className="flex flex-col gap-1.5">
              <label htmlFor={personId} className="text-lab text-ink-2">
                이 파일에서 나는
              </label>
              <select id={personId} className="select min-w-0 max-w-full" value={opts.person} disabled={busy} onChange={(e) => void update(ok, { ...opts, person: e.target.value })}>
                <option value="">선수를 골라 주세요</option>
                {ok.people.map((p) => (
                  <option key={p.key} value={p.key}>
                    {p.role === "pitch" ? "투수" : "타자"} · {p.name ?? "이름 없음"} ({p.count}건)
                  </option>
                ))}
              </select>
            </div>
          )}

          {radar && units && (
            <div className="flex flex-col gap-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sup text-ink-3">단위</span>
                <Segmented
                  label="길이 단위"
                  value={units.length}
                  onChange={(v) => void update(ok, { ...opts, units: { ...units, length: v } })}
                  options={[
                    { value: "ft", label: "ft" },
                    { value: "m", label: "m" },
                  ]}
                />
                <Segmented
                  label="속도 단위"
                  value={units.speed}
                  onChange={(v) => void update(ok, { ...opts, units: { ...units, speed: v } })}
                  options={[
                    { value: "mph", label: "mph" },
                    { value: "kmh", label: "km/h" },
                  ]}
                />
              </div>
              <p className="text-[11px] text-ink-3">
                {ok.units.guessed ? "값으로 확실히 판단하지 못했어요" : "값으로 판단했어요"}: {ok.unitWhy}
              </p>
            </div>
          )}

          {radar && guess && (
            <div className="flex flex-col gap-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sup text-ink-3">상황</span>
                <Segmented
                  label="상황"
                  value={setting === "game" ? "game" : "practice"}
                  onChange={(v) => void update(ok, { ...opts, setting: v === "game" ? "game" : null })}
                  options={[
                    { value: "game", label: "경기" },
                    { value: "practice", label: "연습" },
                  ]}
                />
              </div>
              <p className="text-[11px] text-ink-3">{guess.why}</p>
            </div>
          )}

          {(experimental || (result?.fallbackSide ?? 0) > 0) && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sup text-ink-3">{ok.device === "rapsodo-pitching" ? "던지는 손" : swing ? "타석(파일에 없을 때)" : "던지는 손(파일에 없을 때)"}</span>
              <Segmented
                label={swing ? "타석" : "던지는 손"}
                value={opts.side}
                onChange={(s) => void update(ok, { ...opts, side: s })}
                options={[
                  { value: "R", label: swing ? "우타" : "우투" },
                  { value: "L", label: swing ? "좌타" : "좌투" },
                ]}
              />
            </div>
          )}

          {result && result.undated > 0 && (
            <div className="flex flex-col gap-1.5">
              <label htmlFor={dateId} className="text-lab text-ink-2">
                날짜를 읽지 못한 {result.undated}건의 날짜
              </label>
              <input
                id={dateId}
                type="date"
                className="select min-w-0 max-w-full self-start"
                value={opts.date}
                disabled={busy}
                aria-invalid={needsDate}
                onChange={(e) => void update(ok, { ...opts, date: e.target.value })}
              />
              {needsDate && <p className="text-sup text-ink-2">날짜를 넣어야 저장할 수 있어요.</p>}
            </div>
          )}

          {recs.length > 0 && <Preview recs={recs} />}

          {recs.length > 0 && (
            <div className="flex flex-col gap-2 border-t border-line pt-3">
              {existing > 0 && <p className="text-sup text-ink-3">이미 가져온 {existing}건은 새 값으로 덮어써요.</p>}
              {experimental && (
                <label className="flex cursor-pointer items-start gap-2 text-sup text-ink-2">
                  <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} className="mt-0.5 size-4 shrink-0 cursor-pointer accent-brand" />
                  형식 확인 중인 장비라는 것을 알고, 미리보기 값이 맞는지 확인했어요.
                </label>
              )}
              <Button variant="primary" className="self-start" disabled={!canSave} onClick={() => void save()}>
                {busy ? "저장하는 중…" : `${recs.length}건 저장`}
              </Button>
            </div>
          )}
        </div>
      )}

      <p role="status" aria-live="polite" className={cx("text-sup", status ? "text-ink-2" : "sr-only")}>
        {status ?? ""}
      </p>
    </Card>
  );
}

// 앞 5행 미리보기(변환 후 값). 장비 값은 실측
function Preview({ recs }: { recs: SessionRecord[] }) {
  const pitch = recs[0].motion === "pitch";
  const head = recs.slice(0, PREVIEW_ROWS);
  const hand = (s: Side) => (pitch ? (s === "R" ? "우투" : "좌투") : s === "R" ? "우타" : "좌타");
  return (
    <div className="flex flex-col gap-2">
      <p className="flex flex-wrap items-center gap-2 text-sup text-ink-2">
        앞 {head.length}건 미리보기 · 앱에 저장될 값
        <EvidenceBadge kind="실측" />
        <span className="text-ink-3">장비가 잰 값을 단위만 바꿨어요.</span>
      </p>
      <TableRegion label="가져올 기록 미리보기" className="rounded-el border border-line">
        <table className="tbl tbl-responsive">
          <caption className="sr-only">가져올 기록 {recs.length}건 중 앞 {head.length}건</caption>
          <thead>
            <tr>
              <th scope="col">순서</th>
              <th scope="col">날짜</th>
              <th scope="col">손</th>
              <th scope="col">구종 · 결과</th>
              <th scope="col">칸</th>
              <th scope="col" className="ra">
                {pitch ? "구속 (km/h)" : "타구 · 배트 (km/h)"}
              </th>
              <th scope="col" className="ra">
                좌우 · 높이 (m)
              </th>
            </tr>
          </thead>
          <tbody>
            {head.map((r) => {
              const c = r.context;
              const speed = pitch ? fmt(r.pitchSpeedKmh, 1) : `${fmt(r.exitVeloKmh, 1)} · ${fmt(r.batSpeedKmh, 1)}`;
              return (
                <tr key={r.id}>
                  <td data-label="순서" className="font-mono tabular-nums text-ink-2">
                    {(r.repIndex ?? 0) + 1}
                  </td>
                  <td data-label="날짜" className="font-mono tabular-nums text-ink-2">
                    {r.recordedOn}
                  </td>
                  <td data-label="손" className="text-ink-2">
                    {hand(r.side)}
                  </td>
                  <td data-label="구종 · 결과" className="text-ink-2">
                    {c?.pitchType ? PITCH_LABEL[c.pitchType] : "—"} · {c?.swingResult ? SWING_LABEL[c.swingResult] : "—"}
                  </td>
                  <td data-label="칸" className="text-ink-2">
                    {c?.zone ? zoneName(c.zone) : "—"}
                  </td>
                  <td data-label={pitch ? "구속 (km/h)" : "타구 · 배트 (km/h)"} className="ra font-mono tabular-nums text-ink-2">
                    {speed}
                  </td>
                  <td data-label="좌우 · 높이 (m)" className="ra font-mono tabular-nums text-ink-2">
                    {fmt(r.plateX, 2)} · {fmt(r.plateZ, 2)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </TableRegion>
      <p className="text-[11px] text-ink-3">좌우는 포수가 볼 때 오른쪽(1루 쪽)이 +, 높이는 땅에서 잰 값이에요. 칸은 타자 기준이에요.</p>
      <p className="text-[11px] text-ink-3">
        칸은 스트라이크존 높이를 모든 타자에게 같은 값({SZ_BOT_M}~{SZ_TOP_M} m)으로 두고 나눠요. 타자 키에 따라 실제 존과 다를 수 있어요.
      </p>
    </div>
  );
}
