import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createTorso } from "../lib/torso.ts";
import { buildRig, cross, dot, type Pose } from "../lib/rig.ts";
import { motionOf, SAMPLE_TRIALS, type TrialHeader } from "../lib/trial.ts";

test("Blender의 심플 모델은 부위마다 변환을 굽지 않은 로컬 메시를 제공한다", async () => {
  const { GLTFLoader } = await import("three/addons/loaders/GLTFLoader.js");
  const { Mesh } = await import("three");
  const bytes = readFileSync(new URL("../public/models/mannequin.glb", import.meta.url));
  const { scene } = await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer, "");
  for (const name of ["head", "cap", "neck", "chest", "abdomen", "pelvis", "clavicle", "upper_arm",
    "forearm", "hand", "thigh", "shank", "foot", "bat"]) {
    const mesh = scene.getObjectByName(name);
    assert.ok(mesh instanceof Mesh, name);
    assert.ok(mesh.position.length() === 0 && mesh.quaternion.w === 1, name);
    assert.deepEqual(mesh.scale.toArray(), [1, 1, 1]);
    mesh.geometry.computeBoundingBox();
    const { min, max } = mesh.geometry.boundingBox!;
    assert.ok(min.y < (name === "cap" ? 0.6 : 0.1) && max.y > 0.9 && max.y < 1.2, name);
    assert.ok(mesh.geometry.attributes.normal.array.every(Number.isFinite), name);
  }
});

for (const { id } of SAMPLE_TRIALS) {
  test(`${id} 심플 모델의 모든 프레임에 반사나 비정상적인 회전축이 없다`, () => {
    const motionType = motionOf(id);
    const base = `../public/samples/${motionType}/${id}`;
    const header: TrialHeader = JSON.parse(readFileSync(new URL(base + ".json", import.meta.url), "utf8"));
    const bytes = readFileSync(new URL(base + ".bin", import.meta.url));
    const data = new Float32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4);
    const rig = buildRig({ header, data, motionType, source: "sample", col: name => header.columns.indexOf(name) });
    const torso = createTorso(rig.parts, rig.scale);
    const waist = torso.segments.get("abdomen")!;
    for (const shape of ["pelvis", "chest"] as const) {
      const section = torso.segments.get(shape)!;
      assert.equal(section.attributes.position, waist.attributes.position);
      assert.equal(section.attributes.normal, waist.attributes.normal);
      const seam = new Set(section.index!.array);
      assert.ok(waist.index!.array.some(i => seam.has(i)));
    }
    const poses: Pose[] = [];
    for (let frame = 0; frame < header.frames; frame++) {
      rig.pose(frame, poses);
      assert.ok(poses.some(p => p.visible));
      torso.update(frame, poses);
      assert.ok(waist.attributes.position.array.every(Number.isFinite));
      assert.ok(waist.attributes.normal.array.every(Number.isFinite));
      assert.equal(poses[rig.parts.findIndex(p => p.shape === "head")],
        poses[rig.parts.findIndex(p => p.shape === "cap")]);
      poses.forEach(({ visible, x, y, z, scale, origin }, i) => {
        if (!visible) return;
        const where = `${frame} · ${rig.parts[i].key}`;
        assert.ok(Math.abs(dot(cross(x, y), z) - 1) < 1e-6, where);
        assert.ok(origin.every(Number.isFinite) && scale.every(v => Number.isFinite(v) && v > 0), where);
      });
    }
    torso.dispose();
  });
}

test("한 프레임씩 재생하거나 역순 탐색해도 단면이 뒤집히지 않고 같은 자세가 나온다", () => {
  for (const { id } of SAMPLE_TRIALS) {
    const motionType = motionOf(id);
    const base = `../public/samples/${motionType}/${id}`;
    const header: TrialHeader = JSON.parse(readFileSync(new URL(base + ".json", import.meta.url), "utf8"));
    const bytes = readFileSync(new URL(base + ".bin", import.meta.url));
    const trial = { header, motionType, source: "sample" as const,
      data: new Float32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4),
      col: (name: string) => header.columns.indexOf(name) };
    const rig = buildRig(trial);
    const seek = buildRig(trial);
    const snapshots: Pose[][] = [];
    for (let f = 0; f < header.frames; f++) {
      const current: Pose[] = [];
      rig.pose(f, current);
      snapshots.push(current);
      for (const [i,p] of current.entries()) {
        const prev = snapshots[f-1]?.[i];
        if (p.visible && prev?.visible) assert.ok(dot(prev.x,p.x) >= 0, rig.parts[i].key);
        if (rig.parts[i].shape === "neck") assert.ok(p.scale[1] < 0.18);
      }
    }
    const actual: Pose[] = [];
    for (let f = header.frames - 1; f >= 0; f -= 13) {
      seek.pose(f, actual);
      assert.deepEqual(actual, snapshots[f]);
    }
    seek.pose(header.frames, actual);
    assert.deepEqual(actual, snapshots.at(-1));
    seek.pose(-1, actual);
    assert.deepEqual(actual, snapshots[0]);
  }
});
