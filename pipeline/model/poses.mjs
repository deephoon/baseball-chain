// node --import ./scripts/ts-resolve.mjs --experimental-strip-types pipeline/model/poses.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { buildRig } from "../../lib/rig.ts";
import { frameAtTime, motionOf, SAMPLE_TRIALS } from "../../lib/trial.ts";

const poses = SAMPLE_TRIALS.map(({id}) => {
  const motionType = motionOf(id);
  const path = `public/samples/${motionType}/${id}`;
  const header = JSON.parse(readFileSync(path + ".json", "utf8"));
  const bytes = readFileSync(path + ".bin");
  const data = new Float32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4);
  const trial = {header, data, motionType, col: name => header.columns.indexOf(name)};
  const rig = buildRig(trial);
  const frames = [];
  for (let ms = -400; ms <= 200; ms += 10) {
    const pose = [];
    rig.pose(frameAtTime(trial, ms), pose);
    frames.push(pose);
  }
  return {motionType, parts: rig.parts, frames};
});
writeFileSync("pipeline/model/poses.generated.json", JSON.stringify(poses));
