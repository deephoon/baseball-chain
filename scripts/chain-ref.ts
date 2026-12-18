// 프로 기준표를 만듭니다: Storage의 시행 1,088개에 lib/chain.ts를 적용합니다.
// 폰 영상과 같은 계산을 쓰므로, 두 결과를 바로 비교할 수 있습니다.
//
// 사용:
//   node --experimental-strip-types scripts/chain-ref.ts --catalog catalog.json [--limit 50]
//   catalog.json = [{ id, motion, hand, mph, level }, ...]
//   (없으면 NEXT_PUBLIC_SUPABASE_URL/ANON_KEY로 DB에서 읽습니다.)
// 출력: public/data/chain-ref.json

import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { POST_EVENT_MS, computeChain, type ChainInput, type ChainRef, type RefRow } from "../lib/chain.ts";

type Header = {
  id: string;
  columns: string[];
  frames: number;
  sample_hz: number;
  events_ms: Record<string, number>;
  joints: Record<string, string>;
};
type CatRow = { id: string; motion: "pitch" | "swing"; hand: "L" | "R" | null; mph: number | null; level: string | null };

const args = process.argv.slice(2);
const arg = (k: string) => {
  const i = args.indexOf(k);
  return i >= 0 ? args[i + 1] : undefined;
};
const BASE = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? "https://nlxsvohkjzlonjbsjqok.supabase.co").replace(/\/$/, "");

async function catalog(): Promise<CatRow[]> {
  const file = arg("--catalog");
  if (file) return JSON.parse(readFileSync(file, "utf8"));
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!key) throw new Error("--catalog 파일이나 NEXT_PUBLIC_SUPABASE_ANON_KEY가 필요합니다.");
  const out: CatRow[] = [];
  for (let off = 0; ; off += 1000) {
    const r = await fetch(
      `${BASE}/rest/v1/trials?select=id,motion_type,handedness,result_mph,athletes(level)&order=id.asc&limit=1000&offset=${off}`,
      { headers: { apikey: key, Authorization: `Bearer ${key}` } },
    );
    const page = (await r.json()) as { id: string; motion_type: "pitch" | "swing"; handedness: string | null; result_mph: number | null; athletes: { level: string | null } | null }[];
    for (const p of page) {
      out.push({ id: p.id, motion: p.motion_type, hand: p.handedness === "L" || p.handedness === "R" ? p.handedness : null, mph: p.result_mph, level: p.athletes?.level ?? null });
    }
    if (page.length < 1000) break;
  }
  return out;
}

// 원본 좌표(z 위쪽)를 y 위쪽으로 바꿉니다: (x, y, z) → (x, z, -y)
function joint(h: Header, data: Float32Array, name: string): Float64Array {
  const base = h.joints[name];
  const w = h.columns.length;
  const ix = h.columns.indexOf(`${base}_x`);
  const out = new Float64Array(h.frames * 3).fill(NaN);
  if (ix < 0) return out;
  for (let f = 0; f < h.frames; f++) {
    out[f * 3] = data[f * w + ix];
    out[f * 3 + 1] = data[f * w + ix + 2];
    out[f * 3 + 2] = -data[f * w + ix + 1];
  }
  return out;
}

export function inputFromTrial(h: Header, data: Float32Array, motion: "pitch" | "swing"): ChainInput {
  const j = (n: string) => joint(h, data, n);
  const arm = motion === "pitch" ? "throw" : "lead";
  return {
    hz: h.sample_hz,
    leadHip: j("lead_hip"),
    rearHip: j("rear_hip"),
    leadShoulder: j(motion === "pitch" ? "glove_shoulder" : "lead_shoulder"),
    rearShoulder: j(motion === "pitch" ? "throw_shoulder" : "rear_shoulder"),
    armShoulder: j(`${arm}_shoulder`),
    armElbow: j(`${arm}_elbow`),
    armWrist: j(`${arm}_wrist`),
    leadKnee: j("lead_knee"),
    leadAnkle: j("lead_ankle"),
    armMode: motion === "pitch" ? "elbowExtension" : "upperArm",
  };
}

const r1 = (v: number) => Math.round(v * 10) / 10;
const r1n = (v: number | null) => (v === null ? null : r1(v));

async function one(row: CatRow): Promise<RefRow | null> {
  const [hr, br] = await Promise.all([
    fetch(`${BASE}/storage/v1/object/public/trials/${row.motion}/${row.id}.json`),
    fetch(`${BASE}/storage/v1/object/public/trials/${row.motion}/${row.id}.bin`),
  ]);
  if (!hr.ok || !br.ok) return null;
  const h = (await hr.json()) as Header;
  const data = new Float32Array(await br.arrayBuffer());
  const t0 = data[0]; // t_ms 첫 값
  const res = computeChain(inputFromTrial(h, data, row.motion), { postEventMs: POST_EVENT_MS[row.motion] });
  const eventMs = t0 + (res.eventIdx * 1000) / h.sample_hz; // 모션캡처 기준 시각(실제 이벤트 = 0)
  const trueFoot = h.events_ms.foot_contact ?? h.events_ms.front_foot_contact;
  const footAbs = res.footMs === null ? null : eventMs + res.footMs;
  return {
    id: row.id,
    mph: row.mph,
    level: row.level,
    hand: row.hand,
    pelvis: r1(res.peaks.pelvis.ms),
    torso: r1(res.peaks.torso.ms),
    arm: r1(res.peaks.arm.ms),
    tp: r1(res.gaps.torsoPelvis),
    at: r1(res.gaps.armTorso),
    ha: r1(res.gaps.handArm),
    inOrder: res.inOrder,
    sepMax: r1(res.sepMaxDeg),
    sepFoot: r1n(res.sepFootDeg),
    kneeFoot: r1n(res.kneeFootDeg),
    kneeEvent: r1(res.kneeEventDeg),
    footMs: r1n(res.footMs),
    pelvisTurn: Number.isFinite(res.turn.pelvis) ? r1(res.turn.pelvis) : null,
    torsoTurn: Number.isFinite(res.turn.torso) ? r1(res.turn.torso) : null,
    errEvent: r1(eventMs),
    errFoot: footAbs === null || trueFoot === undefined ? null : r1(footAbs - trueFoot),
  };
}

async function main() {
  let rows = await catalog();
  const limit = Number(arg("--limit") ?? 0);
  if (limit) rows = rows.slice(0, limit);
  const out: ChainRef = {
    version: 1,
    built: new Date().toISOString().slice(0, 10),
    note: "lib/chain.ts로 계산. 시각은 손 속도 최고점(임팩트·릴리스 추정) 기준 ms. OBP CC BY-NC-SA 4.0.",
    pitch: [],
    swing: [],
  };
  let done = 0;
  const queue = [...rows];
  const worker = async () => {
    for (let r = queue.shift(); r; r = queue.shift()) {
      try {
        const v = await one(r);
        if (v) out[r.motion].push(v);
      } catch (e) {
        console.error(r.id, (e as Error).message);
      }
      if (++done % 100 === 0) console.error(`${done}/${rows.length}`);
    }
  };
  await Promise.all(Array.from({ length: 8 }, worker));
  out.pitch.sort((a, b) => a.id.localeCompare(b.id));
  out.swing.sort((a, b) => a.id.localeCompare(b.id));
  mkdirSync("public/data", { recursive: true });
  writeFileSync("public/data/chain-ref.json", JSON.stringify(out));
  console.error(`pitch ${out.pitch.length}, swing ${out.swing.length}`);
}

main();
