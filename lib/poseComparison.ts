import type { Trial, MotionType } from "./trial";
import type { TrialRow } from "./levels";

export type PoseReference = { trial: Trial; fixed?: number; event: string };
export type Candidate = Pick<TrialRow, "id" | "level" | "mph">;

// 한 선수당 기록 하나. 서버에서 후보 수를 제한하고 실제 동작 데이터는 선택할 때만 읽는다.
export function comparisonOptions(rows: TrialRow[], current: TrialRow) {
  if (!current.hand) return [];
  const others = rows.filter(r => r.motion === current.motion && r.hand === current.hand &&
    r.athlete !== current.athlete && r.id !== current.id && Number.isFinite(r.mph));
  const speed = current.mph ?? 0;
  others.sort((a,b) => Math.abs(a.mph! - speed) - Math.abs(b.mph! - speed));
  const seen = new Set<string>();
  const options: Candidate[] = [];
  for (const r of others) {
    if (seen.has(r.athlete)) continue;
    seen.add(r.athlete);
    options.push({id:r.id, level:r.level, mph:r.mph});
    if (options.length === 8) break;
  }
  return options;
}

export function syncEvents(motion: MotionType) {
  return motion === "pitch" ? ["ball_release","foot_contact"] : ["contact","front_foot_contact"];
}

// 시간 기준만 맞추고 속도는 유지한다. 겹치지 않는 구간에서 마지막 자세가 멈춰 보이지 않도록 숨긴다.
export function matchFrames(source: Float32Array, reference: Float32Array, offset: number) {
  const result = new Int32Array(source.length).fill(-1);
  if (!reference.length || !Number.isFinite(offset)) return result;
  let j = 0;
  for (let i = 0; i < source.length; i++) {
    const time = source[i] + offset;
    if (!Number.isFinite(time) || time < reference[0] || time > reference[reference.length-1]) continue;
    while (j+1 < reference.length && Math.abs(reference[j+1]-time) < Math.abs(reference[j]-time)) j++;
    result[i] = j;
  }
  return result;
}
