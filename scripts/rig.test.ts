import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { buildRig, cross, dot, type Pose } from "../lib/rig.ts";
import { motionOf, SAMPLE_TRIALS, type TrialHeader } from "../lib/trial.ts";

test("Blender의 심플 모델은 부위마다 변환을 굽지 않은 로컬 메시를 제공한다", async () => {
  const { GLTFLoader } = await import("three/addons/loaders/GLTFLoader.js");
  const { Mesh } = await import("three");
  const bytes = readFileSync(new URL("../public/models/mannequin.glb", import.meta.url));
  const { scene } = await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer, "");
  for (const name of ["head", "neck", "chest", "abdomen", "pelvis", "clavicle", "upper_arm",
    "forearm", "hand", "thigh", "shank", "foot", "bat"]) {
    const mesh = scene.getObjectByName(name);
    assert.ok(mesh instanceof Mesh, name);
    assert.ok(mesh.position.length() === 0 && mesh.quaternion.w === 1, name);
    assert.deepEqual(mesh.scale.toArray(), [1, 1, 1]);
    mesh.geometry.computeBoundingBox();
    const { min, max } = mesh.geometry.boundingBox!;
    assert.ok(min.y < 0.1 && max.y > 0.9 && max.y < 1.2, name);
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
    const poses: Pose[] = [];
    for (let frame = 0; frame < header.frames; frame++) {
      rig.pose(frame, poses);
      assert.ok(poses.some(p => p.visible));
      poses.forEach(({ visible, x, y, z, scale, origin }, i) => {
        if (!visible) return;
        const where = `${frame} · ${rig.parts[i].key}`;
        assert.ok(Math.abs(dot(cross(x, y), z) - 1) < 1e-6, where);
        assert.ok(origin.every(Number.isFinite) && scale.every(v => Number.isFinite(v) && v > 0), where);
      });
    }
  });
}
