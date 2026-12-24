// 골반 기울기 · 회전, 머리 이동 기준표 생성: 로컬 재생 파일(pipeline/build.py 결과)에 lib/axis.ts 적용
// 기록 화면과 같은 계산이라 한 기록의 값을 기준표와 바로 견줄 수 있음
//
// 사용: pnpm axis-ref [--dir data/out]
// 입력: {dir}/{pitching,hitting}/trials/*.{json,bin} · trials.csv(선수 번호 · 키)
// 출력: public/data/axis-ref.json + pipeline/coach/results/features_*.csv 머리 이동과의 차이(화면 출력)

import { readFileSync, writeFileSync } from "node:fs";
import { AXIS_METRICS, axisMetrics, computeAxis, type AxisKey, type AxisRef, type AxisRefRow } from "../lib/axis.ts";
import type { MotionType, Trial, TrialHeader } from "../lib/trial.ts";

const i = process.argv.indexOf("--dir");
const DIR = i >= 0 ? process.argv[i + 1] : "data/out";
const SETS = { pitch: "pitching", swing: "hitting" } as const;
const IN_TO_CM = 2.54;
const r2 = (v: number) => Math.round(v * 100) / 100;

// 따옴표로 감싼 칸(events의 JSON, 안쪽 따옴표는 "")을 지키는 CSV 읽기
function readCsv(path: string): Record<string, string>[] {
  const [head, ...rows] = readFileSync(path, "utf8").trim().split(/\r?\n/).map((line) =>
    [...line.matchAll(/(?:^|,)(?:"((?:[^"]|"")*)"|([^,]*))/g)].map((m) => m[1]?.replaceAll('""', '"') ?? m[2]),
  );
  return rows.map((r) => Object.fromEntries(head.map((h, k) => [h, r[k]])));
}

function readTrial(base: string, motionType: MotionType): Trial {
  const header = JSON.parse(readFileSync(`${base}.json`, "utf8")) as TrialHeader;
  const buf = readFileSync(`${base}.bin`);
  const data = new Float32Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
  const index = new Map(header.columns.map((c, k) => [c, k]));
  return { header, data, motionType, source: "local", col: (n) => index.get(n) ?? -1 };
}

// 같은 선수 시행끼리의 표준편차(선수별 편차 제곱합을 자유도로 합침). 시행 1개인 선수는 자유도 0
function pooledSd(rows: AxisRefRow[], key: AxisKey): number {
  const by = new Map<string, number[]>();
  for (const r of rows) {
    const v = r[key];
    if (v != null) by.set(r.athlete, [...(by.get(r.athlete) ?? []), v]);
  }
  let ss = 0, df = 0;
  for (const xs of by.values()) {
    const m = xs.reduce((a, b) => a + b, 0) / xs.length;
    ss += xs.reduce((a, b) => a + (b - m) ** 2, 0);
    df += xs.length - 1;
  }
  return Math.sqrt(ss / df);
}

const out: AxisRef = {
  version: 1,
  built: new Date().toISOString().slice(0, 10),
  license: "OpenBiomechanics Project (Driveline Baseball), CC BY-NC-SA 4.0",
  note: "lib/axis.ts로 계산. 각도는 도, 거리는 cm. 머리 이동과 회전은 앞발 착지(투구) · 앞발 고정(타격)에서 릴리스 · 임팩트까지.",
  counts: { pitch: { trials: 0, athletes: 0, withHead: 0 }, swing: { trials: 0, athletes: 0, withHead: 0 } },
  sem: { pitch: {}, swing: {} },
  mdc95: { pitch: {}, swing: {} },
  pitch: [],
  swing: [],
};

for (const motion of ["pitch", "swing"] as const) {
  const list = readCsv(`${DIR}/${SETS[motion]}/trials.csv`).sort((a, b) => a.id.localeCompare(b.id));
  const feat = new Map(readCsv(`pipeline/coach/results/features_${SETS[motion]}.csv`).map((r) => [`${motion}-${r[`session_${motion}`]}`, r]));
  const diffs: Record<string, { id: string; d: number }[]> = { head_dx: [], head_dy: [], head_dz: [], head_disp: [] };
  let onlyOurs = 0, onlyCsv = 0;
  const skipped = { missing: 0, order: 0 };
  for (const row of list) {
    const a = computeAxis(readTrial(`${DIR}/${SETS[motion]}/trials/${row.id}`, motion));
    if (!a.summary) {
      skipped[a.issue!]++;
      continue;
    }
    const s = a.summary;
    out[motion].push({
      id: row.id,
      athlete: row.athlete_id,
      ...Object.fromEntries(axisMetrics(motion).map((d) => [d.key, s[d.key] === null ? null : r2(s[d.key]!)])),
    });
    const f = feat.get(row.id);
    const has = !!f?.head_disp;
    if (has !== (a.headState === "ok")) {
      if (has) onlyCsv++;
      else onlyOurs++;
      continue;
    }
    if (!has) continue;
    const cm = Number(row.height_in) * IN_TO_CM;
    for (const [col, key] of [["head_dx", "headX"], ["head_dy", "headY"], ["head_dz", "headZ"], ["head_disp", "headDist"]] as const) {
      diffs[col].push({ id: row.id, d: Math.abs(Number(f![col]) * cm - s[key]!) });
    }
  }
  const rows = out[motion];
  out.counts[motion] = {
    trials: rows.length,
    athletes: new Set(rows.map((r) => r.athlete)).size,
    withHead: rows.filter((r) => r.headX != null).length,
  };
  for (const d of axisMetrics(motion)) {
    const sem = pooledSd(rows, d.key);
    out.sem[motion][d.key] = r2(sem);
    out.mdc95[motion][d.key] = r2(1.96 * Math.SQRT2 * sem);
  }
  console.log(motion, out.counts[motion], "제외", skipped, "MDC95", out.mdc95[motion]);
  console.log(`  머리 값이 한쪽에만 있는 시행: 이 표 ${onlyOurs} · features CSV ${onlyCsv}`);
  for (const [col, xs] of Object.entries(diffs)) {
    xs.sort((a, b) => a.d - b.d);
    const max = xs[xs.length - 1];
    console.log(`  ${col} 차이(cm): 중앙값 ${xs[xs.length >> 1]?.d.toFixed(3)} · 최대 ${max?.d.toFixed(3)} (${max?.id}) · n ${xs.length}`);
  }
}

writeFileSync("public/data/axis-ref.json", JSON.stringify(out));
console.log(`public/data/axis-ref.json: 지표 ${AXIS_METRICS.length}개`);
