// lib/devices 시험(장비 CSV 가져오기). 실행: pnpm test:web
// 픽스처 scripts/fixtures/devices/*.csv: 헤더 = docs/DEVICE_FORMATS.md 원문, 값 = 직접 만든 가짜 값(실제 선수 기록 아님)
// 변이 확인: 부호(plate_x = −PlateLocSide), 단위(ft → m), id 규칙(결정적 UUID)을 되돌리면 아래 시험이 실패해야 함

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { detectDelimiter, parseCsv } from "../lib/devices/csv.ts";
import {
  EXPERIMENTAL_WARNING,
  UNSUPPORTED,
  parseDateTime,
  readDeviceFile,
  toRecords,
  trackmanPitchType,
  trackmanSwingResult,
  uuidV5,
  zoneOf,
  type DeviceFile,
} from "../lib/devices/import.ts";
import { toRow, type SessionRecord } from "../lib/session.ts";
import { mergePulled } from "../lib/sync.ts";

const fixture = (name: string) => readFileSync(new URL(`./fixtures/devices/${name}`, import.meta.url), "utf8");
type Ok = Extract<DeviceFile, { ok: true }>;
function read(text: string): Ok {
  const f = readDeviceFile(text);
  assert.equal(f.ok, true, f.ok ? "" : f.reason);
  return f as Ok;
}
const NOW = new Date("2026-12-21T00:00:00Z");
const pick = (f: Ok, role: "pitch" | "swing", name: string) => {
  const p = f.people.find((x) => x.role === role && x.name === name);
  assert.ok(p, `${role} ${name} 없음`);
  return p.key;
};
const close = (a: number | null | undefined, b: number, eps = 1e-3) => assert.ok(a !== null && a !== undefined && Math.abs(a - b) <= eps, `${a} ≉ ${b}`);

// ---------- CSV 파서 ----------

test("CSV: 따옴표 안 쉼표 · 줄바꿈 · 따옴표 두 개, 빈 칸, BOM, CRLF", () => {
  const t = '﻿a,b,c\r\n"Last, First","line1\nline2","say ""hi"""\r\n,,\r\nx,,z';
  assert.deepEqual(parseCsv(t), [
    ["a", "b", "c"],
    ["Last, First", "line1\nline2", 'say "hi"'],
    ["", "", ""],
    ["x", "", "z"],
  ]);
});

test("CSV: 단독 CR 줄바꿈, 마지막 줄바꿈, 세미콜론 · 탭 구분자 판별", () => {
  assert.deepEqual(parseCsv("a,b\rc,d\r"), [
    ["a", "b"],
    ["c", "d"],
  ]);
  assert.equal(detectDelimiter('a;b;"c,d"\n1;2;3'), ";");
  assert.equal(detectDelimiter("a\tb\tc"), "\t");
  assert.deepEqual(parseCsv("a;b\n1,5;2"), [
    ["a", "b"],
    ["1,5", "2"],
  ]);
});

// ---------- 장비 판별 ----------

test("판별: TrackMan · Yakkertech(정식), Rapsodo · Blast(실험 경고), 그 밖은 미지원 안내", () => {
  const tm = read(fixture("trackman.csv"));
  assert.equal(tm.device, "trackman");
  assert.ok(!tm.warnings.includes(EXPERIMENTAL_WARNING));
  assert.equal(read(fixture("yakkertech.csv")).device, "yakkertech");
  const rp = read(fixture("rapsodo_pitching.csv"));
  assert.equal(rp.device, "rapsodo-pitching");
  assert.ok(rp.warnings.includes(EXPERIMENTAL_WARNING));
  assert.equal(rp.headName, "Fake Pitcher");
  const bl = read(fixture("blast.csv"));
  assert.equal(bl.device, "blast");
  assert.ok(bl.warnings.includes(EXPERIMENTAL_WARNING));
  assert.deepEqual(readDeviceFile("Name,Score,When\nA,1,2026-01-01\n"), { ok: false, reason: UNSUPPORTED });
  assert.deepEqual(readDeviceFile(""), { ok: false, reason: UNSUPPORTED });
  // 헤더만 있음
  const headOnly = fixture("trackman.csv").split("\r\n")[0];
  assert.equal(readDeviceFile(headOnly).ok, false);
});

test("판별: 칸 순서가 바뀌어도 이름으로 찾음", () => {
  const rows = parseCsv(fixture("trackman.csv")).filter((r) => r.length > 1);
  const order = rows[0].map((_, i) => i).reverse();
  const flipped = rows.map((r) => order.map((i) => `"${r[i].replace(/"/g, '""')}"`).join(",")).join("\n");
  const f = read(flipped);
  assert.equal(f.device, "trackman");
  assert.equal(f.people.find((p) => p.role === "pitch")?.count, 7);
});

test("TrackMan 사람 목록: 투수 1명(7구) · 타자 2명, 따옴표 안 쉼표 이름", () => {
  const f = read(fixture("trackman.csv"));
  assert.deepEqual(
    f.people.map((p) => [p.role, p.name, p.count]),
    [
      ["pitch", "Kim, Minsu", 7],
      ["swing", "Lee, Jiho", 4],
      ["swing", "Park, Seo", 3],
    ],
  );
  assert.deepEqual(f.units, { length: "ft", speed: "mph", guessed: false });
});

// ---------- 부호 · 단위 · 대응 ----------

test("TrackMan 부호 · 단위: plate_x = −PlateLocSide × 0.3048(3루 쪽 공은 plate_x < 0), ft → m, mph → km/h", async () => {
  const f = read(fixture("trackman.csv"));
  const { records } = await toRecords(f, { person: pick(f, "swing", "Lee, Jiho"), side: "R" }, NOW);
  assert.equal(records.length, 4);
  const [r1, r2, r3, r4] = records;
  // PlateLocSide +1.0 ft = 3루 쪽 → 포수 왼쪽 → plate_x 음수
  close(r2.plateX, -0.3048);
  close(r2.plateZ, 3.2 * 0.3048);
  close(r3.plateX, 0.9 * 0.3048);
  close(r1.pitchSpeedKmh, 90 * 1.609344);
  close(r2.exitVeloKmh, 60 * 1.609344);
  assert.equal(r2.launchAngleDeg, -20);
  assert.equal(r1.plateX, 0);
  assert.equal(r4.recordedOn, "2026-04-12");
  assert.deepEqual(
    records.map((r) => [r.source, r.device, r.motion, r.side, r.outcomeSource, r.context?.setting, r.repIndex, r.label]),
    [0, 1, 2, 3].map((i) => ["device", "trackman", "swing", "R", "radar", "game", i, "Lee, Jiho"]),
  );
});

test("TrackMan 구종 · 결과 대응: 철자 변형(ChangeUp · FourSeamFastBall · Sweeper · FoulBall*) 포함", async () => {
  const f = read(fixture("trackman.csv"));
  const { records } = await toRecords(f, { person: pick(f, "pitch", "Kim, Minsu"), side: "R" }, NOW);
  assert.deepEqual(
    records.map((r) => [r.context?.pitchType, r.context?.swingResult]),
    [
      ["fastball", "whiff"], // FourSeamFastBall · StrikeSwinging
      ["offspeed", "foul"], // ChangeUp · FoulBallNotFieldable
      ["breaking", "foul"], // Sweeper · FoulBallFieldable
      ["fastball", "in_play"], // Undefined → AutoPitchType Four-Seam · InPlay
      ["breaking", "take"], // Curveball · BallCalled
      ["offspeed", "whiff"], // Splitter · StrikeSwinging
      ["fastball", null], // Cutter · HitByPitch
    ],
  );
  assert.ok(records.every((r) => r.motion === "pitch" && r.side === "R"));
  // 표 대응 직접 확인(대소문자 무시)
  assert.equal(trackmanPitchType("CHANGEUP", ""), "offspeed");
  assert.equal(trackmanPitchType("", ""), "unknown");
  assert.equal(trackmanPitchType("Knuckleball", ""), "unknown");
  assert.equal(trackmanSwingResult("Foul"), "foul");
  assert.equal(trackmanSwingResult("FoulTip"), "foul");
  assert.equal(trackmanSwingResult("BallinDirt"), "take");
  assert.equal(trackmanSwingResult("HitByPitch"), null);
});

test("zone: 우타 · 좌타 기준 칸(1 = 높은 몸쪽, 9 = 낮은 바깥쪽), 존 밖 out", async () => {
  const f = read(fixture("trackman.csv"));
  const { records } = await toRecords(f, { person: pick(f, "pitch", "Kim, Minsu"), side: "R" }, NOW);
  // 우타: 가운데, 3루 쪽 높은 공(몸쪽 높음), 1루 쪽 낮은 공(바깥 낮음), 3루 쪽 가운데 높이(몸쪽 중간)
  // 좌타: 3루 쪽 낮은 공(좌타 바깥 낮음), 1루 쪽 낮은 공(좌타 몸쪽 낮음), 1루 쪽 멀리(존 밖)
  assert.deepEqual(
    records.map((r) => r.context?.zone),
    ["in-5", "in-1", "in-9", "in-4", "in-9", "in-7", "out"],
  );
  // 같은 공(3루 쪽 0.2 m, 가운데 높이)이 우타에겐 몸쪽, 좌타에겐 바깥쪽
  assert.equal(zoneOf(-0.2, 0.75, "R"), "in-4");
  assert.equal(zoneOf(-0.2, 0.75, "L"), "in-6");
  assert.equal(zoneOf(0, 0.75, null), null);
  assert.equal(zoneOf(0, 2.0, "R"), "out");
});

test("TrackMan Metric 파일(높이 m) → 그대로, km/h 그대로", async () => {
  const t = [
    "PitchNo,Date,Time,Pitcher,PitcherThrows,Batter,BatterSide,PitchCall,RelSpeed,RelHeight,PlateLocSide,PlateLocHeight,PitchUID",
    "1,2026-04-12,13:00:00,A,Left,B,Right,InPlay,140,1.8,0.3,0.8,u-1",
  ].join("\n");
  const f = read(t);
  assert.deepEqual(f.units, { length: "m", speed: "kmh", guessed: false });
  const { records } = await toRecords(f, { person: f.people.find((p) => p.role === "pitch")!.key, side: "R" }, NOW);
  close(records[0].pitchSpeedKmh, 140);
  close(records[0].plateX, -0.3);
  close(records[0].plateZ, 0.8);
  assert.equal(records[0].side, "L");
});

test("단위가 애매하면 ft로 읽고 경고, 범위 밖 값은 그 칸만 비우고 경고", async () => {
  const t = [
    "PitchNo,Date,Time,Pitcher,PitcherThrows,Batter,BatterSide,PitchCall,RelSpeed,RelHeight,PlateLocSide,PlateLocHeight,PitchUID",
    "1,2026-04-12,13:00:00,A,Right,B,Right,StrikeCalled,200,2.8,,,u-1",
  ].join("\n");
  const f = read(t);
  assert.equal(f.units.guessed, true);
  assert.ok(f.warnings.some((w) => w.includes("ft")));
  const { records, warnings } = await toRecords(f, { person: f.people[0].key, side: "R" }, NOW);
  assert.equal(records.length, 1);
  assert.equal(records[0].pitchSpeedKmh, null);
  assert.ok(warnings.some((w) => w.includes("구속 1건")));
});

test("Yakkertech: M/D/YYYY · 12시간 시각, Foul · FoulTip → foul, outcome other", async () => {
  const f = read(fixture("yakkertech.csv"));
  const { records } = await toRecords(f, { person: pick(f, "pitch", "Kim, Minsu"), side: "R" }, NOW);
  assert.deepEqual(
    records.map((r) => [r.recordedOn, r.context?.swingResult, r.context?.pitchType, r.outcomeSource, r.device]),
    [
      ["2026-05-26", "foul", "breaking", "other", "yakkertech"],
      ["2026-05-26", "foul", "offspeed", "other", "yakkertech"],
    ],
  );
  close(records[0].plateX, 0.4 * 0.3048);
});

test("Rapsodo(실험): 머리말 건너뜀, 한국어 날짜, 시각 순, 인치 → m, 부호 뒤집기, 존 칸 없음", async () => {
  const f = read(fixture("rapsodo_pitching.csv"));
  const { records } = await toRecords(f, { person: f.people[0].key, side: "L" }, NOW);
  assert.equal(records.length, 2);
  const [a, b] = records;
  assert.equal(a.recordedOn, "2026-09-30");
  // Release Side + → 우투
  assert.equal(a.side, "R");
  assert.equal(a.label, "Fake Pitcher");
  // 4:05 PM 투구(No 2)가 먼저
  close(a.pitchSpeedKmh, 80 * 1.609344);
  close(a.plateX, 5 * 0.0254);
  close(a.plateZ, 30 * 0.0254);
  assert.equal(a.context?.zone, null);
  // "-" 빈 값
  assert.equal(b.pitchSpeedKmh, null);
  assert.equal(b.context?.pitchType, "unknown");
  assert.deepEqual([a.repIndex, b.repIndex, a.motion, a.outcomeSource], [0, 1, "pitch", "radar"]);
});

test("Blast(실험): 헤더 괄호 단위(mph) 변환, 타석, 빈 타구 값", async () => {
  const f = read(fixture("blast.csv"));
  const { records } = await toRecords(f, { person: f.people[0].key, side: "R" }, NOW);
  assert.deepEqual(
    records.map((r) => [r.motion, r.side, r.outcomeSource, r.recordedOn]),
    [
      ["swing", "L", "sensor", "2026-06-01"],
      ["swing", "L", "sensor", "2026-06-01"],
    ],
  );
  close(records[0].batSpeedKmh, 70 * 1.609344);
  assert.equal(records[0].exitVeloKmh, null);
  close(records[1].exitVeloKmh, 90 * 1.609344);
  assert.equal(records[1].launchAngleDeg, 20);
});

test("날짜 형식: ISO · 미국식 · 두 자리 연도 · 영어 · 한국어 · 일본어 · 중국어, 없는 날짜 거부", () => {
  const d = (s: string) => parseDateTime(s)?.date ?? null;
  assert.equal(d("2025-05-10"), "2025-05-10");
  assert.equal(d("5/26/2023"), "2023-05-26");
  assert.equal(d("7/3/23"), "2023-07-03");
  assert.equal(d("Wed Sep 30 2026 4:04:04 PM"), "2026-09-30");
  assert.equal(d("July 1, 2026 / 10:00:00 AM"), "2026-07-01");
  assert.equal(d("水 9月 30 2026 4:04:04 午後"), "2026-09-30");
  assert.equal(d("周三 9月 30 2026 4:04:04 下午"), "2026-09-30");
  assert.equal(d("2026-02-30"), null);
  assert.equal(d("hello"), null);
  const pm = parseDateTime("수 9월 30 2026 4:04:04 오후")!.ms;
  const am = parseDateTime("수 9월 30 2026 4:04:04 오전")!.ms;
  assert.equal(pm - am, 12 * 3600 * 1000);
  assert.equal(parseDateTime("2026-01-01 12:00:00 AM")!.ms, Date.UTC(2026, 0, 1));
});

// ---------- 중복 방지(결정적 id) ----------

test("uuidV5: RFC 예시 값(DNS 이름 공간, www.example.com)", async () => {
  assert.equal(await uuidV5("www.example.com", "6ba7b810-9dad-11d1-80b4-00c04fd430c8"), "2ed6657d-e927-568b-95e1-2665a8aea6a2");
});

test("결정적 id: 같은 파일 = 같은 id · 같은 묶음, 다른 행 = 다른 id, 투수 · 타자로 가져오면 서로 다른 id", async () => {
  const f = read(fixture("trackman.csv"));
  const choice = { person: pick(f, "pitch", "Kim, Minsu"), side: "R" as const };
  const a = await toRecords(f, choice, NOW);
  const b = await toRecords(read(fixture("trackman.csv")), choice, new Date("2027-01-01T00:00:00Z"));
  assert.deepEqual(
    a.records.map((r) => r.id),
    b.records.map((r) => r.id),
  );
  assert.equal(a.records[0].captureId, b.records[0].captureId);
  assert.ok(a.records.every((r) => r.captureId === a.records[0].captureId));
  assert.equal(new Set(a.records.map((r) => r.id)).size, a.records.length);
  assert.ok(a.records.every((r) => /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(r.id)));
  const asBatter = await toRecords(f, { person: pick(f, "swing", "Lee, Jiho"), side: "R" }, NOW);
  assert.ok(asBatter.records.every((r) => !a.records.some((p) => p.id === r.id)));
});

test("고유 키 없는 행: 날짜 · 시각 · 순번 조합으로 결정적 id", async () => {
  const t = [
    "PitchNo,Date,Time,Pitcher,PitcherThrows,Batter,BatterSide,PitchCall,RelSpeed,RelHeight,PlateLocSide,PlateLocHeight",
    "1,2026-04-12,13:00:00,A,Right,B,Right,InPlay,90,6,0,2.5",
    "2,2026-04-12,13:00:30,A,Right,B,Right,InPlay,90,6,0,2.5",
  ].join("\n");
  const x = await toRecords(read(t), { person: "pitch:A", side: "R" }, NOW);
  const y = await toRecords(read(t), { person: "pitch:A", side: "R" }, NOW);
  assert.equal(x.records.length, 2);
  assert.notEqual(x.records[0].id, x.records[1].id);
  assert.deepEqual(
    x.records.map((r) => r.id),
    y.records.map((r) => r.id),
  );
});

// ---------- 저장 경계 ----------

test("toRow: device는 보내지 않고 plate_x · plate_z · launch_angle_deg는 보냄", async () => {
  const f = read(fixture("trackman.csv"));
  const { records } = await toRecords(f, { person: pick(f, "swing", "Lee, Jiho"), side: "R" }, NOW);
  const row = toRow(records[1]) as Record<string, unknown>;
  assert.equal("device" in row, false);
  assert.ok(!Object.values(row).includes("trackman"));
  close(row.plate_x as number, -0.3048);
  assert.equal(row.launch_angle_deg, -20);
  assert.equal(row.source, "device");
});

test("받아 오기 병합: 클라우드 행에 없는 device를 기기 값으로 유지", () => {
  const local = { id: "x", device: "trackman", cloud: "saved" } as unknown as SessionRecord;
  const remote = { id: "x", cloud: "saved" } as unknown as SessionRecord;
  assert.equal(mergePulled(new Map([["x", local]]), [remote], new Set())[0].device, "trackman");
});
