"""실제 사람 형태의 리깅 모델(public/models/human.glb)을 만듭니다.

원본: MakeHuman hm08 기본 몸과 game_engine 뼈대(53개 뼈, 손가락 포함).
      NAVER Anny 패키지(PyPI, Apache-2.0)에 포함된 MPFB2 데이터(CC0)를 씁니다.
처리: 젊은 남성 운동선수 체형 타깃 적용 → 몸 메시 + 눈 → 뼈 위치 계산 → 스킨 가중치(상위 4개)
      → 야구 유니폼 색(정점 색) → glTF 2.0 바이너리(.glb).
좌표: y 위쪽, 몸 앞쪽 +z, 몸 왼쪽 +x, 단위 m.
사용: python -I pipeline/model/build_human.py --mpfb <anny/data/mpfb2 경로> --out public/models/human.glb
"""
from __future__ import annotations

import argparse
import gzip
import json
import struct
from pathlib import Path

import numpy as np

# 체형 타깃(macrodetails): 근육과 체중이 많은 젊은 남성 운동선수. 인종 타깃은 세 가지를 같은 비율로 섞습니다.
MACRO = {
    # 야구 선수 평균(키 185 cm, 95~110 kg)에 맞춰 근육과 체중을 함께 올립니다.
    "universal-male-young-maxmuscle-averageweight": 0.45,
    "universal-male-young-maxmuscle-maxweight": 0.35,
    "universal-male-young-averagemuscle-averageweight": 0.2,
    "caucasian-male-young": 1 / 3,
    "african-male-young": 1 / 3,
    "asian-male-young": 1 / 3,
    "height/male-young-maxmuscle-averageweight-maxheight": 0.0,
}
KEEP_GROUPS = {"body", "helper-l-eye", "helper-r-eye"}

# 유니폼 색(선형 sRGB 근사): 하의는 흰 바지, 상의는 남색 저지, 양말 남색, 신발 검정.
SKIN = (0.78, 0.58, 0.46)
HAIR = (0.12, 0.09, 0.07)
JERSEY = (0.12, 0.2, 0.36)
PANTS = (0.9, 0.9, 0.88)
SOCK = (0.12, 0.2, 0.36)
SHOE = (0.08, 0.08, 0.09)
EYE = (0.95, 0.95, 0.95)
REGION = {
    "pelvis": PANTS, "thigh": PANTS, "calf": PANTS, "foot": SHOE, "ball": SHOE,
    "spine": JERSEY, "clavicle": JERSEY, "upperarm": JERSEY,
    "neck": SKIN, "head": SKIN, "lowerarm": SKIN, "hand": SKIN,
    "thumb": SKIN, "index": SKIN, "middle": SKIN, "ring": SKIN, "pinky": SKIN, "Root": PANTS,
}


def read_obj(path: Path):
    verts, faces, groups = [], [], {}
    g = None
    for line in path.read_text().splitlines():
        if line.startswith("v "):
            verts.append([float(x) for x in line.split()[1:4]])
        elif line.startswith("g "):
            g = line.split()[1]
        elif line.startswith("f "):
            idx = [int(t.split("/")[0]) - 1 for t in line.split()[1:]]
            faces.append((g, idx))
            groups.setdefault(g, set()).update(idx)
    return np.array(verts, dtype=np.float64), faces, groups


def apply_target(v: np.ndarray, path: Path, w: float):
    with gzip.open(path, "rt") as f:
        for line in f:
            p = line.split()
            if len(p) == 4:
                v[int(p[0])] += w * np.array([float(p[1]), float(p[2]), float(p[3])])


def region_of(bone: str) -> tuple:
    return REGION.get(bone.split("_")[0], SKIN)


def main(mpfb: Path, out: Path):
    v, faces, groups = read_obj(mpfb / "3dobjs" / "base.obj")
    for name, w in MACRO.items():
        apply_target(v, mpfb / "targets" / "macrodetails" / f"{name}.target.gz", w)
    v = v * 0.1  # dm → m

    rig = json.loads((mpfb / "rigs" / "standard" / "rig.game_engine.json").read_text())
    weights = json.loads((mpfb / "rigs" / "standard" / "weights.game_engine.json").read_text())["weights"]

    def point(spec) -> np.ndarray:
        if spec.get("cube_name"):
            return v[sorted(groups[spec["cube_name"]])].mean(axis=0)
        return v[spec["vertex_indices"]].mean(axis=0)

    # 뼈 순서: 부모가 자식보다 앞에 오게 정렬합니다.
    order: list[str] = []
    def visit(b):
        if b in order:
            return
        p = rig[b]["parent"]
        if p:
            visit(p)
        order.append(b)
    for b in rig:
        visit(b)
    heads = {b: point(rig[b]["head"]) for b in order}
    tails = {b: point(rig[b]["tail"]) for b in order}
    bidx = {b: i for i, b in enumerate(order)}

    # 몸 + 눈 면만 남깁니다(사각형은 삼각형 둘로 나눕니다).
    tris = []
    for g, idx in faces:
        if g not in KEEP_GROUPS:
            continue
        for k in range(1, len(idx) - 1):
            tris.append((idx[0], idx[k], idx[k + 1]))
    used = sorted({i for t in tris for i in t})
    remap = {o: n for n, o in enumerate(used)}
    tri = np.array([[remap[a], remap[b], remap[c]] for a, b, c in tris], dtype=np.uint32)
    pos = v[used].astype(np.float32)
    eye_verts = {remap[i] for g in ("helper-l-eye", "helper-r-eye") for i in groups[g] if i in remap}

    # 스킨 가중치: 정점마다 상위 4개 뼈.
    per = [dict() for _ in used]
    for b, lst in weights.items():
        if b not in bidx:
            continue
        for vi, w in lst:
            if vi in remap:
                per[remap[vi]][b] = per[remap[vi]].get(b, 0) + w
    joints = np.zeros((len(used), 4), dtype=np.uint16)
    wts = np.zeros((len(used), 4), dtype=np.float32)
    col = np.zeros((len(used), 3), dtype=np.float32)
    head_y = heads["head"][1]
    knee_y = (heads["calf_l"][1] + heads["calf_r"][1]) / 2
    ankle_y = (heads["foot_l"][1] + heads["foot_r"][1]) / 2
    sock_y = ankle_y + 0.45 * (knee_y - ankle_y)
    for i, d in enumerate(per):
        if i in eye_verts or not d:
            d = {"head": 1.0}
        top = sorted(d.items(), key=lambda kv: -kv[1])[:4]
        s = sum(w for _, w in top)
        for k, (b, w) in enumerate(top):
            joints[i, k] = bidx[b]
            wts[i, k] = w / s
        c = np.zeros(3)
        for b, w in top:
            c += np.array(region_of(b)) * (w / s)
        y, z = pos[i, 1], pos[i, 2]
        if i in eye_verts:
            c = np.array(EYE)
        elif d.get("head", 0) > 0.5 and y > head_y + 0.11 and z < heads["head"][2] + 0.075:
            c = np.array(HAIR)  # 머리카락: 이마 위·뒤통수
        elif y < sock_y and any(b.startswith("calf") for b, _ in top[:1]):
            c = np.array(SOCK)
        col[i] = c

    # 정점 법선
    nrm = np.zeros_like(pos)
    a, b, c = pos[tri[:, 0]], pos[tri[:, 1]], pos[tri[:, 2]]
    fn = np.cross(b - a, c - a)
    for k in range(3):
        np.add.at(nrm, tri[:, k], fn)
    nrm /= np.linalg.norm(nrm, axis=1, keepdims=True) + 1e-12

    # glTF 버퍼
    blobs, views, accessors = [], [], []
    def add(arr: np.ndarray, comp: int, typ: str, target: int | None = None, minmax=False):
        data = arr.tobytes()
        off = sum(len(x) for x in blobs)
        pad = (-len(data)) % 4
        blobs.append(data + b"\0" * pad)
        view = {"buffer": 0, "byteOffset": off, "byteLength": len(data)}
        if target:
            view["target"] = target
        views.append(view)
        acc = {"bufferView": len(views) - 1, "componentType": comp, "count": int(arr.shape[0]), "type": typ}
        if minmax:
            acc["min"] = arr.min(axis=0).tolist()
            acc["max"] = arr.max(axis=0).tolist()
        accessors.append(acc)
        return len(accessors) - 1

    a_pos = add(pos, 5126, "VEC3", 34962, True)
    a_nrm = add(nrm.astype(np.float32), 5126, "VEC3", 34962)
    a_col = add(col.astype(np.float32), 5126, "VEC3", 34962)
    a_jnt = add(joints, 5123, "VEC4", 34962)
    a_wts = add(wts, 5126, "VEC4", 34962)
    a_idx = add(tri.reshape(-1), 5125, "SCALAR", 34963)
    ibm = np.zeros((len(order), 16), dtype=np.float32)
    for i, bname in enumerate(order):
        m = np.eye(4, dtype=np.float32)
        m[:3, 3] = -heads[bname]
        ibm[i] = m.T.reshape(-1)  # glTF는 열 우선입니다.
    a_ibm = add(ibm, 5126, "MAT4")

    nodes = [{"name": "body", "mesh": 0, "skin": 0}]
    for bname in order:
        p = rig[bname]["parent"]
        t = heads[bname] - (heads[p] if p else 0)
        nodes.append({"name": bname, "translation": [float(x) for x in t]})
    for bname in order:
        kids = [1 + bidx[c] for c in order if rig[c]["parent"] == bname]
        if kids:
            nodes[1 + bidx[bname]]["children"] = kids
    roots = [1 + bidx[b] for b in order if not rig[b]["parent"]]

    gltf = {
        "asset": {"version": "2.0", "generator": "baseball-chain build_human.py",
                  "copyright": "Body: MakeHuman hm08 / MPFB2 (CC0). Packaged via NAVER Anny (Apache-2.0)."},
        "scene": 0,
        "scenes": [{"nodes": [0, *roots]}],
        "nodes": nodes,
        "meshes": [{"name": "body", "primitives": [{
            "attributes": {"POSITION": a_pos, "NORMAL": a_nrm, "COLOR_0": a_col, "JOINTS_0": a_jnt, "WEIGHTS_0": a_wts},
            "indices": a_idx, "material": 0}]}],
        "materials": [{"name": "skin", "pbrMetallicRoughness": {"baseColorFactor": [1, 1, 1, 1], "metallicFactor": 0, "roughnessFactor": 0.62}}],
        "skins": [{"joints": [1 + i for i in range(len(order))], "inverseBindMatrices": a_ibm, "skeleton": roots[0]}],
        "extras": {"bone_tails": {b: [float(x) for x in tails[b]] for b in order}},
        "accessors": accessors,
        "bufferViews": views,
        "buffers": [{"byteLength": sum(len(x) for x in blobs)}],
    }
    js = json.dumps(gltf, separators=(",", ":")).encode()
    js += b" " * ((-len(js)) % 4)
    bin_ = b"".join(blobs)
    out.parent.mkdir(parents=True, exist_ok=True)
    with open(out, "wb") as f:
        f.write(struct.pack("<III", 0x46546C67, 2, 12 + 8 + len(js) + 8 + len(bin_)))
        f.write(struct.pack("<II", len(js), 0x4E4F534A) + js)
        f.write(struct.pack("<II", len(bin_), 0x004E4942) + bin_)
    h = pos[:, 1].max() - pos[:, 1].min()
    print(f"{out}: {len(pos)} verts, {len(tri)} tris, {len(order)} bones, height {h:.3f} m, {out.stat().st_size/1e6:.2f} MB")


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--mpfb", type=Path, required=True)
    ap.add_argument("--out", type=Path, default=Path("public/models/human.glb"))
    a = ap.parse_args()
    main(a.mpfb, a.out)
