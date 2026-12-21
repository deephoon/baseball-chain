// 측정 관절로 사람 형태의 몸 부위(part)를 만듭니다.
// 실측 관절: 엉덩·무릎·발목·어깨·팔꿈치·손목·손, 흉곽 3점(thorax_prox/dist/ap).
// 원시 마커(C3D)가 있으면 실측으로 씁니다: 머리 4점(위치·방향), C7·T10·CLAV·STRN(가슴 방향·두께),
// 골반 ASIS·PSIS(골반 방향), 발 HEE·TOE·ANK(발 방향), 손 WRA·WRB·FIN(손 방향).
// 마커가 없거나 가려진 프레임은 표준 신체 비율로 추정합니다.
// 3D 장면 입력: lib/trialClean.ts visualTrial()로 결측 · 어긋난 마커 · 팔다리 길이를 고친 복사본(시각화용 보정)
// 좌표: three.js(y 위쪽). jointAt()이 이미 바꾼 좌표를 씁니다.

import { jointAt, markerAt, type Trial } from "./trial";

export type V3 = [number, number, number];

export type Shape =
  | "pelvis"
  | "abdomen"
  | "chest"
  | "neck"
  | "cap"
  | "head"
  | "clavicle"
  | "upper_arm"
  | "forearm"
  | "hand"
  | "thigh"
  | "shank"
  | "foot"
  | "joint"
  | "bat";

export type Part = {
  key: string;
  shape: Shape;
  // 색 기준이 되는 운동 에너지 분절 이름입니다. 없으면 기본 색입니다.
  keSegment?: string;
  estimated: boolean;
};

export type Pose = {
  visible: boolean;
  origin: V3; // 부위 아래쪽 끝(모양의 y = 0)
  x: V3; // 옆 방향(단위 벡터)
  y: V3; // 길이 방향(단위 벡터)
  z: V3; // 앞 방향(단위 벡터)
  scale: V3; // x 반폭, y 길이, z 반두께
};

export const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const mul = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
export const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: V3, b: V3): V3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export const len = (a: V3) => Math.hypot(a[0], a[1], a[2]);
export const norm = (a: V3): V3 => {
  const l = len(a);
  return l > 1e-9 ? mul(a, 1 / l) : [0, 1, 0];
};
export const mid = (a: V3, b: V3): V3 => mul(add(a, b), 0.5);
// a에서 b 방향 성분을 뺀 단위 벡터입니다.
export const ortho = (a: V3, b: V3): V3 => {
  const projected = sub(a, mul(b, dot(a, b)));
  if (len(projected) > 1e-7) return norm(projected);
  // 관절이 일직선이 되더라도 회전축이 서로 겹치지 않도록 한다.
  return norm(cross(b, Math.abs(b[0]) < 0.8 ? [1,0,0] : [0,1,0]));
};

const HIDDEN: Pose = { visible: false, origin: [0, 0, 0], x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1], scale: [1, 1, 1] };

type Side = "lead" | "rear" | "throw" | "glove";

// 몸 오른쪽/왼쪽이 데이터의 어느 쪽인지 정합니다.
export function sides(trial: Trial) {
  const right = trial.header.handedness !== "L";
  const pitch = trial.motionType === "pitch";
  const armR: Side = pitch ? (right ? "throw" : "glove") : right ? "rear" : "lead";
  const armL: Side = pitch ? (right ? "glove" : "throw") : right ? "lead" : "rear";
  const legR: Side = right ? "rear" : "lead";
  const legL: Side = right ? "lead" : "rear";
  return { armR, armL, legR, legL };
}

export type Rig = {
  parts: Part[];
  scale: number;
  hasMarkers: boolean;
  pose: (frame: number, out: Pose[]) => void;
};

// 실측 배트 관절(bat_handle·bat_sweet_spot) 기준 배트 위치·방향 계산함
export function batPose(trial: Trial, frame: number): Pose | null {
  const bh = jointAt(trial, frame, "bat_handle");
  const bs = jointAt(trial, frame, "bat_sweet_spot");
  if (!bh || !bs) return null;
  const d = norm(sub(bs, bh));
  const knob = add(bh, mul(d, -0.12));
  const end = add(bs, mul(d, 0.14));
  const l = len(sub(end, knob));
  if (l < 1e-4) return null;
  const x = ortho(Math.abs(d[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], d);
  return { visible: true, origin: knob, x, y: d, z: cross(x, d), scale: [1, l, 1] };
}

// 마커 없는 발 추정(심플 · 유니폼 모형 공용). 무릎이 향한 방향(엉덩–발목 선에서 무릎까지)을 바닥에 투영해 발 앞 방향으로 씀
// 다리가 거의 펴져 있으면 골반 앞 방향과 섞음
export function estimateFoot(hp: V3, kn: V3, an: V3, pFwd: V3, scale: number): { heel: V3; toe: V3; fwd: V3 } {
  const axis = norm(sub(an, hp));
  const toKnee = sub(sub(kn, hp), mul(axis, dot(sub(kn, hp), axis)));
  const w = Math.min(1, len(toKnee) / 0.06);
  let fwd: V3 = add(mul(norm(toKnee), w), mul(pFwd, 1 - w));
  fwd = norm([fwd[0], 0, fwd[2]]);
  const heel = add(an, add(mul(fwd, -0.06 * scale), [0, -0.06 * scale, 0]));
  const toe = add(heel, add(mul(fwd, 0.26 * scale), [0, -0.01 * scale, 0]));
  return { heel, toe, fwd };
}

export const avg = (...pts: (V3 | null)[]): V3 | null => {
  if (pts.length === 0 || pts.some((p) => !p)) return null;
  const n = pts.length;
  return (pts as V3[]).reduce<V3>((a, p) => [a[0] + p[0] / n, a[1] + p[1] / n, a[2] + p[2] / n], [0, 0, 0]);
};

export function buildRig(trial: Trial): Rig {
  const s = sides(trial);
  const J = (f: number, name: string) => jointAt(trial, f, name);
  const M = (f: number, name: string) => markerAt(trial, f, name);
  const hasMarkers = (trial.header.markers?.length ?? 0) > 0;

  // 신체 크기 배율: 다리 길이(허벅지+정강이) ÷ 0.88 m(키 180 cm 기준).
  const scale = (() => {
    const lengths: number[] = [];
    for (let f = 0; f < trial.header.frames; f += 10) {
      const h = J(f, "lead_hip"), k = J(f, "lead_knee"), a = J(f, "lead_ankle");
      if (h && k && a) lengths.push(len(sub(h,k)) + len(sub(k,a)));
    }
    lengths.sort((a,b) => a-b);
    return lengths.length ? Math.min(1.15, Math.max(0.85, lengths[lengths.length >> 1] / 0.88)) : 1;
  })();

  const arm = (side: Side, lr: "R" | "L") => {
    const seg = (n: string) => (trial.col(`ke_${n}_${side}`) >= 0 ? `${n}_${side}` : undefined);
    return [
      { key: `clavicle_${lr}`, shape: "clavicle" as const, keSegment: "torso", estimated: !hasMarkers },
      { key: `upper_arm_${lr}`, shape: "upper_arm" as const, keSegment: seg("upper_arm"), estimated: false },
      { key: `forearm_${lr}`, shape: "forearm" as const, keSegment: seg("forearm"), estimated: false },
      { key: `hand_${lr}`, shape: "hand" as const, keSegment: seg("hand"), estimated: false },
    ];
  };
  const leg = (side: "lead" | "rear", lr: "R" | "L") => [
    { key: `thigh_${lr}`, shape: "thigh" as const, keSegment: `thigh_${side}`, estimated: false },
    { key: `shank_${lr}`, shape: "shank" as const, keSegment: `shank_${side}`, estimated: false },
    { key: `foot_${lr}`, shape: "foot" as const, keSegment: `shank_${side}`, estimated: !hasMarkers },
  ];
  const jointNames = [
    "shoulder_R", "shoulder_L", "elbow_R", "elbow_L", "wrist_R", "wrist_L",
    "hip_R", "hip_L", "knee_R", "knee_L", "ankle_R", "ankle_L",
  ];
  const hasBat = !!trial.header.joints.bat_handle;

  const parts: Part[] = [
    { key: "pelvis", shape: "pelvis", keSegment: "pelvis", estimated: false },
    { key: "abdomen", shape: "abdomen", keSegment: "pelvis", estimated: !hasMarkers },
    { key: "chest", shape: "chest", keSegment: "torso", estimated: false },
    { key: "neck", shape: "neck", keSegment: "torso", estimated: !hasMarkers },
    { key: "head", shape: "head", keSegment: "torso", estimated: !hasMarkers },
    { key: "cap", shape: "cap", keSegment: "torso", estimated: true },
    ...arm(s.armR, "R"),
    ...arm(s.armL, "L"),
    ...leg(s.legR as "lead" | "rear", "R"),
    ...leg(s.legL as "lead" | "rear", "L"),
    ...jointNames.map((k) => ({ key: `joint_${k}`, shape: "joint" as const, estimated: false })),
    ...(hasBat ? [{ key: "bat", shape: "bat" as const, estimated: false }] : []),
  ];
  const index = new Map(parts.map((p, i) => [p.key, i]));

  const measure = (f: number, out: Pose[]) => {
    for (let i = 0; i < parts.length; i++) out[i] = HIDDEN;
    const set = (key: string, p: Pose) => {
      const i = index.get(key);
      if (i !== undefined) out[i] = p;
    };
    // a → b 방향의 길쭉한 부위입니다. side는 옆 방향 기준(없으면 임의)입니다.
    const limb = (key: string, a: V3, b: V3, rx: number, rz: number, side?: V3, extend = 0) => {
      const d = sub(b, a);
      const l = len(d);
      if (l < 1e-4) return;
      const y = mul(d, 1 / l);
      let x = side ? ortho(side, y) : ortho(Math.abs(y[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], y);
      if (!Number.isFinite(x[0])) x = [1, 0, 0];
      const z = cross(x, y);
      set(key, { visible: true, origin: sub(a, mul(y, extend * l)), x, y, z, scale: [rx * scale, l * (1 + 2 * extend), rz * scale] });
    };
    const ball = (key: string, p: V3 | null, r: number) => {
      if (!p) return;
      set(key, { visible: true, origin: p, x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1], scale: [r * scale, r * scale, r * scale] });
    };

    const hipR = J(f, `${s.legR}_hip`), hipL = J(f, `${s.legL}_hip`);
    const shR = J(f, `${s.armR}_shoulder`), shL = J(f, `${s.armL}_shoulder`);
    const tp = J(f, "thorax_prox"), td = J(f, "thorax_dist");
    if (!hipR || !hipL || !shR || !shL || !tp || !td) return;

    // 몸통 좌표: 위(흉곽 축), 오른쪽(어깨 선), 앞(위 × 오른쪽).
    const tUp = norm(sub(tp, td));
    const tRight = ortho(sub(shR, shL), tUp);
    const tFwd = cross(tUp, tRight);
    // 선수의 오른쪽 × 위는 뒤쪽이다. 회전 행렬에는 왼쪽·위·앞을 써서 반사를 피한다.
    // 골반 좌표: 오른쪽(엉덩 선), 위(몸통 위 방향을 직교화), 앞.
    const pc = mid(hipR, hipL);
    const pRight = norm(sub(hipR, hipL));
    const pUp = ortho(tUp, pRight);
    const pFwd = cross(pUp, pRight);
    const hipW = len(sub(hipR, hipL));
    const shW = len(sub(shR, shL));

    // 골반: 마커(ASIS·PSIS)가 있으면 실제 골반 방향·폭·두께를 씁니다.
    const lasi = M(f, "LASI"), rasi = M(f, "RASI"), lpsi = M(f, "LPSI"), rpsi = M(f, "RPSI");
    const asi = avg(lasi, rasi), psi = avg(lpsi, rpsi);
    if (asi && psi && lasi && rasi) {
      const r = norm(sub(rasi, lasi));
      const fw = ortho(sub(asi, psi), r);
      const up = cross(r, fw);
      const c = avg(asi, psi)!;
      set("pelvis", {
        visible: true,
        origin: add(c, mul(up, -0.155 * scale)),
        x: mul(r, -1), y: up, z: fw,
        scale: [len(sub(rasi, lasi)) / 2 + 0.035, 0.23 * scale, len(sub(asi, psi)) / 2 + 0.015],
      });
    } else {
      set("pelvis", {
        visible: true,
        origin: add(pc, mul(pUp, -0.07 * scale)),
        x: mul(pRight, -1), y: pUp, z: pFwd,
        scale: [hipW / 2 + 0.06 * scale, 0.2 * scale, 0.1 * scale],
      });
    }

    // 가슴: 마커(C7·CLAV 위, T10·STRN 아래)가 있으면 실제 가슴 방향과 앞뒤 두께를 씁니다.
    const c7 = M(f, "C7"), clav = M(f, "CLAV"), t10 = M(f, "T10"), strn = M(f, "STRN");
    const top = avg(c7, clav), low = avg(t10, strn);
    let cUp = tUp, cRight = tRight, cFwd = tFwd;
    let chestBase = add(td, mul(tUp, -0.1 * scale));
    let chestTop = add(tp, mul(tUp, 0.02 * scale));
    let depth = 0.115 * scale;
    let neckBase = add(tp, mul(tFwd, 0.01 * scale));
    if (top && low && c7 && clav && t10 && strn) {
      cUp = norm(sub(top, low));
      cFwd = ortho(sub(add(clav, strn), add(c7, t10)), cUp);
      cRight = cross(cFwd, cUp);
      depth = len(sub(clav, c7)) / 2 + 0.01;
      chestBase = add(low, mul(cUp, -0.07 * scale));
      chestTop = add(top, mul(cUp, -0.01 * scale));
      neckBase = add(top, mul(cUp, -0.02 * scale));
    }
    // 어깨 폭: 견봉 마커(LSHO·RSHO)가 있으면 씁니다.
    const lsho = M(f, "LSHO"), rsho = M(f, "RSHO");
    const chestHalfW = Math.max(0.16 * scale, (lsho && rsho ? len(sub(rsho, lsho)) : shW) * 0.48);
    set("chest", {
      visible: true,
      origin: chestBase,
      x: mul(cRight, -1), y: cUp, z: cFwd,
      scale: [chestHalfW, len(sub(chestTop, chestBase)), depth],
    });

    // 허리: 골반 위 → 가슴 아래. 옆 방향은 골반과 가슴의 중간입니다.
    const absBase = add(pc, mul(pUp, 0.06 * scale));
    limb("abdomen", absBase, add(chestBase, mul(cUp, 0.06 * scale)), 0.115, Math.min(0.095, depth / scale), add(pRight, cRight), 0.06);

    // 머리: 머리 마커 4점이 있으면 실제 위치와 방향(앞·옆·위)을 씁니다.
    const lf = M(f, "LFHD"), rf = M(f, "RFHD"), lb = M(f, "LBHD"), rb = M(f, "RBHD");
    const hc = avg(lf, rf, lb, rb);
    if (hc && lf && rf && lb && rb) {
      const hr = norm(sub(add(rf, rb), add(lf, lb)));
      // 이마·뒤통수 마커의 부착 경사를 그대로 쓰면 턱이 과하게 들린다.
      const front = ortho(sub(add(lf, rf), add(lb, rb)), hr);
      const up = cross(hr, front);
      const lift = Math.asin(Math.max(0, Math.min(1, front[1])));
      const angle = 0.85 * (lift - 0.08 * Math.tanh(lift / 0.08));
      const hf = add(mul(front, Math.cos(angle)), mul(up, -Math.sin(angle)));
      const hu = cross(hr, hf);
      const halfW = 0.094 * scale;
      // 머리 마커는 이마에 붙어 있다. 숙일 때 마커 이동을 목 길이로 옮기지 않는다.
      const pivot = add(hc, add(mul(hu, -0.11 * scale), mul(hf, 0.01)));
      const neck = sub(pivot, neckBase);
      const dir = len(neck) > 0.001 ? norm(neck) : cUp;
      const reach = Math.max(0.065 * scale, Math.min(0.135 * scale, len(neck)));
      const chin = sub(add(neckBase, mul(dir, reach)), mul(hu, 0.04 * scale));
      set("head", { visible: true, origin: chin, x: mul(hr, -1), y: hu, z: hf, scale: [halfW * 0.95, 0.222 * scale, halfW * 1.1] });
      limb("neck", neckBase, add(chin, mul(hu, 0.04 * scale)), 0.05, 0.052, hr, 0.05);
    } else {
      const neckTop = add(neckBase, mul(cUp, 0.11 * scale));
      limb("neck", neckBase, neckTop, 0.05, 0.05, cRight);
      set("head", {
        visible: true,
        origin: add(neckTop, mul(cFwd, 0.015 * scale)),
        x: mul(cRight, -1), y: cUp, z: cFwd,
        scale: [0.078 * scale, 0.23 * scale, 0.1 * scale],
      });
    }

    set("cap", out[index.get("head")!]);
    const bp = batPose(trial, f);
    // 팔: 쇄골(추정) → 위팔 → 아래팔 → 손.
    for (const [side, lr] of [[s.armR, "R"], [s.armL, "L"]] as const) {
      const sh = lr === "R" ? shR : shL;
      const el = J(f, `${side}_elbow`), wr = J(f, `${side}_wrist`), hd = J(f, `${side}_hand`);
      const clavStart = clav ? add(clav, mul(cFwd, -0.058 * scale)) : add(tp, mul(tUp, -0.03 * scale));
      limb(`clavicle_${lr}`, clavStart, sh, 0.053, 0.043, tFwd);
      ball(`joint_shoulder_${lr}`, sh, 0.05);
      if (!el) continue;
      limb(`upper_arm_${lr}`, sh, el, 0.05, 0.048, tFwd, 0.04);
      ball(`joint_elbow_${lr}`, el, 0.038);
      if (!wr) continue;
      limb(`forearm_${lr}`, el, wr, 0.042, 0.036, sub(sh, el), 0.03);
      ball(`joint_wrist_${lr}`, wr, 0.028);
      // 손목은 고정하고 손끝만 손잡이 축을 감싸도록 추정한다.
      if (bp) {
        const along = Math.max(0.035, Math.min(0.23, dot(sub(wr, bp.origin), bp.y)));
        const grip = add(bp.origin, mul(bp.y, along));
        const reach = sub(grip, wr);
        if (len(reach) > 0.01 && len(reach) < 0.21) {
          limb(`hand_${lr}`, wr, add(grip, mul(norm(reach), 0.038)), 0.044, 0.038, bp.y, 0.04);
          continue;
        }
      }
      const P = lr === "R" ? "R" : "L";
      const wa = M(f, `${P}WRA`), wb = M(f, `${P}WRB`), fin = M(f, `${P}FIN`);
      if (wa && wb && fin) {
        // 손(마커 실측): 손목 두 점의 중점 → 손가락 마커(3번째 손허리뼈 머리) 방향.
        // 손가락은 마커보다 앞으로 0.85배 더 늘려 덮습니다(손가락 길이는 추정).
        const wc = mid(wa, wb);
        const tip = add(wr, mul(norm(sub(fin, wc)), Math.min(0.19 * scale, len(sub(fin, wc)) * 1.85)));
        limb(`hand_${lr}`, wr, tip, Math.min(0.052 * scale, len(sub(wa, wb)) / 2 + 0.006), 0.03, sub(wa, wb));
      } else if (hd) {
        // 손: 손목 → 손 중심 방향으로 2.1배 늘려 손가락 끝까지 덮습니다.
        const tip = add(wr, mul(norm(sub(hd, wr)), Math.min(0.19 * scale, len(sub(hd, wr)) * 2.1)));
        const palmSide = cross(sub(wr, el), sub(hd, wr));
        limb(`hand_${lr}`, wr, tip, 0.042, 0.03, len(palmSide) > 1e-6 ? palmSide : undefined);
      }
    }

    // 다리: 허벅지 → 정강이 → 발(추정).
    for (const [side, lr] of [[s.legR, "R"], [s.legL, "L"]] as const) {
      const hp = lr === "R" ? hipR : hipL;
      const kn = J(f, `${side}_knee`), an = J(f, `${side}_ankle`);
      ball(`joint_hip_${lr}`, hp, 0.065);
      if (!kn) continue;
      // 옆 방향: 무릎이 굽는 면의 법선입니다. 다리가 펴지면 골반 오른쪽을 씁니다.
      const bend = an ? cross(sub(hp, kn), sub(an, kn)) : pRight;
      const legSide = len(bend) > 1e-4 ? bend : pRight;
      limb(`thigh_${lr}`, hp, kn, 0.075, 0.08, legSide, 0.03);
      ball(`joint_knee_${lr}`, kn, 0.052);
      if (!an) continue;
      limb(`shank_${lr}`, kn, an, 0.055, 0.06, legSide, 0.03);
      ball(`joint_ankle_${lr}`, an, 0.04);
      const LR = lr === "R" ? "R" : "L";
      const hee = M(f, `${LR}HEE`), toeM = M(f, `${LR}TOE`);
      if (hee && toeM) {
        // 발(마커 실측): 뒤꿈치 → 발가락 마커. 마커는 피부 위에 있으므로 발바닥 쪽으로 조금 내립니다.
        const fd = norm(sub(toeM, hee));
        const lat = M(f, `${LR}ANK`), med = M(f, `${LR}MANK`);
        // 신발의 로컬 +z는 발등. 발이 수직으로 들려도 발목 쪽으로 유지한다.
        const up = sub(an, hee);
        let side = lat && med ? sub(lat, med) : cross(fd, up);
        if (dot(cross(side, fd), up) < 0) side = mul(side, -1);
        const sole = mul(norm(cross(side, fd)), -0.018);
        const heel = add(add(hee, mul(fd, -0.01)), sole);
        const shoe = len(sub(toeM, hee)) + 0.037 * scale;
        limb(`foot_${lr}`, heel, add(heel, mul(fd, shoe)), 0.049, 0.04, side);
        continue;
      }
      const { heel, toe, fwd } = estimateFoot(hp, kn, an, pFwd, scale);
      limb(`foot_${lr}`, heel, toe, 0.045, 0.035, cross(fwd, [0, 1, 0]));
    }

    // 실측 배트 위치 적용함
    if (bp) set("bat", bp);
  };

  // 관절이 펴질 때 굽힘 면의 부호가 바뀌면 한 프레임에 180도 뒤집힐 수 있다.
  // 측정한 길이·진행 방향은 보존하고 단면의 부호만 시간순으로 정한다.
  // 프레임별 부호를 저장하므로 역재생·임의 탐색에서도 동일한 자세가 나온다.
  const axes = parts.flatMap(({shape}, i) =>
    ["upper_arm", "forearm", "hand", "thigh", "shank", "foot", "bat"].includes(shape) ? [i] : []);
  const reverse = new Uint8Array(trial.header.frames * parts.length);
  const last: (V3 | undefined)[] = [];
  const sample: Pose[] = [];
  let computed = -1;
  const pose = (frame: number, out: Pose[]) => {
    const f = Number.isFinite(frame) ? Math.max(0, Math.min(trial.header.frames - 1, Math.round(frame))) : 0;
    const cached = f <= computed;
    while (computed < f) {
      computed++;
      const current = computed === f ? out : sample;
      measure(computed, current);
      for (const i of axes) {
        const p = current[i], previous = last[i];
        if (!p.visible) continue;
        const flip = previous && dot(previous, p.x) < 0;
        reverse[computed * parts.length + i] = flip ? 1 : 0;
        last[i] = flip ? mul(p.x,-1) : p.x;
      }
    }
    if (cached) measure(f, out);
    for (const i of axes) {
      if (!reverse[f * parts.length + i]) continue;
      // 발등을 바로잡을 때 발바닥 쪽으로 내린 원점도 같은 방향으로 옮긴다.
      if (parts[i].shape === "foot" && M(f, parts[i].key.endsWith("_R") ? "RHEE" : "LHEE")) {
        out[i].origin = add(out[i].origin, mul(out[i].z,0.036));
      }
      out[i].x = mul(out[i].x,-1);
      out[i].z = mul(out[i].z,-1);
    }
  };
  return { parts, scale, hasMarkers, pose };
}
