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
import * as devices from "../lib/devices/import.ts";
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
// 이 기기 설치 고유값(시험용 고정값). 다른 기기 = 다른 값
const INSTALL = "11111111-1111-4111-8111-111111111111";
const OTHER_INSTALL = "22222222-2222-4222-8222-222222222222";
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
  const { records } = await toRecords(f, { person: pick(f, "swing", "Lee, Jiho"), side: "R", install: INSTALL }, NOW);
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
    [0, 1, 2, 3].map((i) => ["device", "trackman", "swing", "R", "radar", "game", i, null]),
  );
});

test("TrackMan 구종 · 결과 대응: 철자 변형(ChangeUp · FourSeamFastBall · Sweeper · FoulBall*) 포함", async () => {
  const f = read(fixture("trackman.csv"));
  const { records } = await toRecords(f, { person: pick(f, "pitch", "Kim, Minsu"), side: "R", install: INSTALL }, NOW);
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
  const { records } = await toRecords(f, { person: pick(f, "pitch", "Kim, Minsu"), side: "R", install: INSTALL }, NOW);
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
  const { records } = await toRecords(f, { person: f.people.find((p) => p.role === "pitch")!.key, side: "R", install: INSTALL }, NOW);
  close(records[0].pitchSpeedKmh, 140);
  close(records[0].plateX, -0.3);
  close(records[0].plateZ, 0.8);
  assert.equal(records[0].side, "L");
});

test("단위 신호가 약하면 추정 표시 + 경고, 범위 밖 값은 그 칸만 비우고 경고", async () => {
  const t = [
    "PitchNo,Date,Time,Pitcher,PitcherThrows,Batter,BatterSide,PitchCall,RelSpeed,RelHeight,PlateLocSide,PlateLocHeight,PitchUID",
    "1,2026-04-12,13:00:00,A,Right,B,Right,StrikeCalled,200,2.8,,,u-1",
  ].join("\n");
  const f = read(t);
  assert.equal(f.units.guessed, true);
  assert.ok(f.warnings.some((w) => w.includes("ft")));
  const { records, warnings } = await toRecords(f, { person: f.people[0].key, side: "R", install: INSTALL }, NOW);
  assert.equal(records.length, 1);
  assert.equal(records[0].pitchSpeedKmh, null);
  assert.ok(warnings.some((w) => w.includes("구속 1건")));
});

test("Yakkertech: M/D/YYYY · 12시간 시각, Foul · FoulTip → foul, outcome other", async () => {
  const f = read(fixture("yakkertech.csv"));
  const { records } = await toRecords(f, { person: pick(f, "pitch", "Kim, Minsu"), side: "R", install: INSTALL }, NOW);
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
  const { records } = await toRecords(f, { person: f.people[0].key, side: "R", install: INSTALL }, NOW);
  assert.equal(records.length, 2);
  const [a, b] = records;
  assert.equal(a.recordedOn, "2026-09-30");
  // Release Side + → 우투
  assert.equal(a.side, "R");
  // 파일 속 선수 이름은 label에 넣지 않음(클라우드로 감, R-02)
  assert.equal(a.label, null);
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
  const { records } = await toRecords(f, { person: f.people[0].key, side: "R", install: INSTALL }, NOW);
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
  const choice = { person: pick(f, "pitch", "Kim, Minsu"), side: "R" as const, install: INSTALL };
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
  const asBatter = await toRecords(f, { person: pick(f, "swing", "Lee, Jiho"), side: "R", install: INSTALL }, NOW);
  assert.ok(asBatter.records.every((r) => !a.records.some((p) => p.id === r.id)));
});

test("고유 키 없는 행: 날짜 · 시각 · 순번 조합으로 결정적 id", async () => {
  const t = [
    "PitchNo,Date,Time,Pitcher,PitcherThrows,Batter,BatterSide,PitchCall,RelSpeed,RelHeight,PlateLocSide,PlateLocHeight",
    "1,2026-04-12,13:00:00,A,Right,B,Right,InPlay,90,6,0,2.5",
    "2,2026-04-12,13:00:30,A,Right,B,Right,InPlay,90,6,0,2.5",
  ].join("\n");
  const x = await toRecords(read(t), { person: "pitch:A", side: "R", install: INSTALL }, NOW);
  const y = await toRecords(read(t), { person: "pitch:A", side: "R", install: INSTALL }, NOW);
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
  const { records } = await toRecords(f, { person: pick(f, "swing", "Lee, Jiho"), side: "R", install: INSTALL }, NOW);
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

test("받아 오기 병합: 기기 전용 externalId도 기기 값으로 유지(0004 적용 때 대조용)", () => {
  const local = { id: "x", device: "trackman", externalId: "u-1", cloud: "saved" } as unknown as SessionRecord;
  const remote = { id: "x", cloud: "saved" } as unknown as SessionRecord;
  assert.equal(mergePulled(new Map([["x", local]]), [remote], new Set())[0].externalId, "u-1");
});

// ---------- 리뷰 결함 재현(R1) ----------

// TrackMan 최소 헤더 + 행들로 CSV 글자 만들기
const TM_HEAD = "PitchNo,Date,Time,Pitcher,PitcherThrows,Batter,BatterSide,PitchCall,RelSpeed,RelHeight,PlateLocSide,PlateLocHeight,PitchUID";
const csv = (head: string, rows: string[]) => [head, ...rows].join("\n");

test("D1 계정 사이 id 충돌 없음: 설치 고유값이 다르면 id · 묶음 id가 다르고, 같으면 같음, externalId = 장비 고유 키 원문", async () => {
  const f = read(fixture("trackman.csv"));
  const person = pick(f, "pitch", "Kim, Minsu");
  const a = await toRecords(f, { person, side: "R", install: INSTALL }, NOW);
  const again = await toRecords(read(fixture("trackman.csv")), { person, side: "R", install: INSTALL }, NOW);
  const other = await toRecords(f, { person, side: "R", install: OTHER_INSTALL }, NOW);
  assert.deepEqual(
    a.records.map((r) => r.id),
    again.records.map((r) => r.id),
  );
  assert.equal(a.records.length, other.records.length);
  assert.ok(a.records.every((r, i) => r.id !== other.records[i].id));
  assert.notEqual(a.records[0].captureId, other.records[0].captureId);
  assert.equal(a.records[0].externalId, "aaaaaaaa-0000-4000-8000-000000000001");
  // externalId는 기기 전용(0004 적용 전 클라우드로 안 보냄)
  assert.equal("external_id" in (toRow(a.records[0]) as Record<string, unknown>), false);
});

test("D1 설치 고유값: 처음 한 번 만들어 보관, 다시 읽으면 같은 값, 보관 실패면 이 세션 동안 같은 값 + persisted false", async () => {
  const { installId } = await import("../lib/devices/install.ts");
  const box = new Map<string, string>();
  const store = { getItem: (k: string) => box.get(k) ?? null, setItem: (k: string, v: string) => void box.set(k, v) };
  const first = installId(store);
  assert.equal(first.persisted, true);
  assert.match(first.id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.equal(installId(store).id, first.id);
  // 다른 기기(빈 저장소) = 다른 값
  const box2 = new Map<string, string>();
  const other = installId({ getItem: (k) => box2.get(k) ?? null, setItem: (k, v) => void box2.set(k, v) });
  assert.notEqual(other.id, first.id);
  const broken = {
    getItem: () => null,
    setItem: () => {
      throw new Error("QuotaExceeded");
    },
  };
  const s1 = installId(broken);
  assert.equal(s1.persisted, false);
  assert.equal(installId(broken).id, s1.id);
  assert.equal(installId(null).id, s1.id);
});

test("D2 언더핸드 TrackMan(RelHeight 2.2 ft): ft · mph로 판정(리뷰어 재현 입력)", async () => {
  const t = csv(TM_HEAD, [
    "1,2026-04-12,13:00:00,A,Right,B,Right,InPlay,80,2.2,0,2.3,u-1",
    "2,2026-04-12,13:00:30,A,Right,B,Right,InPlay,80,2.2,0,2.3,u-2",
    "3,2026-04-12,13:01:00,A,Right,B,Right,InPlay,80,2.2,0,2.3,u-3",
  ]);
  const f = read(t);
  assert.deepEqual([f.units.length, f.units.speed], ["ft", "mph"]);
  assert.equal(f.units.guessed, false);
  const { records } = await toRecords(f, { person: "pitch:A", side: "R", install: INSTALL }, NOW);
  close(records[0].pitchSpeedKmh, 80 * 1.609344);
  close(records[0].plateZ, 2.3 * 0.3048);
  assert.equal(records[0].context?.zone, "in-5");
});

test("D2 단위 신호가 엇갈리면 guessed + 경고, 사용자가 고른 단위가 판정값을 이김", async () => {
  // 홈 통과 높이 2.3(ft 범위) · 익스텐션 1.9(m 범위)
  const t = csv(`${TM_HEAD},Extension`, ["1,2026-04-12,13:00:00,A,Right,B,Right,InPlay,80,2.2,0,2.3,u-1,1.9"]);
  const f = read(t);
  assert.equal(f.units.guessed, true);
  assert.ok(f.warnings.some((w) => w.includes("단위")));
  const picked = await toRecords(f, { person: "pitch:A", side: "R", install: INSTALL, units: { length: "m", speed: "kmh" } }, NOW);
  close(picked.records[0].pitchSpeedKmh, 80);
  close(picked.records[0].plateZ, 2.3);
  // 속도만 km/h 신호(>110)인데 길이는 ft → 엇갈림
  const mixed = read(csv(TM_HEAD, ["1,2026-04-12,13:00:00,A,Right,B,Right,InPlay,140,6,0,2.5,u-1"]));
  assert.equal(mixed.units.guessed, true);
});

test("D3 스위치 타자: 투수 손 반대 타석 + 경고, 투수 손도 없으면 존 칸 비우고 경고", async () => {
  const head = "PitchNo,Date,Time,Pitcher,PitcherThrows,Batter,BatterSide,PitchCall,RelSpeed,RelHeight,PlateLocSide,PlateLocHeight,PitchUUID";
  const f = read(csv(head, ["1,5/26/2026,6:39:05 PM,P1,Right,S1,Switch,Foul,83,5.6,0,2.5,y-1", "2,5/26/2026,6:40:05 PM,P2,,S1,Switch,Foul,83,5.6,0,2.5,y-2"]));
  assert.equal(f.device, "yakkertech");
  const bat = await toRecords(f, { person: "swing:S1", side: "R", install: INSTALL }, NOW);
  assert.equal(bat.records[0].side, "L");
  assert.equal(bat.records[0].context?.zone, "in-5");
  assert.equal(bat.records[1].context?.zone, null);
  assert.ok(bat.warnings.some((w) => w.includes("스위치") && w.includes("1건")));
  assert.ok(bat.warnings.some((w) => w.includes("투수 손") && w.includes("비웠")));
  const pit = await toRecords(f, { person: "pitch:P1", side: "R", install: INSTALL }, NOW);
  assert.equal(pit.records[0].context?.zone, "in-5");
});

test("D6 Blast: 맨 위에 새 스윙 1줄을 넣어 다시 내보낸 파일도 같은 스윙은 같은 id(합집합 3)", async () => {
  const text = fixture("blast.csv").replace(/\s+$/, "");
  const [head, ...rows] = text.split(/\r?\n/);
  const newer = [head, "2026-06-02 09:00:00,Fake Bat,Left,,60,,,74,,,8,,,,,,,,,", ...rows].join("\n");
  const c = { person: "swing:file", side: "R" as const, install: INSTALL };
  const a = await toRecords(read(text), c, NOW);
  const b = await toRecords(read(newer), c, NOW);
  assert.equal(new Set([...a.records, ...b.records].map((r) => r.id)).size, 3);
});

test("D7 Rapsodo: 사용자가 고른 손이 이기고, 추론과 다르면 경고", async () => {
  const f = read(fixture("rapsodo_pitching.csv"));
  assert.equal(devices.rapsodoSide(f), "R");
  const { records, warnings } = await toRecords(f, { person: f.people[0].key, side: "L", install: INSTALL }, NOW);
  assert.deepEqual(
    records.map((r) => r.side),
    ["L", "L"],
  );
  assert.ok(warnings.some((w) => w.includes("던지는 손")));
  const same = await toRecords(f, { person: f.people[0].key, side: "R", install: INSTALL }, NOW);
  assert.ok(!same.warnings.some((w) => w.includes("던지는 손")));
});

test("D8 선수 선택 경합: 늦게 끝난 이전 선택의 변환 결과는 버림", () => {
  const a = { key: devices.choiceKey({ person: "swing:A", side: "R", install: INSTALL }), n: 2100 };
  const b = { key: devices.choiceKey({ person: "swing:B", side: "R", install: INSTALL }), n: 60 };
  // A 선택 → B 선택(want = B) → B 끝남 → A 늦게 끝남
  let shown: typeof a | null = null;
  shown = devices.keepLatest(shown, b, b.key);
  shown = devices.keepLatest(shown, a, b.key);
  assert.equal(shown?.n, 60);
  assert.notEqual(a.key, b.key);
  // 손을 바꿔도 키가 바뀜
  assert.notEqual(b.key, devices.choiceKey({ person: "swing:B", side: "L", install: INSTALL }));
});

test("D11 Yakkertech 고유 키 = PitchUUID 칸", async () => {
  const f = read(fixture("yakkertech.csv"));
  const { records } = await toRecords(f, { person: pick(f, "pitch", "Kim, Minsu"), side: "R", install: INSTALL }, NOW);
  assert.deepEqual(
    records.map((r) => r.externalId),
    ["bbbbbbbb-0000-4000-8000-000000000001", "bbbbbbbb-0000-4000-8000-000000000002"],
  );
});

test("D11 순번과 시각 순서가 다르면 시각 순", async () => {
  const f = read(csv(TM_HEAD, ["1,2026-04-12,13:05:00,A,Right,B,Right,InPlay,91,6,0,2.5,u-1", "2,2026-04-12,13:00:00,A,Right,B,Right,InPlay,92,6,0,2.5,u-2"]));
  const { records } = await toRecords(f, { person: "pitch:A", side: "R", install: INSTALL }, NOW);
  close(records[0].pitchSpeedKmh, 92 * 1.609344);
  close(records[1].pitchSpeedKmh, 91 * 1.609344);
});

test("D11 고유 번호가 겹친 행은 한 번만 + 경고", async () => {
  const f = read(csv(TM_HEAD, ["1,2026-04-12,13:00:00,A,Right,B,Right,InPlay,91,6,0,2.5,u-1", "2,2026-04-12,13:00:30,A,Right,B,Right,InPlay,92,6,0,2.5,u-1"]));
  const { records, warnings } = await toRecords(f, { person: "pitch:A", side: "R", install: INSTALL }, NOW);
  assert.equal(records.length, 1);
  assert.ok(warnings.some((w) => w.includes("겹친 1건")));
});

test("D11 MAX_REPS + 1행이면 MAX_REPS건까지 + 경고", async () => {
  const rows = Array.from({ length: 10001 }, (_, i) => `${i + 1},2026-04-12,,A,Right,B,Right,InPlay,90,6,0,2.5,u-${i}`);
  const { records, warnings } = await toRecords(read(csv(TM_HEAD, rows)), { person: "pitch:A", side: "R", install: INSTALL }, NOW);
  assert.equal(records.length, 10000);
  assert.equal(records.at(-1)?.repIndex, 9999);
  assert.ok(warnings.some((w) => w.includes("나머지 1건")));
});

test("사소: 시각 앞 오전 · 오후(오후 2:05:33 = 14시), 2026. 9. 30. 날짜", () => {
  const t = parseDateTime("2026-09-30 오후 2:05:33")!;
  assert.equal(t.ms - Date.UTC(2026, 8, 30), ((14 * 60 + 5) * 60 + 33) * 1000);
  assert.equal(parseDateTime("2026-09-30 오전 12:05:00")!.ms - Date.UTC(2026, 8, 30), 5 * 60 * 1000);
  assert.equal(parseDateTime("2026. 9. 30.")?.date, "2026-09-30");
  // 일/월 순서는 판단할 수 없어 읽지 않음
  assert.equal(parseDateTime("30/09/2026"), null);
});

test("사소: 날짜를 읽지 못한 행은 오늘로 저장하지 않음 → undated 표시, 사용자가 넣은 날짜로 저장", async () => {
  const f = read(csv(TM_HEAD, ["1,30/09/2026,13:00:00,A,Right,B,Right,InPlay,90,6,0,2.5,u-1"]));
  const none = await toRecords(f, { person: "pitch:A", side: "R", install: INSTALL }, NOW);
  assert.equal(none.undated, 1);
  assert.ok(!none.warnings.some((w) => w.includes("오늘 날짜")));
  assert.ok(none.warnings.some((w) => w.includes("날짜")));
  const given = await toRecords(f, { person: "pitch:A", side: "R", install: INSTALL, fallbackDate: "2026-09-30" }, NOW);
  assert.equal(given.records[0].recordedOn, "2026-09-30");
  // 같은 기록(같은 id). 날짜 입력은 id에 안 들어감
  assert.equal(given.records[0].id, none.records[0].id);
});

test("R-02 결정: 파일 속 선수 이름을 label에 넣지 않음", async () => {
  const tm = read(fixture("trackman.csv"));
  const a = await toRecords(tm, { person: pick(tm, "pitch", "Kim, Minsu"), side: "R", install: INSTALL }, NOW);
  const rp = read(fixture("rapsodo_pitching.csv"));
  const b = await toRecords(rp, { person: rp.people[0].key, side: "R", install: INSTALL }, NOW);
  assert.ok([...a.records, ...b.records].every((r) => r.label === null));
});

test("setting: Inning · GameID로 경기 추정 + 근거, 없으면 연습, 사용자 선택이 이김", async () => {
  const tm = read(fixture("trackman.csv"));
  const g = devices.guessSetting(tm);
  assert.equal(g.setting, "game");
  assert.ok(g.why.length > 0);
  const practice = read(csv(TM_HEAD, ["1,2026-04-12,13:00:00,A,Right,B,Right,InPlay,90,6,0,2.5,u-1"]));
  assert.equal(devices.guessSetting(practice).setting, null);
  const p = pick(tm, "pitch", "Kim, Minsu");
  const chosen = await toRecords(tm, { person: p, side: "R", install: INSTALL, setting: null }, NOW);
  assert.ok(chosen.records.every((r) => r.context?.setting === null));
  const dflt = await toRecords(tm, { person: p, side: "R", install: INSTALL }, NOW);
  assert.ok(dflt.records.every((r) => r.context?.setting === "game"));
});
