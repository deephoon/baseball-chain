"""기존 사람 메시(public/models/human.glb)에 절차적 야구 유니폼·장비·헤어·비틀림 보조 뼈를 추가해 player.glb 생성.

입력: public/models/human.glb (MakeHuman hm08 + game_engine 53뼈, CC0)
출력: public/models/player.glb (59뼈, 분리 의류·장비 메시, PBR 재질·절차적 텍스처)
실행: /opt/homebrew/bin/blender -b --python-exit-code 1 -P pipeline/model/dress_human.py -- --in public/models/human.glb --out public/models/player.glb
"""
from __future__ import annotations

import argparse
import json
import math
import struct
import sys
from collections import defaultdict
from pathlib import Path

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector
from mathutils.kdtree import KDTree


# ---------------------------------------------------------------------------
# glTF 유틸리티
# ---------------------------------------------------------------------------

def read_glb_json(path: Path) -> dict:
    with open(path, "rb") as f:
        magic, _ver, _length = struct.unpack("<III", f.read(12))
        if magic != 0x46546C67:
            raise ValueError(f"유효하지 않은 GLB 파일: {path}")
        clen, _ctype = struct.unpack("<II", f.read(8))
        return json.loads(f.read(clen))


def patch_glb_extras(path: Path, extras: dict) -> None:
    """내보낸 GLB 최상위 extras에 bone_tails 및 저작권 정보 기록함."""
    raw = path.read_bytes()
    magic, ver, _total = struct.unpack("<III", raw[:12])
    jlen, jtype = struct.unpack("<II", raw[12:20])
    assert magic == 0x46546C67 and jtype == 0x4E4F534A
    gltf = json.loads(raw[20 : 20 + jlen])
    gltf.setdefault("extras", {}).update(extras)
    gltf.setdefault("asset", {})["copyright"] = (
        "Body: MakeHuman hm08 / MPFB2 (CC0). Procedural uniform & props: Baseball Chain."
    )
    rest = raw[20 + jlen :]
    js = json.dumps(gltf, separators=(",", ":")).encode("utf-8")
    js += b" " * ((-len(js)) % 4)
    new_total = 12 + 8 + len(js) + len(rest)
    with open(path, "wb") as f:
        f.write(struct.pack("<III", magic, ver, new_total))
        f.write(struct.pack("<II", len(js), 0x4E4F534A))
        f.write(js)
        f.write(rest)


def blender_to_gltf(v: Vector) -> list[float]:
    # Blender(z 위, -y 앞) -> glTF(y 위, z 앞)
    return [float(v.x), float(v.z), float(-v.y)]


def smoothstep(e0: float, e1: float, x: float) -> float:
    if abs(e1 - e0) < 1e-9:
        return 0.0 if x < e0 else 1.0
    t = max(0.0, min(1.0, (x - e0) / (e1 - e0)))
    return t * t * (3.0 - 2.0 * t)


# ---------------------------------------------------------------------------
# 절차적 텍스처 생성 (외부 에셋 없음)
# ---------------------------------------------------------------------------

def make_image_from_rgba(name: str, rgba: np.ndarray, colorspace: str = "sRGB") -> bpy.types.Image:
    h, w, _ = rgba.shape
    img = bpy.data.images.new(name, width=w, height=h, alpha=True, float_buffer=False)
    img.colorspace_settings.name = colorspace
    img.pixels.foreach_set(rgba.astype(np.float32).ravel())
    img.pack()
    return img


def height_to_normal_rgba(height: np.ndarray, strength: float = 2.5) -> np.ndarray:
    """주기 경계 높이맵을 탄젠트 공간 법선맵 RGBA로 변환함."""
    dx = (np.roll(height, -1, axis=1) - np.roll(height, 1, axis=1)) * 0.5 * strength
    dy = (np.roll(height, -1, axis=0) - np.roll(height, 1, axis=0)) * 0.5 * strength
    nx = -dx
    ny = -dy
    nz = np.ones_like(height)
    inv = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz + 1e-12)
    rgba = np.empty((*height.shape, 4), dtype=np.float32)
    rgba[..., 0] = nx * inv * 0.5 + 0.5
    rgba[..., 1] = ny * inv * 0.5 + 0.5
    rgba[..., 2] = nz * inv * 0.5 + 0.5
    rgba[..., 3] = 1.0
    return rgba


def value_noise_2d(h: int, w: int, freq_y: int, freq_x: int, seed: int) -> np.ndarray:
    """타일링 가능한 주기 2D 밸류 노이즈 생성함."""
    rng = np.random.default_rng(seed)
    grid = rng.random((freq_y, freq_x), dtype=np.float32)
    ys = np.linspace(0, freq_y, h, endpoint=False, dtype=np.float32)
    xs = np.linspace(0, freq_x, w, endpoint=False, dtype=np.float32)
    yi = np.floor(ys).astype(np.int32)
    xi = np.floor(xs).astype(np.int32)
    yf = ys - yi
    xf = xs - xi
    yf = yf * yf * (3.0 - 2.0 * yf)
    xf = xf * xf * (3.0 - 2.0 * xf)
    y0 = yi % freq_y
    y1 = (yi + 1) % freq_y
    x0 = xi % freq_x
    x1 = (xi + 1) % freq_x
    c00 = grid[y0[:, None], x0[None, :]]
    c10 = grid[y0[:, None], x1[None, :]]
    c01 = grid[y1[:, None], x0[None, :]]
    c11 = grid[y1[:, None], x1[None, :]]
    top = c00 * (1.0 - xf[None, :]) + c10 * xf[None, :]
    bot = c01 * (1.0 - xf[None, :]) + c11 * xf[None, :]
    return top * (1.0 - yf[:, None]) + bot * yf[:, None]


def build_textures() -> dict[str, bpy.types.Image]:
    textures: dict[str, bpy.types.Image] = {}

    # 천 미세 능직(twill) 법선맵 (256x256)
    s = 256
    y, x = np.mgrid[0:s, 0:s].astype(np.float32)
    twill = 0.55 * np.sin((x + y) * (2 * np.pi / 4.0)) + 0.35 * np.sin((x - y) * (2 * np.pi / 4.0))
    warp = 0.25 * np.sin(x * (2 * np.pi / 2.0)) * np.sin(y * (2 * np.pi / 2.0))
    grain = value_noise_2d(s, s, 16, 16, 11) * 0.45 + value_noise_2d(s, s, 32, 32, 12) * 0.25
    h_fabric = twill * 0.25 + warp * 0.15 + grain * 0.4
    textures["fabric_nrm"] = make_image_from_rgba("tex_fabric_nrm", height_to_normal_rgba(h_fabric, 1.8), "Non-Color")

    # 피부 미세 결·거칠기 텍스처 (128x128, 거칠기 0.52~0.60)
    ss = 128
    p1 = value_noise_2d(ss, ss, 16, 16, 21)
    p2 = value_noise_2d(ss, ss, 48, 48, 22)
    h_skin = p1 * 0.5 + p2 * 0.5
    textures["skin_nrm"] = make_image_from_rgba("tex_skin_nrm", height_to_normal_rgba(h_skin, 0.38), "Non-Color")
    rough_val = 0.52 + 0.08 * h_skin
    rough_rgba = np.ones((ss, ss, 4), dtype=np.float32)
    rough_rgba[..., 0] = rough_val
    rough_rgba[..., 1] = rough_val
    rough_rgba[..., 2] = rough_val
    textures["skin_rough"] = make_image_from_rgba("tex_skin_rough", rough_rgba, "Non-Color")

    # 눈 텍스처 (128x128: 공막·홍채·동공)
    es = 128
    ey, ex = np.mgrid[0:es, 0:es].astype(np.float32)
    u = (ex / (es - 1) - 0.5) * 2.0
    v = (ey / (es - 1) - 0.5) * 2.0
    r = np.sqrt(u * u + v * v)
    ang = np.arctan2(v, u)
    eye_rgb = np.zeros((es, es, 4), dtype=np.float32)
    eye_rgb[..., 0] = 0.90
    eye_rgb[..., 1] = 0.87
    eye_rgb[..., 2] = 0.85
    eye_rgb[..., 3] = 1.0
    edge_shade = np.clip((r - 0.55) / 0.45, 0.0, 1.0)
    eye_rgb[..., 0] -= edge_shade * 0.12
    eye_rgb[..., 1] -= edge_shade * 0.16
    eye_rgb[..., 2] -= edge_shade * 0.17
    iris_fibers = 0.5 + 0.5 * np.sin(ang * 24.0 + value_noise_2d(es, es, 12, 12, 33) * 4.0)
    iris_mask = np.clip((0.37 - r) / 0.04, 0.0, 1.0)
    limbal = np.clip(1.0 - np.abs(r - 0.33) / 0.045, 0.0, 1.0)
    ir_r = 0.24 + 0.10 * iris_fibers - 0.14 * limbal
    ir_g = 0.15 + 0.06 * iris_fibers - 0.09 * limbal
    ir_b = 0.09 + 0.03 * iris_fibers - 0.05 * limbal
    eye_rgb[..., 0] = eye_rgb[..., 0] * (1.0 - iris_mask) + ir_r * iris_mask
    eye_rgb[..., 1] = eye_rgb[..., 1] * (1.0 - iris_mask) + ir_g * iris_mask
    eye_rgb[..., 2] = eye_rgb[..., 2] * (1.0 - iris_mask) + ir_b * iris_mask
    pupil_mask = np.clip((0.155 - r) / 0.025, 0.0, 1.0)
    eye_rgb[..., :3] *= (1.0 - pupil_mask[..., None]) * 0.96 + 0.04
    textures["eye"] = make_image_from_rgba("tex_eye", np.clip(eye_rgb, 0.0, 1.0), "sRGB")

    # 가죽 글러브 텍스처 (256x256: 페블 그레인 법선 + 새들 탠 가죽 색)
    l1 = value_noise_2d(s, s, 40, 40, 41)
    l2 = value_noise_2d(s, s, 12, 12, 42)
    l3 = value_noise_2d(s, s, 80, 80, 43)
    h_leather = np.power(l1, 1.4) * 0.55 + l2 * 0.3 + l3 * 0.15
    textures["leather_nrm"] = make_image_from_rgba("tex_leather_nrm", height_to_normal_rgba(h_leather, 2.6), "Non-Color")
    lcol = np.ones((s, s, 4), dtype=np.float32)
    tone = 0.85 + 0.25 * l2 - 0.10 * l1
    lcol[..., 0] = np.clip(0.55 * tone, 0.0, 1.0)
    lcol[..., 1] = np.clip(0.31 * tone, 0.0, 1.0)
    lcol[..., 2] = np.clip(0.15 * tone, 0.0, 1.0)
    textures["leather_col"] = make_image_from_rgba("tex_leather_col", lcol, "sRGB")

    # 나무 배트 텍스처 (256x256: 길이 방향 나뭇결 + 배럴 링)
    wn1 = value_noise_2d(s, s, 6, 24, 51)
    wn2 = value_noise_2d(s, s, 12, 48, 52)
    rings = 0.5 + 0.5 * np.sin((x / s * 18.0 + wn1 * 3.5 + wn2 * 1.2) * np.pi)
    fine_grain = value_noise_2d(s, s, 8, 96, 53)
    wood_t = rings * 0.65 + fine_grain * 0.35
    wcol = np.ones((s, s, 4), dtype=np.float32)
    wcol[..., 0] = 0.76 + 0.11 * wood_t
    wcol[..., 1] = 0.57 + 0.12 * wood_t
    wcol[..., 2] = 0.36 + 0.10 * wood_t
    v_norm = y / (s - 1)
    band = (np.abs(v_norm - 0.54) < 0.012) | (np.abs(v_norm - 0.575) < 0.005)
    wcol[band, 0] = 0.14
    wcol[band, 1] = 0.14
    wcol[band, 2] = 0.15
    textures["bat_wood"] = make_image_from_rgba("tex_bat_wood", np.clip(wcol, 0.0, 1.0), "sRGB")

    # 야구공 텍스처 (256x128: 구면 UV, 흰 가죽 + 붉은 8자 실밥)
    bw, bh = 256, 128
    by, bx = np.mgrid[0:bh, 0:bw].astype(np.float32)
    lon = (bx / bw) * 2.0 * np.pi - np.pi
    lat = (by / (bh - 1) - 0.5) * np.pi
    sx = np.cos(lat) * np.cos(lon)
    sy = np.cos(lat) * np.sin(lon)
    sz = np.sin(lat)
    ts = np.linspace(0.0, 2.0 * np.pi, 360, endpoint=False)
    rx = np.cos(ts) - 0.34 * np.cos(3.0 * ts)
    ry = np.sin(ts) + 0.34 * np.sin(3.0 * ts)
    rz = 0.74 * np.cos(2.0 * ts)
    rn = np.sqrt(rx * rx + ry * ry + rz * rz)
    rx /= rn
    ry /= rn
    rz /= rn
    pts_flat = np.stack([sx.ravel(), sy.ravel(), sz.ravel()], axis=1)
    curve = np.stack([rx, ry, rz], axis=1)
    dots = pts_flat @ curve.T
    best_idx = np.argmax(dots, axis=1)
    best_dot = np.clip(dots[np.arange(pts_flat.shape[0]), best_idx], -1.0, 1.0)
    ang_dist = np.arccos(best_dot).reshape(bh, bw)
    seam_param = (best_idx / 360.0).reshape(bh, bw)

    b_noise = value_noise_2d(bh, bw, 24, 48, 61)
    bcol = np.ones((bh, bw, 4), dtype=np.float32)
    bcol[..., 0] = 0.91 - 0.04 * b_noise
    bcol[..., 1] = 0.90 - 0.04 * b_noise
    bcol[..., 2] = 0.87 - 0.05 * b_noise
    groove = np.clip(1.0 - ang_dist / 0.050, 0.0, 1.0)
    bcol[..., :3] *= (1.0 - 0.14 * groove[..., None])
    stitch_wave = 0.5 + 0.5 * np.sin(seam_param * 108.0 * 2.0 * np.pi)
    red_stitch = (ang_dist < 0.068) & (ang_dist > 0.010) & (stitch_wave > 0.38)
    center_red = ang_dist < 0.022
    red_mask = red_stitch | center_red
    bcol[red_mask, 0] = 0.80
    bcol[red_mask, 1] = 0.10
    bcol[red_mask, 2] = 0.09
    textures["baseball"] = make_image_from_rgba("tex_baseball", np.clip(bcol, 0.0, 1.0), "sRGB")

    return textures


# ---------------------------------------------------------------------------
# PBR 재질 생성
# ---------------------------------------------------------------------------

def set_bsdf(bsdf, name: str, value) -> None:
    if name in bsdf.inputs:
        bsdf.inputs[name].default_value = value


def link_image_uv(nt, img: bpy.types.Image, scale: tuple[float, float] = (1.0, 1.0)):
    tex_coord = nt.nodes.new("ShaderNodeTexCoord")
    mapping = nt.nodes.new("ShaderNodeMapping")
    mapping.inputs["Scale"].default_value = (scale[0], scale[1], 1.0)
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = img
    nt.links.new(tex_coord.outputs["UV"], mapping.inputs["Vector"])
    nt.links.new(mapping.outputs["Vector"], tex.inputs["Vector"])
    return tex


def link_normal_map(nt, bsdf, img: bpy.types.Image, scale: tuple[float, float], strength: float) -> None:
    tex = link_image_uv(nt, img, scale)
    nrm = nt.nodes.new("ShaderNodeNormalMap")
    nrm.inputs["Strength"].default_value = strength
    nt.links.new(tex.outputs["Color"], nrm.inputs["Color"])
    nt.links.new(nrm.outputs["Normal"], bsdf.inputs["Normal"])


def make_mat(
    name: str,
    color: tuple[float, float, float],
    roughness: float = 0.5,
    metallic: float = 0.0,
    specular: float = 0.4,
    sheen: float = 0.0,
    sheen_rough: float = 0.65,
    sheen_tint: tuple[float, float, float] = (0.9, 0.9, 0.9),
    coat: float = 0.0,
    coat_rough: float = 0.2,
    double_sided: bool = False,
    color_img: bpy.types.Image | None = None,
    color_scale: tuple[float, float] = (1.0, 1.0),
    rough_img: bpy.types.Image | None = None,
    rough_scale: tuple[float, float] = (1.0, 1.0),
    nrm_img: bpy.types.Image | None = None,
    nrm_scale: tuple[float, float] = (1.0, 1.0),
    nrm_strength: float = 0.25,
) -> bpy.types.Material:
    mat = bpy.data.materials.new(name)
    mat.use_backface_culling = not double_sided
    nt = mat.node_tree
    bsdf = nt.nodes["Principled BSDF"]
    set_bsdf(bsdf, "Base Color", (*color, 1.0))
    set_bsdf(bsdf, "Roughness", roughness)
    set_bsdf(bsdf, "Metallic", metallic)
    set_bsdf(bsdf, "Specular IOR Level", specular)
    if sheen > 0.0:
        set_bsdf(bsdf, "Sheen Weight", sheen)
        set_bsdf(bsdf, "Sheen Roughness", sheen_rough)
        set_bsdf(bsdf, "Sheen Tint", (*sheen_tint, 1.0))
    if coat > 0.0:
        set_bsdf(bsdf, "Coat Weight", coat)
        set_bsdf(bsdf, "Coat Roughness", coat_rough)
    if color_img is not None:
        tex = link_image_uv(nt, color_img, color_scale)
        nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    if rough_img is not None:
        tex_r = link_image_uv(nt, rough_img, rough_scale)
        nt.links.new(tex_r.outputs["Color"], bsdf.inputs["Roughness"])
    if nrm_img is not None:
        link_normal_map(nt, bsdf, nrm_img, nrm_scale, nrm_strength)
    return mat


def build_materials(tex: dict[str, bpy.types.Image]) -> dict[str, bpy.types.Material]:
    # 모노크롬 미니멀 기본 팔레트: 오프화이트 저지·바지, 차콜 양말·모자·벨트·클리트, 자연 피부·가죽·우드
    charcoal = (0.052, 0.053, 0.057)
    charcoal_trim = (0.075, 0.076, 0.080)
    neutral_sheen = (0.85, 0.85, 0.85)
    dark_sheen = (0.50, 0.50, 0.52)
    return {
        "skin": make_mat(
            "mat_skin",
            (0.55, 0.33, 0.22),
            roughness=0.56,
            specular=0.28,
            rough_img=tex["skin_rough"],
            rough_scale=(6.0, 6.0),
            nrm_img=tex["skin_nrm"],
            nrm_scale=(10.0, 10.0),
            nrm_strength=0.12,
        ),
        "eye": make_mat(
            "mat_eye",
            (1.0, 1.0, 1.0),
            roughness=0.12,
            specular=0.65,
            color_img=tex["eye"],
        ),
        "hair": make_mat(
            "mat_hair",
            (0.028, 0.020, 0.016),
            roughness=0.72,
            specular=0.30,
            sheen=0.22,
            sheen_rough=0.55,
            sheen_tint=(0.42, 0.38, 0.34),
        ),
        "jersey": make_mat(
            "mat_jersey",
            (0.77, 0.76, 0.73),
            roughness=0.88,
            specular=0.20,
            sheen=0.40,
            sheen_rough=0.66,
            sheen_tint=neutral_sheen,
            double_sided=True,
            nrm_img=tex["fabric_nrm"],
            nrm_scale=(18.0, 18.0),
            nrm_strength=0.26,
        ),
        "jersey_trim": make_mat(
            "mat_jersey_trim",
            charcoal_trim,
            roughness=0.84,
            specular=0.22,
            sheen=0.30,
            sheen_rough=0.66,
            sheen_tint=dark_sheen,
            double_sided=True,
        ),
        "button": make_mat(
            "mat_button",
            (0.11, 0.11, 0.12),
            roughness=0.36,
            specular=0.48,
        ),
        "pants": make_mat(
            "mat_pants",
            (0.70, 0.70, 0.68),
            roughness=0.89,
            specular=0.20,
            sheen=0.38,
            sheen_rough=0.70,
            sheen_tint=neutral_sheen,
            double_sided=True,
            nrm_img=tex["fabric_nrm"],
            nrm_scale=(18.0, 18.0),
            nrm_strength=0.20,
        ),
        "pants_stripe": make_mat(
            "mat_pants_stripe",
            charcoal_trim,
            roughness=0.86,
            specular=0.20,
            sheen=0.30,
            sheen_rough=0.68,
            sheen_tint=dark_sheen,
        ),
        "belt": make_mat(
            "mat_belt",
            (0.032, 0.033, 0.036),
            roughness=0.44,
            specular=0.46,
            nrm_img=tex["leather_nrm"],
            nrm_scale=(10.0, 2.0),
            nrm_strength=0.18,
        ),
        "buckle": make_mat(
            "mat_buckle",
            (0.68, 0.68, 0.70),
            roughness=0.28,
            metallic=0.88,
            specular=0.58,
        ),
        "sock": make_mat(
            "mat_sock",
            charcoal,
            roughness=0.92,
            specular=0.18,
            sheen=0.45,
            sheen_rough=0.72,
            sheen_tint=dark_sheen,
            nrm_img=tex["fabric_nrm"],
            nrm_scale=(14.0, 14.0),
            nrm_strength=0.34,
        ),
        "sock_stripe": make_mat(
            "mat_sock_stripe",
            (0.56, 0.56, 0.56),
            roughness=0.88,
            specular=0.20,
            sheen=0.30,
            sheen_rough=0.70,
            sheen_tint=neutral_sheen,
        ),
        "cleat_upper": make_mat(
            "mat_cleat_upper",
            (0.048, 0.049, 0.053),
            roughness=0.48,
            specular=0.44,
            nrm_img=tex["leather_nrm"],
            nrm_scale=(8.0, 8.0),
            nrm_strength=0.18,
        ),
        "cleat_accent": make_mat(
            "mat_cleat_accent",
            (0.76, 0.76, 0.75),
            roughness=0.60,
            specular=0.34,
        ),
        "cleat_sole": make_mat(
            "mat_cleat_sole",
            (0.020, 0.020, 0.022),
            roughness=0.84,
            specular=0.22,
        ),
        "cap": make_mat(
            "mat_cap",
            (0.050, 0.051, 0.055),
            roughness=0.88,
            specular=0.20,
            sheen=0.38,
            sheen_rough=0.66,
            sheen_tint=dark_sheen,
            double_sided=True,
            nrm_img=tex["fabric_nrm"],
            nrm_scale=(12.0, 12.0),
            nrm_strength=0.28,
        ),
        "cap_under": make_mat(
            "mat_cap_under",
            (0.17, 0.17, 0.18),
            roughness=0.90,
            specular=0.18,
            double_sided=True,
        ),
        "glove": make_mat(
            "mat_glove",
            (1.0, 1.0, 1.0),
            roughness=0.46,
            specular=0.44,
            double_sided=True,
            color_img=tex["leather_col"],
            color_scale=(2.0, 2.0),
            nrm_img=tex["leather_nrm"],
            nrm_scale=(5.0, 5.0),
            nrm_strength=0.30,
        ),
        "glove_lace": make_mat(
            "mat_glove_lace",
            (0.11, 0.048, 0.018),
            roughness=0.55,
            specular=0.38,
        ),
        "baseball": make_mat(
            "mat_baseball",
            (1.0, 1.0, 1.0),
            roughness=0.60,
            specular=0.34,
            color_img=tex["baseball"],
        ),
        "bat_wood": make_mat(
            "mat_bat_wood",
            (1.0, 1.0, 1.0),
            roughness=0.28,
            specular=0.48,
            coat=0.25,
            coat_rough=0.20,
            color_img=tex["bat_wood"],
        ),
        "bat_grip": make_mat(
            "mat_bat_grip",
            (0.022, 0.022, 0.024),
            roughness=0.86,
            specular=0.22,
            nrm_img=tex["fabric_nrm"],
            nrm_scale=(8.0, 24.0),
            nrm_strength=0.35,
        ),
    }


# ---------------------------------------------------------------------------
# 뼈대 및 가중치 처리 (비틀림 보조 뼈 + 관절 가중치 평활화)
# ---------------------------------------------------------------------------

def add_twist_bones(arm_obj: bpy.types.Object, bone_tails_gltf: dict[str, list[float]]) -> dict[str, list[float]]:
    """어깨·아래팔·고관절 캔디래퍼 감소용 비틀림 보조 뼈 6개 추가함."""
    tails_out = dict(bone_tails_gltf)
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode="EDIT")
    eb = arm_obj.data.edit_bones

    specs = []
    for s in ("l", "r"):
        u_head = eb[f"upperarm_{s}"].head.copy()
        l_head = eb[f"lowerarm_{s}"].head.copy()
        h_head = eb[f"hand_{s}"].head.copy()
        t_head = eb[f"thigh_{s}"].head.copy()
        c_head = eb[f"calf_{s}"].head.copy()
        u_mid = u_head.lerp(l_head, 0.5)
        l_mid = l_head.lerp(h_head, 0.5)
        t_mid = t_head.lerp(c_head, 0.5)
        specs.append((f"upperarm_twist_01_{s}", f"upperarm_{s}", u_head, u_mid))
        specs.append((f"lowerarm_twist_01_{s}", f"lowerarm_{s}", l_mid, h_head))
        specs.append((f"thigh_twist_01_{s}", f"thigh_{s}", t_head, t_mid))

    for name, parent_name, head_pt, anat_tail in specs:
        b = eb.new(name)
        b.parent = eb[parent_name]
        b.use_connect = False
        b.use_deform = True
        b.head = head_pt
        b.tail = head_pt + Vector((0.0, 0.0, 0.12))
        b.roll = 0.0
        tails_out[name] = blender_to_gltf(anat_tail)

    bpy.ops.object.mode_set(mode="OBJECT")
    return tails_out


def read_weights(obj: bpy.types.Object) -> list[dict[str, float]]:
    vg_names = [vg.name for vg in obj.vertex_groups]
    out: list[dict[str, float]] = []
    for v in obj.data.vertices:
        d = {}
        for g in v.groups:
            if g.weight > 1e-6:
                d[vg_names[g.group]] = float(g.weight)
        out.append(d)
    return out


def write_weights(obj: bpy.types.Object, weights: list[dict[str, float]], bone_names: list[str]) -> None:
    obj.vertex_groups.clear()
    vgs = {n: obj.vertex_groups.new(name=n) for n in bone_names}
    for vi, d in enumerate(weights):
        if not d:
            continue
        top = sorted(d.items(), key=lambda kv: -kv[1])[:4]
        s = sum(w for _, w in top)
        if s <= 1e-8:
            continue
        for bname, w in top:
            if bname in vgs:
                vgs[bname].add([vi], w / s, "REPLACE")


def smooth_weights_graph(
    me: bpy.types.Mesh,
    weights: list[dict[str, float]],
    mask: set[int],
    iterations: int = 4,
    factor: float = 0.5,
    forbid_fn=None,
) -> list[dict[str, float]]:
    """메시 연결 그래프 기반 라플라스 가중치 평활화함."""
    nbr: list[list[int]] = [[] for _ in range(len(me.vertices))]
    for e in me.edges:
        a, b = e.vertices
        nbr[a].append(b)
        nbr[b].append(a)
    cur = [dict(d) for d in weights]
    for _ in range(iterations):
        nxt = [dict(d) for d in cur]
        for vi in mask:
            ns = nbr[vi]
            if not ns:
                continue
            acc: dict[str, float] = defaultdict(float)
            for b, w in cur[vi].items():
                acc[b] += w * (1.0 - factor)
            inv_n = factor / len(ns)
            for ni in ns:
                for b, w in cur[ni].items():
                    if forbid_fn is not None and forbid_fn(vi, b):
                        continue
                    acc[b] += w * inv_n
            top = sorted(acc.items(), key=lambda kv: -kv[1])[:4]
            s = sum(w for _, w in top)
            if s > 1e-8:
                nxt[vi] = {b: w / s for b, w in top}
        cur = nxt
    return cur


def redistribute_twist_weights(
    me: bpy.types.Mesh,
    weights: list[dict[str, float]],
    bone_heads: dict[str, Vector],
) -> list[dict[str, float]]:
    """어깨·아래팔·고관절 가중치를 비틀림 보조 뼈로 부드럽게 분배함."""
    out = [dict(d) for d in weights]
    for s in ("l", "r"):
        sh = bone_heads[f"upperarm_{s}"]
        el = bone_heads[f"lowerarm_{s}"]
        wr = bone_heads[f"hand_{s}"]
        hp = bone_heads[f"thigh_{s}"]
        kn = bone_heads[f"calf_{s}"]
        u_vec = el - sh
        u_len2 = max(u_vec.length_squared, 1e-8)
        l_vec = wr - el
        l_len2 = max(l_vec.length_squared, 1e-8)
        t_vec = kn - hp
        t_len2 = max(t_vec.length_squared, 1e-8)

        u_name, ut_name = f"upperarm_{s}", f"upperarm_twist_01_{s}"
        l_name, lt_name = f"lowerarm_{s}", f"lowerarm_twist_01_{s}"
        t_name, tt_name = f"thigh_{s}", f"thigh_twist_01_{s}"

        for vi, d in enumerate(out):
            p = me.vertices[vi].co
            if u_name in d:
                w = d.pop(u_name)
                t = max(0.0, min(1.0, (p - sh).dot(u_vec) / u_len2))
                f_prox = smoothstep(0.85, 0.08, t)
                if f_prox > 1e-4:
                    d[ut_name] = d.get(ut_name, 0.0) + w * f_prox
                if 1.0 - f_prox > 1e-4:
                    d[u_name] = d.get(u_name, 0.0) + w * (1.0 - f_prox)
            if l_name in d:
                w = d.pop(l_name)
                t = max(0.0, min(1.0, (p - el).dot(l_vec) / l_len2))
                f_dist = smoothstep(0.10, 0.85, t)
                if f_dist > 1e-4:
                    d[lt_name] = d.get(lt_name, 0.0) + w * f_dist
                if 1.0 - f_dist > 1e-4:
                    d[l_name] = d.get(l_name, 0.0) + w * (1.0 - f_dist)
            if t_name in d:
                w = d.pop(t_name)
                t = max(0.0, min(1.0, (p - hp).dot(t_vec) / t_len2))
                f_prox = smoothstep(0.80, 0.05, t)
                if f_prox > 1e-4:
                    d[tt_name] = d.get(tt_name, 0.0) + w * f_prox
                if 1.0 - f_prox > 1e-4:
                    d[t_name] = d.get(t_name, 0.0) + w * (1.0 - f_prox)
    return out


# ---------------------------------------------------------------------------
# 기하 헬퍼
# ---------------------------------------------------------------------------

def get_connected_components(me: bpy.types.Mesh) -> list[list[int]]:
    bm = bmesh.new()
    bm.from_mesh(me)
    bm.verts.ensure_lookup_table()
    visited: set[int] = set()
    comps: list[list[int]] = []
    for v in bm.verts:
        if v.index in visited:
            continue
        st = [v]
        comp = []
        visited.add(v.index)
        while st:
            cur = st.pop()
            comp.append(cur.index)
            for e in cur.link_edges:
                ov = e.other_vert(cur)
                if ov.index not in visited:
                    visited.add(ov.index)
                    st.append(ov)
        comps.append(comp)
    bm.free()
    comps.sort(key=len, reverse=True)
    return comps


def bind_to_armature(obj: bpy.types.Object, arm_obj: bpy.types.Object) -> None:
    obj.parent = arm_obj
    mod = obj.modifiers.new(name="Armature", type="ARMATURE")
    mod.object = arm_obj


def set_smooth_shading(me: bpy.types.Mesh) -> None:
    if hasattr(me, "polygons"):
        me.polygons.foreach_set("use_smooth", [True] * len(me.polygons))
    me.update()


def box_project_uv(me: bpy.types.Mesh, scale: float = 1.0) -> None:
    """3축 박스 투영 UV 생성함 (원단·피부·가죽 미세 텍스처용)."""
    uv_layer = me.uv_layers.new(name="UVMap") if not me.uv_layers else me.uv_layers.active
    uv_data = uv_layer.data
    verts = me.vertices
    for poly in me.polygons:
        n = poly.normal
        ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
        for li in poly.loop_indices:
            p = verts[me.loops[li].vertex_index].co
            if az >= ax and az >= ay:
                u, v = p.x * scale, p.y * scale
            elif ax >= ay:
                u, v = p.y * scale, p.z * scale
            else:
                u, v = p.x * scale, p.z * scale
            uv_data[li].uv = (u, v)


def build_kdtree(verts: list[Vector]) -> KDTree:
    kd = KDTree(len(verts))
    for i, co in enumerate(verts):
        kd.insert(co, i)
    kd.balance()
    return kd


def transfer_weights_kdtree(
    target_me: bpy.types.Mesh,
    src_pts: list[Vector],
    src_weights: list[dict[str, float]],
    k: int = 4,
    allowed_bones: set[str] | None = None,
    filter_fn=None,
) -> list[dict[str, float]]:
    """소스 정점군에서 역거리 가중 보간으로 스킨 가중치 전사함."""
    idxs = [i for i in range(len(src_pts)) if filter_fn is None or filter_fn(i)]
    kd = KDTree(len(idxs))
    for j, si in enumerate(idxs):
        kd.insert(src_pts[si], j)
    kd.balance()

    out: list[dict[str, float]] = []
    for v in target_me.vertices:
        hits = kd.find_n(v.co, k)
        acc: dict[str, float] = defaultdict(float)
        for _co, j, dist in hits:
            si = idxs[j]
            wt = 1.0 / (dist + 1e-4) ** 2
            for b, bw in src_weights[si].items():
                if allowed_bones is not None and b not in allowed_bones:
                    continue
                acc[b] += wt * bw
        top = sorted(acc.items(), key=lambda kv: -kv[1])[:4]
        s = sum(w for _, w in top)
        if s > 1e-8:
            out.append({b: w / s for b, w in top})
        else:
            out.append({})
    return out


def extract_submesh_from_body(
    body_me: bpy.types.Mesh,
    keep_vert_pred,
    bisect_planes: list[tuple[Vector, Vector, bool, bool]] | None = None,
) -> bmesh.types.BMesh:
    """기본 몸 메시를 평면 절단해 깔끔한 경계 루프를 가진 의류 셸 추출함."""
    bm = bmesh.new()
    bm.from_mesh(body_me)
    bm.verts.ensure_lookup_table()
    bm.faces.ensure_lookup_table()

    if bisect_planes:
        for p_co, p_no, clear_inner, clear_outer in bisect_planes:
            geom = list(bm.verts) + list(bm.edges) + list(bm.faces)
            bmesh.ops.bisect_plane(
                bm,
                geom=geom,
                plane_co=p_co,
                plane_no=p_no,
                clear_inner=clear_inner,
                clear_outer=clear_outer,
                use_snap_center=False,
            )

    if keep_vert_pred is not None:
        del_faces = [f for f in bm.faces if not all(keep_vert_pred(v.co) for v in f.verts)]
        bmesh.ops.delete(bm, geom=del_faces, context="FACES")
        del_verts = [v for v in bm.verts if not v.link_faces]
        if del_verts:
            bmesh.ops.delete(bm, geom=del_verts, context="VERTS")

    bm.normal_update()
    return bm


def bisect_ring_cut(bm: bmesh.types.BMesh, plane_co: Vector, plane_no: Vector, vert_filter=None) -> None:
    """면을 삭제하지 않고 선명한 재질 경계용 직선 루프만 삽입함."""
    if vert_filter is None:
        geom = list(bm.verts) + list(bm.edges) + list(bm.faces)
    else:
        vs = [v for v in bm.verts if vert_filter(v.co)]
        vset = set(vs)
        es = [e for e in bm.edges if e.verts[0] in vset or e.verts[1] in vset]
        fs = [f for f in bm.faces if any(v in vset for v in f.verts)]
        geom = vs + es + fs
    if not geom:
        return
    bmesh.ops.bisect_plane(
        bm,
        geom=geom,
        plane_co=plane_co,
        plane_no=plane_no,
        clear_inner=False,
        clear_outer=False,
        use_snap_center=False,
    )


def bisect_filtered(
    bm: bmesh.types.BMesh,
    plane_co: Vector,
    plane_no: Vector,
    clear_inner: bool,
    clear_outer: bool,
    vert_filter=None,
) -> None:
    """지정 영역 정점·면만 평면 절단해 다른 신체 부위가 잘리지 않게 함."""
    if vert_filter is None:
        geom = list(bm.verts) + list(bm.edges) + list(bm.faces)
    else:
        vs = [v for v in bm.verts if vert_filter(v.co)]
        vset = set(vs)
        es = [e for e in bm.edges if e.verts[0] in vset or e.verts[1] in vset]
        fs = [f for f in bm.faces if any(v in vset for v in f.verts)]
        geom = vs + es + fs
    if not geom:
        return
    bmesh.ops.bisect_plane(
        bm,
        geom=geom,
        plane_co=plane_co,
        plane_no=plane_no,
        clear_inner=clear_inner,
        clear_outer=clear_outer,
        use_snap_center=False,
    )


def taubin_smooth_bmesh(
    bm: bmesh.types.BMesh,
    verts: list[bmesh.types.BMVert] | None = None,
    iterations: int = 12,
    lam: float = 0.5,
    mu: float = -0.53,
    pin_boundary: bool = False,
) -> None:
    """수축 없는 타우빈 평활화로 해부학적 굴곡 제거함."""
    vlist = list(bm.verts) if verts is None else verts
    vset = set(vlist)
    for _ in range(iterations):
        for factor in (lam, mu):
            new_pos = {}
            for v in vlist:
                if pin_boundary and v.is_boundary:
                    continue
                nbs = [e.other_vert(v) for e in v.link_edges if e.other_vert(v) in vset or not pin_boundary]
                if not nbs:
                    continue
                avg = Vector((0.0, 0.0, 0.0))
                for nb in nbs:
                    avg += nb.co
                avg /= len(nbs)
                new_pos[v] = v.co + (avg - v.co) * factor
            for v, p in new_pos.items():
                v.co = p
    bm.normal_update()


def add_inward_hem(
    bm: bmesh.types.BMesh,
    depth: float = 0.010,
    inward: float = 0.0045,
    boundary_filter=None,
    mat_index: int | None = None,
) -> None:
    """경계 루프를 안쪽으로 접어 넣어 천 두께 표현함."""
    bm.normal_update()
    bedges = [e for e in bm.edges if e.is_boundary and (boundary_filter is None or boundary_filter(e))]
    if not bedges:
        return
    bverts = list({v for e in bedges for v in e.verts})
    v_info = {}
    for v in bverts:
        in_vecs = [e.other_vert(v).co - v.co for e in v.link_edges if not e.is_boundary]
        t_in = sum(in_vecs, Vector((0, 0, 0))).normalized() if in_vecs else Vector((0, 0, 0))
        v_info[v] = (v.co.copy(), v.normal.copy(), t_in)

    res1 = bmesh.ops.extrude_edge_only(bm, edges=bedges)
    vmap1 = {}
    edges1 = [g for g in res1["geom"] if isinstance(g, bmesh.types.BMEdge)]
    verts1 = [g for g in res1["geom"] if isinstance(g, bmesh.types.BMVert)]
    faces1 = [g for g in res1["geom"] if isinstance(g, bmesh.types.BMFace)]
    if mat_index is not None:
        for f in faces1:
            f.material_index = mat_index
    for v in verts1:
        orig = next((e.other_vert(v) for e in v.link_edges if e.other_vert(v) in v_info), None)
        if orig is not None:
            p0, n0, t_in = v_info[orig]
            v.co = p0 - n0 * inward
            vmap1[v] = (p0, n0, t_in)

    res2 = bmesh.ops.extrude_edge_only(bm, edges=edges1)
    verts2 = [g for g in res2["geom"] if isinstance(g, bmesh.types.BMVert)]
    faces2 = [g for g in res2["geom"] if isinstance(g, bmesh.types.BMFace)]
    if mat_index is not None:
        for f in faces2:
            f.material_index = mat_index
    for v in verts2:
        orig1 = next((e.other_vert(v) for e in v.link_edges if e.other_vert(v) in vmap1), None)
        if orig1 is not None:
            p0, n0, t_in = vmap1[orig1]
            v.co = p0 - n0 * (inward * 1.35) + t_in * depth

    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))


# ---------------------------------------------------------------------------
# 1) 야구 바지 생성 (먼저 생성해 허리 가중치를 저지·벨트와 완벽 일치시킴)
# ---------------------------------------------------------------------------

def build_pants(
    body_me: bpy.types.Mesh,
    body_pts: list[Vector],
    body_weights: list[dict[str, float]],
    bone_heads: dict[str, Vector],
    bone_names: list[str],
    mats: dict[str, bpy.types.Material],
    arm_obj: bpy.types.Object,
) -> tuple[bpy.types.Object, list[Vector]]:
    # 허리(Z=0.175, 벨트 위까지 안정적으로 덮음) ~ 무릎 바로 아래 조임 끝(Z=-0.435)
    z_top = 0.175
    z_bot = -0.435
    bm = extract_submesh_from_body(
        body_me,
        keep_vert_pred=lambda p: abs(p.x) < 0.27,
        bisect_planes=[
            (Vector((0.0, 0.0, z_top)), Vector((0.0, 0.0, 1.0)), False, True),
            (Vector((0.0, 0.0, z_bot)), Vector((0.0, 0.0, 1.0)), True, False),
        ],
    )

    body_kd = build_kdtree(body_pts)

    # 사타구니·엉덩이 골(해부학적 밀착 굴곡) 느슨하게 펴고 가랑이 살짝 낮춤
    bm.normal_update()
    for v in bm.verts:
        p = v.co
        if abs(p.x) < 0.095 and -0.17 < p.z < 0.14:
            cx_w = 1.0 - smoothstep(0.015, 0.095, abs(p.x))
            if p.y < -0.02:
                v.co.y -= 0.024 * cx_w * smoothstep(-0.16, 0.02, p.z)
            if p.y > 0.01:
                v.co.y += 0.028 * cx_w * smoothstep(-0.15, 0.05, p.z)
            if p.z < -0.03:
                v.co.z -= 0.018 * cx_w * smoothstep(-0.17, -0.06, p.z)

    taubin_smooth_bmesh(bm, iterations=22, lam=0.52, mu=-0.50, pin_boundary=False)

    # 부위별 바지 핏: 허리(+13 mm로 저지 밑단 완전히 수용) -> 허벅지/무릎(+13~15 mm) -> 무릎 아래 조임
    bm.normal_update()
    for v in bm.verts:
        z = v.co.z
        if z > 0.08:
            ease = 0.013
        elif z > -0.36:
            ease = 0.013 + 0.002 * math.sin(smoothstep(-0.36, 0.08, z) * math.pi)
        else:
            t = smoothstep(-0.36, z_bot, z)
            gather_puff = 0.006 * math.sin(t * math.pi) * (1.0 - t * 0.4)
            ease = 0.013 * (1.0 - t) + 0.009 * t + gather_puff
        n = v.normal.copy()
        if z < -0.05 and abs(v.co.x) < 0.045:
            if (v.co.x > 0 and n.x < 0) or (v.co.x < 0 and n.x > 0):
                n.x *= 0.25
                if n.length > 1e-5:
                    n.normalize()
        v.co += n * ease

    taubin_smooth_bmesh(bm, iterations=6, lam=0.42, mu=-0.43, pin_boundary=False)
    bm.normal_update()

    # 원본 다리 표면 대비 최소 간격 확보
    for v in bm.verts:
        co_near, _, dist = body_kd.find(v.co)
        min_gap = 0.009 if v.co.z < -0.39 else 0.012
        if dist < min_gap:
            push = v.co - co_near
            if push.length > 1e-5:
                v.co = co_near + push.normalized() * min_gap

    waist_ring_pts = [v.co.copy() for v in bm.verts if abs(v.co.z - 0.148) < 0.022]

    # 무릎 아래 바짓단 안쪽 접힘 + 허리 상단 안쪽 마감
    add_inward_hem(
        bm,
        depth=0.016,
        inward=0.005,
        boundary_filter=lambda e: (e.verts[0].co.z < -0.40 and e.verts[1].co.z < -0.40),
        mat_index=0,
    )
    add_inward_hem(
        bm,
        depth=0.012,
        inward=0.005,
        boundary_filter=lambda e: (e.verts[0].co.z > 0.160 and e.verts[1].co.z > 0.160),
        mat_index=0,
    )

    for f in bm.faces:
        f.material_index = 0

    # 바지 본체 정점 수 기록 (옆선 스트라이프 가중치를 바지 본체에서 1:1 전사)
    bm.verts.ensure_lookup_table()
    base_v_count = len(bm.verts)
    p_pts = [v.co.copy() for v in bm.verts]
    p_kd = build_kdtree(p_pts)

    # 양옆 네이비 파이핑 스트라이프 (고밀도 38분할, 3 mm 돌출해 Z-파이팅 없음)
    for sign in (-1.0, 1.0):
        zs_s = np.linspace(z_bot + 0.006, z_top - 0.016, 38)
        rows = []
        for z in zs_s:
            cands = [p for p in p_pts if abs(p.z - z) < 0.018 and p.x * sign > 0.05]
            if not cands:
                continue
            outer = max(cands, key=lambda p: p.x * sign)
            y_mid = outer.y
            row = []
            for dy in (-0.0065, 0.0065):
                probe = Vector((outer.x + sign * 0.025, y_mid + dy, float(z)))
                near_p, _, _ = p_kd.find(probe)
                row.append(bm.verts.new(near_p + Vector((sign * 0.0032, 0.0, 0.0))))
            rows.append(row)
        for i in range(len(rows) - 1):
            a, b = rows[i]
            c, d = rows[i + 1]
            f = bm.faces.new((a, b, d, c)) if sign > 0 else bm.faces.new((b, a, c, d))
            f.material_index = 1

    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    me = bpy.data.meshes.new("pants")
    bm.to_mesh(me)
    bm.free()
    set_smooth_shading(me)
    box_project_uv(me, scale=2.2)

    obj = bpy.data.objects.new("pants", me)
    bpy.context.scene.collection.objects.link(obj)
    obj.data.materials.append(mats["pants"])
    obj.data.materials.append(mats["pants_stripe"])

    # 스킨 가중치 전사 (좌우 다리 엄격 분리)
    leg_l_bones = {"pelvis", "spine_01", "thigh_twist_01_l", "thigh_l", "calf_l"}
    leg_r_bones = {"pelvis", "spine_01", "thigh_twist_01_r", "thigh_r", "calf_r"}

    def src_leg_l(i: int) -> bool:
        d = body_weights[i]
        return body_pts[i].x >= -0.01 and sum(d.get(b, 0.0) for b in leg_l_bones) > 0.5

    def src_leg_r(i: int) -> bool:
        d = body_weights[i]
        return body_pts[i].x <= 0.01 and sum(d.get(b, 0.0) for b in leg_r_bones) > 0.5

    wl = transfer_weights_kdtree(me, body_pts, body_weights, k=5, allowed_bones=leg_l_bones, filter_fn=src_leg_l)
    wr = transfer_weights_kdtree(me, body_pts, body_weights, k=5, allowed_bones=leg_r_bones, filter_fn=src_leg_r)

    final_w: list[dict[str, float]] = []
    for vi, v in enumerate(me.vertices):
        p = v.co
        if p.z < -0.06:
            final_w.append(dict(wl[vi] if p.x >= 0.0 else wr[vi]))
        else:
            t = smoothstep(-0.03, 0.03, p.x)
            acc: dict[str, float] = defaultdict(float)
            for b, w in wr[vi].items():
                acc[b] += (1.0 - t) * w
            for b, w in wl[vi].items():
                acc[b] += t * w
            s = sum(acc.values()) or 1.0
            final_w.append({b: w / s for b, w in acc.items()})

    def forbid_cross_leg(vi: int, bname: str) -> bool:
        p = me.vertices[vi].co
        if p.z < -0.04:
            if p.x > 0.015 and bname.endswith("_r"):
                return True
            if p.x < -0.015 and bname.endswith("_l"):
                return True
        return False

    base_mask = set(range(base_v_count))
    final_w = smooth_weights_graph(me, final_w, base_mask, iterations=8, factor=0.45, forbid_fn=forbid_cross_leg)
    # 옆선 스트라이프는 바로 밑 바지 본체 정점 가중치와 100% 동기화
    base_pts = [me.vertices[i].co.copy() for i in range(base_v_count)]
    base_kd = build_kdtree(base_pts)
    for vi in range(base_v_count, len(me.vertices)):
        _, nearest_i, _ = base_kd.find(me.vertices[vi].co)
        final_w[vi] = dict(final_w[nearest_i])

    write_weights(obj, final_w, bone_names)
    bind_to_armature(obj, arm_obj)
    return obj, waist_ring_pts


# ---------------------------------------------------------------------------
# 2) 야구 저지 생성 (반팔, 느슨한 몸통, 일체형 깃·소맷단 파이핑, 벨트 안 깊숙이 넣기)
# ---------------------------------------------------------------------------

def build_jersey(
    body_me: bpy.types.Mesh,
    body_pts: list[Vector],
    body_weights: list[dict[str, float]],
    pants_obj: bpy.types.Object,
    bone_heads: dict[str, Vector],
    bone_names: list[str],
    mats: dict[str, bpy.types.Material],
    arm_obj: bpy.types.Object,
) -> bpy.types.Object:
    sh_l, el_l = bone_heads["upperarm_l"], bone_heads["lowerarm_l"]
    sh_r, el_r = bone_heads["upperarm_r"], bone_heads["lowerarm_r"]
    u_dir_l, u_len_l = (el_l - sh_l).normalized(), (el_l - sh_l).length
    u_dir_r, u_len_r = (el_r - sh_r).normalized(), (el_r - sh_r).length

    cuff_l_pt = sh_l + u_dir_l * (u_len_l * 0.66)
    cuff_r_pt = sh_r + u_dir_r * (u_len_r * 0.66)
    # 목선은 앞쪽이 부드럽게 내려온 클래식 베이스볼 넥라인
    neck_pt = Vector((0.0, -0.02, 0.642))
    neck_no = Vector((0.0, -0.26, 0.966)).normalized()

    # 허리 아래 Z=0.075까지 길게 추출하되 소매 절단은 좌우 팔 영역에만 국한해 몸통 절단 방지함
    bm = bmesh.new()
    bm.from_mesh(body_me)
    bm.verts.ensure_lookup_table()
    # 1) 허리 아래 절단 (Z < 0.075 제거)
    bisect_filtered(bm, Vector((0.0, 0.0, 0.075)), Vector((0.0, 0.0, 1.0)), True, False)
    # 2) 목선 절단 (목·머리 구역만)
    bisect_filtered(bm, neck_pt, neck_no, False, True, vert_filter=lambda p: p.z > 0.50 and abs(p.x) < 0.16)
    # 3) 좌·우 반팔 소매 절단 (겨드랑이 바깥 팔 원통 구역에만 국한해 어깨 들뜸 삼각형 방지함)
    bisect_filtered(bm, cuff_l_pt, u_dir_l, False, True, vert_filter=lambda p: p.x > 0.23)
    bisect_filtered(bm, cuff_r_pt, u_dir_r, False, True, vert_filter=lambda p: p.x < -0.23)
    # 소매 끝 바깥쪽 아래팔·손 잔여 면 제거
    del_arm_f = [
        f for f in bm.faces
        if any(
            (v.co.x > 0.22 and (v.co - cuff_l_pt).dot(u_dir_l) > 0.004)
            or (v.co.x < -0.22 and (v.co - cuff_r_pt).dot(u_dir_r) > 0.004)
            for v in f.verts
        )
    ]
    if del_arm_f:
        bmesh.ops.delete(bm, geom=del_arm_f, context="FACES")
    del_v = [v for v in bm.verts if not v.link_faces]
    if del_v:
        bmesh.ops.delete(bm, geom=del_v, context="VERTS")
    bm.normal_update()
    # 가장 큰 1개 컴포넌트만 유지
    bm.verts.ensure_lookup_table()
    visited = set()
    comps = []
    for v in bm.verts:
        if v.index in visited:
            continue
        st = [v]
        c = []
        visited.add(v.index)
        while st:
            cur = st.pop()
            c.append(cur)
            for e in cur.link_edges:
                ov = e.other_vert(cur)
                if ov.index not in visited:
                    visited.add(ov.index)
                    st.append(ov)
        comps.append(c)
    comps.sort(key=len, reverse=True)
    for c in comps[1:]:
        bmesh.ops.delete(bm, geom=c, context="VERTS")

    bm.normal_update()
    body_kd = build_kdtree(body_pts)

    def is_sleeve_vert(p: Vector) -> tuple[bool, str, float]:
        for s, sh, ud, ul in (("l", sh_l, u_dir_l, u_len_l), ("r", sh_r, u_dir_r, u_len_r)):
            if (s == "l" and p.x > sh.x - 0.015) or (s == "r" and p.x < sh.x + 0.015):
                t = (p - sh).dot(ud) / ul
                if t > 0.05:
                    return True, s, t
        return False, "", 0.0

    # 흉골·복부·등 중앙 오목부 타원 포락선으로 채워 맨몸 윤곽 완전 제거
    torso_verts = [v for v in bm.verts if not is_sleeve_vert(v.co)[0]]
    z_bins = np.linspace(0.065, 0.655, 26)
    for zi in range(len(z_bins) - 1):
        z0, z1 = z_bins[zi], z_bins[zi + 1]
        sl = [v for v in torso_verts if z0 <= v.co.z < z1]
        if len(sl) < 12:
            continue
        front_pts = [v.co for v in sl if v.co.y < -0.02]
        back_pts = [v.co for v in sl if v.co.y > 0.0]
        if front_pts:
            y_front_min = min(p.y for p in front_pts)
            x_half = max(0.08, max(abs(p.x) for p in front_pts))
            for v in sl:
                if v.co.y < -0.02:
                    xn = min(1.0, abs(v.co.x) / (x_half * 1.04))
                    ell_y = -0.02 + (y_front_min + 0.02) * math.sqrt(max(0.0, 1.0 - xn * xn))
                    if v.co.y > ell_y:
                        v.co.y = v.co.y * 0.22 + ell_y * 0.78
        if back_pts:
            y_back_max = max(p.y for p in back_pts)
            x_half_b = max(0.08, max(abs(p.x) for p in back_pts))
            for v in sl:
                if v.co.y > 0.0:
                    xn = min(1.0, abs(v.co.x) / (x_half_b * 1.05))
                    ell_y = y_back_max * math.sqrt(max(0.0, 1.0 - xn * xn))
                    if v.co.y < ell_y:
                        v.co.y = v.co.y * 0.28 + ell_y * 0.72

    taubin_smooth_bmesh(bm, iterations=26, lam=0.52, mu=-0.51, pin_boundary=False)

    # 부위별 여유 추가: 바지 안쪽(Z<0.15)은 +6 mm, 벨트 바로 위(0.18~0.28)는 자연 블라우징, 가슴·소매는 여유 있게
    bm.normal_update()
    for v in bm.verts:
        slv, side, t_arm = is_sleeve_vert(v.co)
        if slv:
            sh = sh_l if side == "l" else sh_r
            ud = u_dir_l if side == "l" else u_dir_r
            axis_pt = sh + ud * (v.co - sh).dot(ud)
            rad = v.co - axis_pt
            rlen = rad.length
            if rlen > 1e-4:
                ease = 0.010 + 0.004 * smoothstep(0.10, 0.66, t_arm)
                v.co += (rad / rlen) * ease
        else:
            z = v.co.z
            # 바지 안쪽(Z<0.168)은 바지(+13 mm) 안쪽으로 확실히 오므려(+2 mm) 벨트 앞 관통 원천 차단함
            waist_tuck = smoothstep(0.162, 0.225, z)
            blouse = 0.003 * math.exp(-((z - 0.255) / 0.075) ** 2) * waist_tuck
            chest_ease = 0.010 * smoothstep(0.19, 0.42, z) * (1.0 - 0.35 * smoothstep(0.56, 0.65, z))
            ease = 0.002 + (0.008 + blouse + chest_ease) * waist_tuck
            if v.co.y < -0.04 and 0.24 < z < 0.56:
                ease += 0.003 * smoothstep(0.24, 0.45, z)
            v.co += v.normal * ease

    taubin_smooth_bmesh(bm, iterations=8, lam=0.45, mu=-0.46, pin_boundary=False)
    bm.normal_update()
    for v in bm.verts:
        co_near, _, dist = body_kd.find(v.co)
        min_gap = 0.002 if v.co.z < 0.172 else 0.008
        if dist < min_gap:
            push = v.co - co_near
            if push.length > 1e-5:
                v.co = co_near + push.normalized() * min_gap

    # 소맷단 차콜 파이핑 띠를 팔 원통 구역(|x|>0.23)에만 직선 절단해 어깨 간섭 방지함
    for s, sh, ud, ul in (("l", sh_l, u_dir_l, u_len_l), ("r", sh_r, u_dir_r, u_len_r)):
        vfilt = (lambda p: p.x > 0.23) if s == "l" else (lambda p: p.x < -0.23)
        for frac in (0.605, 0.638):
            bisect_ring_cut(bm, sh + ud * (ul * frac), ud, vert_filter=vfilt)

    # 기본 재질 슬롯 0: jersey, 소매 파이핑 밴드 구간만 슬롯 1: jersey_trim
    for f in bm.faces:
        fc = f.calc_center_median()
        f.material_index = 0
        for s, sh, ud, ul in (("l", sh_l, u_dir_l, u_len_l), ("r", sh_r, u_dir_r, u_len_r)):
            if (s == "l" and fc.x > sh.x + 0.02) or (s == "r" and fc.x < sh.x - 0.02):
                t = (fc - sh).dot(ud) / ul
                if 0.605 < t < 0.638:
                    f.material_index = 1

    # 목선 경계 루프(|x|<0.115, 순수 목 둘레만)에서 일체형 립 칼라(높이 1.1 cm, 슬롯 1) 압출함
    bm.normal_update()
    neck_edges = [
        e for e in bm.edges
        if e.is_boundary and e.verts[0].co.z > 0.56 and e.verts[1].co.z > 0.56
        and abs(e.verts[0].co.x) < 0.115 and abs(e.verts[1].co.x) < 0.115
    ]
    if neck_edges:
        nverts = list({v for e in neck_edges for v in e.verts})
        nv_nrm = {v: v.normal.copy() for v in nverts}
        # 1단계: 목 위로 1.2 cm + 바깥 2.5 mm 세운 칼라
        r_up = bmesh.ops.extrude_edge_only(bm, edges=neck_edges)
        edges_up = [g for g in r_up["geom"] if isinstance(g, bmesh.types.BMEdge)]
        verts_up = [g for g in r_up["geom"] if isinstance(g, bmesh.types.BMVert)]
        for f in [g for g in r_up["geom"] if isinstance(g, bmesh.types.BMFace)]:
            f.material_index = 1
        up_info = {}
        for v in verts_up:
            orig = next((e.other_vert(v) for e in v.link_edges if e.other_vert(v) in nv_nrm), None)
            if orig is not None:
                n0 = nv_nrm[orig]
                v.co = orig.co + Vector((0.0, 0.0, 0.012)) + n0 * 0.0025
                up_info[v] = (orig.co.copy(), n0)
        # 2단계: 칼라 상단 둥글게 안쪽으로 접기
        r_in = bmesh.ops.extrude_edge_only(bm, edges=edges_up)
        verts_in = [g for g in r_in["geom"] if isinstance(g, bmesh.types.BMVert)]
        for f in [g for g in r_in["geom"] if isinstance(g, bmesh.types.BMFace)]:
            f.material_index = 1
        for v in verts_in:
            orig1 = next((e.other_vert(v) for e in v.link_edges if e.other_vert(v) in up_info), None)
            if orig1 is not None:
                p0, n0 = up_info[orig1]
                v.co = p0 + Vector((0.0, 0.0, 0.004)) - n0 * 0.005

    # 소맷단 안쪽 접힘 추가
    add_inward_hem(
        bm,
        depth=0.012,
        inward=0.0045,
        boundary_filter=lambda e: (abs(e.verts[0].co.x) > 0.22 and abs(e.verts[1].co.x) > 0.22),
        mat_index=0,
    )

    # 저지 본체 정점 수 기록 (앞 플래킷·단추 가중치를 저지 본체와 1:1 동기화하기 위함)
    bm.verts.ensure_lookup_table()
    shell_v_count = len(bm.verts)
    j_pts = [v.co.copy() for v in bm.verts]
    j_kd = build_kdtree(j_pts)

    # 앞 중앙 버튼 플래킷 + 양옆 흰 파이핑 + 단추 6개 (저지 앞면 밀착)
    def front_surface_y(x: float, z: float) -> float:
        best_y = None
        for p in j_pts:
            if p.y < -0.04 and abs(p.x - x) < 0.016 and abs(p.z - z) < 0.018:
                if best_y is None or p.y < best_y:
                    best_y = p.y
        if best_y is None:
            co, _, _ = j_kd.find(Vector((x, -0.18, z)))
            return co.y
        return best_y

    z_placket_top = 0.590
    z_placket_bot = 0.174
    zs_p = np.linspace(z_placket_bot, z_placket_top, 26)
    xs_strip = [-0.019, -0.013, 0.013, 0.019]
    strip_grid = []
    for z in zs_p:
        row_out = []
        row_in = []
        for x in xs_strip:
            sy = front_surface_y(x, float(z))
            out_off = 0.0032 if abs(x) < 0.015 else 0.0024
            row_out.append(bm.verts.new(Vector((x, sy - out_off, float(z)))))
            row_in.append(bm.verts.new(Vector((x, sy + 0.004, float(z)))))
        strip_grid.append((row_out, row_in))
    for i in range(len(zs_p) - 1):
        ro0, ri0 = strip_grid[i]
        ro1, ri1 = strip_grid[i + 1]
        for k in range(3):
            f = bm.faces.new((ro0[k], ro0[k + 1], ro1[k + 1], ro1[k]))
            f.material_index = 1 if k != 1 else 0
        fl = bm.faces.new((ri0[0], ro0[0], ro1[0], ri1[0]))
        fl.material_index = 1
        fr = bm.faces.new((ro0[3], ri0[3], ri1[3], ro1[3]))
        fr.material_index = 1

    # 단추 6개 (슬롯 2, 각 단추 정점 범위를 기록해 강체처럼 단일 가중치 고정)
    button_ranges: list[tuple[int, int, Vector]] = []
    for zb in np.linspace(z_placket_bot + 0.045, z_placket_top - 0.032, 6):
        sy = front_surface_y(0.0, float(zb))
        center_b = Vector((0.0, sy - 0.0048, float(zb)))
        m_btn = Matrix.Translation(center_b) @ Matrix.Rotation(math.pi * 0.5, 4, "X")
        v0 = len(bm.verts)
        ret = bmesh.ops.create_cone(
            bm, cap_ends=True, cap_tris=False, segments=10,
            radius1=0.0056, radius2=0.0050, depth=0.0030, matrix=m_btn,
        )
        for v in ret["verts"]:
            for f in v.link_faces:
                f.material_index = 2
        button_ranges.append((v0, len(bm.verts), center_b))

    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    me = bpy.data.meshes.new("jersey")
    bm.to_mesh(me)
    bm.free()
    set_smooth_shading(me)
    box_project_uv(me, scale=2.2)

    obj = bpy.data.objects.new("jersey", me)
    bpy.context.scene.collection.objects.link(obj)
    obj.data.materials.append(mats["jersey"])
    obj.data.materials.append(mats["jersey_trim"])
    obj.data.materials.append(mats["button"])

    # 스킨 가중치 전사 (몸통 vs 소매 분리 + 넓은 어깨 전환 + 허리는 바지 허리밴드 가중치와 동기화)
    torso_bones = {"pelvis", "spine_01", "spine_02", "spine_03", "clavicle_l", "clavicle_r", "neck_01"}
    arm_l_bones = {"spine_03", "clavicle_l", "upperarm_twist_01_l", "upperarm_l", "lowerarm_l"}
    arm_r_bones = {"spine_03", "clavicle_r", "upperarm_twist_01_r", "upperarm_r", "lowerarm_r"}

    def src_is_torso(i: int) -> bool:
        d = body_weights[i]
        return sum(d.get(b, 0.0) for b in torso_bones) > 0.45

    def src_is_arm_l(i: int) -> bool:
        d = body_weights[i]
        return d.get("upperarm_twist_01_l", 0.0) + d.get("upperarm_l", 0.0) + d.get("clavicle_l", 0.0) > 0.35

    def src_is_arm_r(i: int) -> bool:
        d = body_weights[i]
        return d.get("upperarm_twist_01_r", 0.0) + d.get("upperarm_r", 0.0) + d.get("clavicle_r", 0.0) > 0.35

    w_torso = transfer_weights_kdtree(me, body_pts, body_weights, k=5, allowed_bones=torso_bones, filter_fn=src_is_torso)
    w_arml = transfer_weights_kdtree(me, body_pts, body_weights, k=5, allowed_bones=arm_l_bones, filter_fn=src_is_arm_l)
    w_armr = transfer_weights_kdtree(me, body_pts, body_weights, k=5, allowed_bones=arm_r_bones, filter_fn=src_is_arm_r)

    # 바지 허리 가중치 KDTree (저지 밑단을 바지 허리선과 완벽히 같은 가중치로 동기화해 허리 틈 제거)
    pants_pts = [v.co.copy() for v in pants_obj.data.vertices]
    pants_w = read_weights(pants_obj)
    w_waist = transfer_weights_kdtree(
        me, pants_pts, pants_w, k=4, allowed_bones={"pelvis", "spine_01"},
        filter_fn=lambda i: pants_pts[i].z > 0.06,
    )

    final_w: list[dict[str, float]] = []
    for vi, v in enumerate(me.vertices):
        p = v.co
        # 넓은 어깨 전환 구간으로 팔이 가슴 앞을 가로지를 때도 주름 부드럽게 유지
        bl_l = smoothstep(sh_l.x - 0.055, sh_l.x + 0.040, p.x) if p.z > 0.32 else 0.0
        bl_r = smoothstep(-sh_r.x - 0.055, -sh_r.x + 0.040, -p.x) if p.z > 0.32 else 0.0
        if p.x > sh_l.x + 0.035:
            bl_l = 1.0
        if p.x < sh_r.x - 0.035:
            bl_r = 1.0
        acc: dict[str, float] = defaultdict(float)
        wt = max(0.0, 1.0 - bl_l - bl_r)
        for b, w in w_torso[vi].items():
            acc[b] += wt * w
        if bl_l > 1e-4:
            for b, w in w_arml[vi].items():
                acc[b] += bl_l * w
        if bl_r > 1e-4:
            for b, w in w_armr[vi].items():
                acc[b] += bl_r * w
        s = sum(acc.values()) or 1.0
        d_norm = {b: w / s for b, w in acc.items()}

        # Z < 0.21 구간은 바지 허리 가중치로 부드럽게 혼합해 벨트/허리 틈 원천 제거
        if p.z < 0.21 and w_waist[vi]:
            tw = 1.0 - smoothstep(0.145, 0.21, p.z)
            mix_d: dict[str, float] = defaultdict(float)
            for b, w in d_norm.items():
                mix_d[b] += (1.0 - tw) * w
            for b, w in w_waist[vi].items():
                mix_d[b] += tw * w
            sm = sum(mix_d.values()) or 1.0
            d_norm = {b: w / sm for b, w in mix_d.items()}
        final_w.append(d_norm)

    # 저지 본체 가중치 10회 평활화
    shell_mask = set(range(shell_v_count))
    final_w = smooth_weights_graph(me, final_w, shell_mask, iterations=10, factor=0.45)

    # 플래킷·단추는 저지 본체 최근접 정점의 가중치를 1:1 복사해 어떤 비틀림에도 절대 뜨지 않게 고정
    shell_pts = [me.vertices[i].co.copy() for i in range(shell_v_count)]
    shell_kd = build_kdtree(shell_pts)
    for vi in range(shell_v_count, len(me.vertices)):
        _, nearest_i, _ = shell_kd.find(me.vertices[vi].co)
        final_w[vi] = dict(final_w[nearest_i])
    for v0, v1, c_btn in button_ranges:
        _, nearest_i, _ = shell_kd.find(c_btn)
        bw = dict(final_w[nearest_i])
        for vi in range(v0, v1):
            final_w[vi] = dict(bw)

    write_weights(obj, final_w, bone_names)
    bind_to_armature(obj, arm_obj)
    return obj


# ---------------------------------------------------------------------------
# 3) 벨트 생성 (바지 허리밴드 정점 가중치와 100% 동기화 -> 절대 뜨지 않음)
# ---------------------------------------------------------------------------

def build_belt(
    waist_pts: list[Vector],
    pants_obj: bpy.types.Object,
    bone_names: list[str],
    mats: dict[str, bpy.types.Material],
    arm_obj: bpy.types.Object,
) -> bpy.types.Object:
    bm = bmesh.new()
    cx = sum(p.x for p in waist_pts) / len(waist_pts)
    cy = sum(p.y for p in waist_pts) / len(waist_pts)
    n_seg = 48
    radii = []
    for k in range(n_seg):
        ang = 2.0 * math.pi * k / n_seg
        best = 0.0
        for p in waist_pts:
            pa = math.atan2(p.y - cy, p.x - cx)
            diff = abs((pa - ang + math.pi) % (2 * math.pi) - math.pi)
            if diff < 0.18:
                r = math.hypot(p.x - cx, p.y - cy)
                if r > best:
                    best = r
        radii.append(best if best > 0.05 else 0.14)
    for _ in range(4):
        radii = [0.25 * radii[(i - 1) % n_seg] + 0.5 * radii[i] + 0.25 * radii[(i + 1) % n_seg] for i in range(n_seg)]

    z_mid = 0.150
    half_h = 0.0185
    thick = 0.0055
    # 안쪽 면이 바지 표면 2 mm 안으로 들어가도록 해 어떤 자세에서도 벨트가 뜨지 않게 밀착
    rings = []
    for dr, dz in ((-0.002, -half_h), (thick, -half_h), (thick, half_h), (-0.002, half_h)):
        ring = []
        for k in range(n_seg):
            ang = 2.0 * math.pi * k / n_seg
            r = radii[k] + dr
            ring.append(bm.verts.new(Vector((cx + r * math.cos(ang), cy + r * math.sin(ang), z_mid + dz))))
        rings.append(ring)
    for r_i in range(4):
        r0 = rings[r_i]
        r1 = rings[(r_i + 1) % 4]
        for k in range(n_seg):
            kn = (k + 1) % n_seg
            f = bm.faces.new((r0[k], r0[kn], r1[kn], r1[k]))
            f.material_index = 0

    # 앞 중앙(-Y) 금속 버클 프레임 (슬롯 1)
    front_k = int(round(n_seg * 0.75)) % n_seg
    r_front = radii[front_k] + thick + 0.0025
    y_buckle = cy - r_front
    bw, bh, bd = 0.027, 0.022, 0.0048
    bar = 0.0052
    buckle_v0 = len(bm.verts)
    buckle_boxes = [
        (Vector((0.0, y_buckle, z_mid + bh - bar * 0.5)), Vector((bw * 2, bd, bar))),
        (Vector((0.0, y_buckle, z_mid - bh + bar * 0.5)), Vector((bw * 2, bd, bar))),
        (Vector((-bw + bar * 0.5, y_buckle, z_mid)), Vector((bar, bd, bh * 2))),
        (Vector((bw - bar * 0.5, y_buckle, z_mid)), Vector((bar, bd, bh * 2))),
        (Vector((0.0, y_buckle - 0.001, z_mid)), Vector((0.0034, 0.0034, bh * 1.7))),
    ]
    for center, size in buckle_boxes:
        mat_b = Matrix.Translation(center) @ Matrix.Diagonal((size.x, size.y, size.z, 1.0))
        ret = bmesh.ops.create_cube(bm, size=1.0, matrix=mat_b)
        for v in ret["verts"]:
            for f in v.link_faces:
                f.material_index = 1
    buckle_v1 = len(bm.verts)

    # 벨트 고리 6개 (바지 흰 원단, 슬롯 2)
    loop_angles = [-0.5 * math.pi + a for a in (-0.52, 0.52, -1.55, 1.55, -2.55, 2.55)]
    for ang in loop_angles:
        k_near = int(round(((ang % (2 * math.pi)) / (2 * math.pi)) * n_seg)) % n_seg
        r_l = radii[k_near] + thick + 0.0018
        pos = Vector((cx + r_l * math.cos(ang), cy + r_l * math.sin(ang), z_mid))
        rot_z = Matrix.Rotation(ang + math.pi * 0.5, 4, "Z")
        mat_l = Matrix.Translation(pos) @ rot_z @ Matrix.Diagonal((0.012, 0.0048, half_h * 2.30, 1.0))
        ret = bmesh.ops.create_cube(bm, size=1.0, matrix=mat_l)
        for v in ret["verts"]:
            for f in v.link_faces:
                f.material_index = 2

    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    me = bpy.data.meshes.new("belt")
    bm.to_mesh(me)
    bm.free()
    set_smooth_shading(me)
    box_project_uv(me, scale=4.0)

    obj = bpy.data.objects.new("belt", me)
    bpy.context.scene.collection.objects.link(obj)
    obj.data.materials.append(mats["belt"])
    obj.data.materials.append(mats["buckle"])
    obj.data.materials.append(mats["pants"])

    # 바지 허리밴드 실제 정점 가중치를 그대로 복사해 100% 일체 변형 (기존 하드코딩 0.65/0.35 들뜸 수정)
    p_pts = [v.co.copy() for v in pants_obj.data.vertices]
    p_w = read_weights(pants_obj)
    belt_w = transfer_weights_kdtree(me, p_pts, p_w, k=3)
    # 버클은 바로 뒤 바지 중앙 한 점의 가중치로 통일해 왜곡 없이 밀착
    p_kd = build_kdtree(p_pts)
    _, front_pi, _ = p_kd.find(Vector((0.0, y_buckle, z_mid)))
    buckle_w = dict(p_w[front_pi])
    for vi in range(buckle_v0, buckle_v1):
        belt_w[vi] = dict(buckle_w)

    write_weights(obj, belt_w, bone_names)
    bind_to_armature(obj, arm_obj)
    return obj


# ---------------------------------------------------------------------------
# 4) 하이 삭스 생성 (직선 절단 루프로 깔끔한 가로 줄무늬 경계 구현)
# ---------------------------------------------------------------------------

def build_socks(
    body_me: bpy.types.Mesh,
    body_pts: list[Vector],
    body_weights: list[dict[str, float]],
    bone_names: list[str],
    mats: dict[str, bpy.types.Material],
    arm_obj: bpy.types.Object,
) -> bpy.types.Object:
    z_top = -0.370
    z_bot = -0.785
    bm = extract_submesh_from_body(
        body_me,
        keep_vert_pred=lambda p: abs(p.x) < 0.32,
        bisect_planes=[
            (Vector((0.0, 0.0, z_top)), Vector((0.0, 0.0, 1.0)), False, True),
            (Vector((0.0, 0.0, z_bot)), Vector((0.0, 0.0, 1.0)), True, False),
        ],
    )
    taubin_smooth_bmesh(bm, iterations=8, lam=0.45, mu=-0.46, pin_boundary=False)
    bm.normal_update()
    for v in bm.verts:
        t_in = smoothstep(-0.42, z_top, v.co.z)
        off = 0.0055 * (1.0 - t_in) + 0.0030 * t_in
        v.co += v.normal * off

    # 클래식 흰 가로 줄무늬 2줄 경계를 정확한 수평 평면으로 절단해 톱니 현상 완전 제거
    stripe_cuts = (-0.468, -0.480, -0.496, -0.508)
    for zc in stripe_cuts:
        bisect_ring_cut(bm, Vector((0.0, 0.0, zc)), Vector((0.0, 0.0, 1.0)))

    for f in bm.faces:
        fz = f.calc_center_median().z
        if (-0.480 < fz < -0.468) or (-0.508 < fz < -0.496):
            f.material_index = 1
        else:
            f.material_index = 0

    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    me = bpy.data.meshes.new("socks")
    bm.to_mesh(me)
    bm.free()
    set_smooth_shading(me)
    box_project_uv(me, scale=3.0)

    obj = bpy.data.objects.new("socks", me)
    bpy.context.scene.collection.objects.link(obj)
    obj.data.materials.append(mats["sock"])
    obj.data.materials.append(mats["sock_stripe"])

    wl = transfer_weights_kdtree(
        me, body_pts, body_weights, k=4, allowed_bones={"calf_l", "foot_l", "thigh_l"},
        filter_fn=lambda i: body_pts[i].x > 0.02 and body_pts[i].z < -0.25,
    )
    wr = transfer_weights_kdtree(
        me, body_pts, body_weights, k=4, allowed_bones={"calf_r", "foot_r", "thigh_r"},
        filter_fn=lambda i: body_pts[i].x < -0.02 and body_pts[i].z < -0.25,
    )
    sw = [wl[i] if me.vertices[i].co.x >= 0.0 else wr[i] for i in range(len(me.vertices))]
    sw = smooth_weights_graph(me, sw, set(range(len(me.vertices))), iterations=4, factor=0.45)
    write_weights(obj, sw, bone_names)
    bind_to_armature(obj, arm_obj)
    return obj


# ---------------------------------------------------------------------------
# 5) 야구 클리트(스파이크 신발) 생성 — 탄탄한 볼륨 + 미드솔 + 스터드 + 신발끈
# ---------------------------------------------------------------------------

def build_single_cleat_bmesh(bm: bmesh.types.BMesh, foot_bbox: tuple[Vector, Vector], side: str) -> None:
    """발 경계 상자에 맞춘 절차적 야구 클리트 생성함 (발가락 없음)."""
    mn, mx = foot_bbox
    sgn = 1.0 if side == "l" else -1.0
    y_heel = mx.y + 0.016
    y_toe = mn.y - 0.022
    length = y_heel - y_toe
    cx = 0.5 * (mn.x + mx.x)
    half_w = 0.5 * (mx.x - mn.x) + 0.011
    z_ground = mn.z

    n_v = 24

    def shoe_profile(t: float) -> tuple[float, float, float, float]:
        y = y_heel - t * length
        if t < 0.08:
            w = 0.76 * math.sqrt(max(0.0, t / 0.08))
        elif t < 0.68:
            w = 0.76 + 0.30 * smoothstep(0.15, 0.68, t) - 0.05 * math.sin(smoothstep(0.12, 0.52, t) * math.pi)
        else:
            u = (t - 0.68) / 0.32
            w = 1.06 * math.pow(max(0.0, 1.0 - u * u), 0.56)
        rx = half_w * max(0.015, w)
        # 발등·토박스 볼륨을 충분히 확보해 실제 야구 스파이크 실루엣 구현
        if t < 0.24:
            h_top = 0.106 - 0.008 * smoothstep(0.0, 0.24, t)
        elif t < 0.56:
            h_top = 0.098 - 0.028 * smoothstep(0.24, 0.56, t)
        else:
            u = (t - 0.56) / 0.44
            h_top = 0.070 * math.pow(max(0.0, 1.0 - u * 0.88), 0.75) + 0.014
        z_lift = 0.010 * (smoothstep(0.75, 1.0, t) ** 1.6)
        return y, rx, h_top, z_lift

    rings = []
    ts = [0.005, 0.025, 0.06, 0.12, 0.20, 0.28, 0.36, 0.44, 0.52, 0.60, 0.68, 0.76, 0.83, 0.89, 0.94, 0.975, 0.995]
    sole_h = 0.010
    mid_h = 0.018
    for t in ts:
        y, rx, h_top, z_lift = shoe_profile(t)
        x_shift = -sgn * 0.004 * smoothstep(0.4, 0.9, t)
        ring = []
        for k in range(n_v):
            a = 2.0 * math.pi * k / n_v
            sa, ca = math.sin(a), math.cos(a)
            x_local = rx * sa
            if ca > 0.0:
                z_local = z_lift + sole_h * (1.0 - math.pow(ca, 0.35))
            else:
                u_up = -ca
                z_local = z_lift + sole_h + (h_top - sole_h) * math.pow(u_up, 0.68)
                x_local *= (1.0 - 0.24 * (u_up ** 1.4))
            ring.append(bm.verts.new(Vector((cx + x_shift + x_local, y, z_ground + z_local))))
        rings.append((t, ring))

    for i in range(len(rings) - 1):
        t0, r0 = rings[i]
        t1, r1 = rings[i + 1]
        tm = 0.5 * (t0 + t1)
        for k in range(n_v):
            kn = (k + 1) % n_v
            f = bm.faces.new((r0[k], r0[kn], r1[kn], r1[k]))
            fz = sum(v.co.z for v in f.verts) / 4.0 - z_ground
            z_l = 0.010 * (smoothstep(0.75, 1.0, tm) ** 1.6)
            if fz < z_l + sole_h + 0.002:
                f.material_index = 2
            elif fz < z_l + sole_h + mid_h * (1.0 - 0.32 * smoothstep(0.5, 1.0, tm)):
                f.material_index = 1
            else:
                f.material_index = 0

    bm.faces.new(list(reversed(rings[0][1]))).material_index = 0
    bm.faces.new(rings[-1][1]).material_index = 0

    # 패딩 발목 칼라 (양말을 깔끔하게 감쌈)
    collar_c = Vector((cx, mx.y - 0.056, z_ground + 0.098))
    c_rings = []
    for dz, rx_c, ry_c in ((0.0, 0.047, 0.060), (0.018, 0.047, 0.058), (0.025, 0.040, 0.052), (0.004, 0.036, 0.048)):
        cr = []
        for k in range(20):
            a = 2.0 * math.pi * k / 20.0
            dip = -0.007 * (math.cos(a) ** 2) + 0.006 * max(0.0, math.sin(a))
            cr.append(bm.verts.new(collar_c + Vector((rx_c * math.cos(a), ry_c * math.sin(a), dz + dip))))
        c_rings.append(cr)
    for r_i in range(len(c_rings) - 1):
        r0, r1 = c_rings[r_i], c_rings[r_i + 1]
        for k in range(20):
            kn = (k + 1) % 20
            bm.faces.new((r0[k], r0[kn], r1[kn], r1[k])).material_index = 0

    # 흰색 교차 신발끈 5쌍
    for li in range(5):
        t_lace = 0.34 + li * 0.072
        y_l, rx_l, h_l, z_l = shoe_profile(t_lace)
        span_x = rx_l * 0.44
        z_lace = z_ground + z_l + h_l * 0.94 + 0.0025
        for cross_s in (-1.0, 1.0):
            p0 = Vector((cx - span_x, y_l - cross_s * 0.007, z_lace))
            p1 = Vector((cx + span_x, y_l + cross_s * 0.007, z_lace))
            mid = 0.5 * (p0 + p1) + Vector((0.0, 0.0, 0.002))
            vec = p1 - p0
            ang_z = math.atan2(vec.y, vec.x)
            mat_l = Matrix.Translation(mid) @ Matrix.Rotation(ang_z, 4, "Z") @ Matrix.Diagonal((vec.length, 0.0044, 0.0034, 1.0))
            ret = bmesh.ops.create_cube(bm, size=1.0, matrix=mat_l)
            for v in ret["verts"]:
                for f in v.link_faces:
                    f.material_index = 1

    # 측면 흰색 스포티 스트라이프
    for side_x in (-1.0, 1.0):
        for st_off in (0.0, 0.028):
            t_a, t_b = 0.28 + st_off, 0.44 + st_off
            ya, rxa, ha, zla = shoe_profile(t_a)
            yb, rxb, hb, zlb = shoe_profile(t_b)
            p_top = Vector((cx + side_x * rxa * 0.88, ya, z_ground + zla + ha * 0.70))
            p_bot = Vector((cx + side_x * rxb * 0.96, yb, z_ground + zlb + sole_h + mid_h * 0.95))
            mid = 0.5 * (p_top + p_bot) + Vector((side_x * 0.002, 0.0, 0.0))
            dv = p_bot - p_top
            q = Vector((0.0, 0.0, 1.0)).rotation_difference(dv.normalized()).to_matrix().to_4x4()
            mat_s = Matrix.Translation(mid) @ q @ Matrix.Diagonal((0.004, 0.011, dv.length, 1.0))
            ret = bmesh.ops.create_cube(bm, size=1.0, matrix=mat_s)
            for v in ret["verts"]:
                for f in v.link_faces:
                    f.material_index = 1

    # 바닥 스파이크 스터드 8개
    stud_coords = [
        (0.10, -0.50), (0.10, 0.50), (0.20, 0.0),
        (0.60, -0.58), (0.60, 0.58), (0.74, -0.50), (0.74, 0.50), (0.85, 0.0),
    ]
    for st_t, st_xr in stud_coords:
        sy, srx, _, szl = shoe_profile(st_t)
        sx = cx + st_xr * srx * 0.85
        sz = z_ground + szl - 0.002
        ret = bmesh.ops.create_cone(
            bm, cap_ends=True, cap_tris=False, segments=6,
            radius1=0.0055, radius2=0.0085, depth=0.009, matrix=Matrix.Translation(Vector((sx, sy, sz))),
        )
        for v in ret["verts"]:
            for f in v.link_faces:
                f.material_index = 2


def build_cleats(
    body_pts: list[Vector],
    body_weights: list[dict[str, float]],
    bone_heads: dict[str, Vector],
    bone_names: list[str],
    mats: dict[str, bpy.types.Material],
    arm_obj: bpy.types.Object,
) -> bpy.types.Object:
    bm = bmesh.new()
    for s in ("l", "r"):
        foot_pts = [
            body_pts[i]
            for i in range(len(body_pts))
            if (body_weights[i].get(f"foot_{s}", 0.0) + body_weights[i].get(f"ball_{s}", 0.0)) > 0.5
        ]
        mn = Vector((min(p.x for p in foot_pts), min(p.y for p in foot_pts), min(p.z for p in foot_pts)))
        mx = Vector((max(p.x for p in foot_pts), max(p.y for p in foot_pts), max(p.z for p in foot_pts)))
        build_single_cleat_bmesh(bm, (mn, mx), s)

    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    me = bpy.data.meshes.new("cleats")
    bm.to_mesh(me)
    bm.free()
    set_smooth_shading(me)
    box_project_uv(me, scale=4.0)

    obj = bpy.data.objects.new("cleats", me)
    bpy.context.scene.collection.objects.link(obj)
    obj.data.materials.append(mats["cleat_upper"])
    obj.data.materials.append(mats["cleat_accent"])
    obj.data.materials.append(mats["cleat_sole"])

    # 신발 가중치: 발목 칼라 뾰족한 늘어짐 방지를 위해 calf 혼합을 상단 15% 이하로 제한
    cw: list[dict[str, float]] = []
    for v in me.vertices:
        p = v.co
        s = "l" if p.x >= 0.0 else "r"
        ball_y = bone_heads[f"ball_{s}"].y
        foot_z = bone_heads[f"foot_{s}"].z
        t_ball = smoothstep(ball_y + 0.032, ball_y - 0.025, p.y)
        t_collar = smoothstep(foot_z + 0.025, foot_z + 0.055, p.z) * (1.0 - t_ball) * 0.14
        w_ball = t_ball
        w_calf = t_collar
        w_foot = max(0.0, 1.0 - w_ball - w_calf)
        d = {f"foot_{s}": w_foot}
        if w_ball > 1e-4:
            d[f"ball_{s}"] = w_ball
        if w_calf > 1e-4:
            d[f"calf_{s}"] = w_calf
        cw.append(d)

    write_weights(obj, cw, bone_names)
    bind_to_armature(obj, arm_obj)
    return obj


# ---------------------------------------------------------------------------
# 6) 야구 모자 (구조적 6패널 크라운 + 둥근 두꺼운 챙 + 상단 버튼)
# ---------------------------------------------------------------------------

def build_cap(
    body_pts: list[Vector],
    body_weights: list[dict[str, float]],
    eye_z: float,
    bone_names: list[str],
    mats: dict[str, bpy.types.Material],
    arm_obj: bpy.types.Object,
) -> bpy.types.Object:
    head_pts = [body_pts[i] for i in range(len(body_pts)) if body_weights[i].get("head", 0.0) > 0.85]
    band = [p for p in head_pts if abs(p.z - (eye_z + 0.032)) < 0.015]
    cx = 0.5 * (min(p.x for p in band) + max(p.x for p in band))
    cy = 0.5 * (min(p.y for p in band) + max(p.y for p in band))
    rx = 0.5 * (max(p.x for p in band) - min(p.x for p in band)) + 0.0085
    ry = 0.5 * (max(p.y for p in band) - min(p.y for p in band)) + 0.0095
    z_top_skull = max(p.z for p in head_pts)
    z_rim_front = eye_z + 0.028
    z_rim_back = eye_z - 0.006

    bm = bmesh.new()
    n_u = 36
    n_v = 11

    def rim_z(ang: float) -> float:
        t_back = 0.5 * (1.0 + math.sin(ang))
        ear_arc = 0.012 * (math.cos(ang) ** 4)
        return z_rim_front * (1.0 - t_back) + z_rim_back * t_back + ear_arc

    outer_rings = []
    inner_rings = []
    for iv in range(n_v):
        v_t = iv / (n_v - 1)
        r_scale = math.pow(max(0.0, 1.0 - math.pow(v_t, 2.25)), 0.52)
        if iv == n_v - 1:
            r_scale = 0.04
        ring_o = []
        ring_i = []
        for iu in range(n_u):
            ang = 2.0 * math.pi * iu / n_u
            ca, sa = math.cos(ang), math.sin(ang)
            front_boost = 0.011 * max(0.0, -sa) * math.sin(v_t * math.pi)
            seam_groove = -0.0008 * (1.0 - abs(((iu % 6) - 3) / 3.0)) ** 4 * math.sin(v_t * math.pi)
            zr0 = rim_z(ang)
            z_cur = zr0 + ((z_top_skull + 0.022) - zr0) * math.sin(v_t * math.pi * 0.5) + front_boost * 0.45
            r_x = (rx + front_boost * 0.25 + seam_groove) * r_scale
            r_y = (ry + front_boost + seam_groove) * r_scale
            ring_o.append(bm.verts.new(Vector((cx + r_x * ca, cy + r_y * sa, z_cur))))
            if iv <= 2:
                ring_i.append(bm.verts.new(Vector((cx + (r_x - 0.0045) * ca, cy + (r_y - 0.0045) * sa, z_cur))))
        outer_rings.append(ring_o)
        if iv <= 2:
            inner_rings.append(ring_i)

    for iv in range(n_v - 1):
        r0, r1 = outer_rings[iv], outer_rings[iv + 1]
        for iu in range(n_u):
            iun = (iu + 1) % n_u
            bm.faces.new((r0[iu], r0[iun], r1[iun], r1[iu])).material_index = 0
    top_v = bm.verts.new(Vector((cx, cy, z_top_skull + 0.023)))
    for iu in range(n_u):
        iun = (iu + 1) % n_u
        bm.faces.new((outer_rings[-1][iu], outer_rings[-1][iun], top_v)).material_index = 0
    for iu in range(n_u):
        iun = (iu + 1) % n_u
        bm.faces.new((inner_rings[0][iu], inner_rings[0][iun], outer_rings[0][iun], outer_rings[0][iu])).material_index = 0
    for iv in range(len(inner_rings) - 1):
        r0, r1 = inner_rings[iv], inner_rings[iv + 1]
        for iu in range(n_u):
            iun = (iu + 1) % n_u
            bm.faces.new((r1[iu], r1[iun], r0[iun], r0[iu])).material_index = 1

    # 꼭대기 버튼
    m_btn = Matrix.Translation(Vector((cx, cy, z_top_skull + 0.0245))) @ Matrix.Diagonal((1.0, 1.0, 0.55, 1.0))
    ret = bmesh.ops.create_uvsphere(bm, u_segments=10, v_segments=6, radius=0.0082, matrix=m_btn)
    for v in ret["verts"]:
        for f in v.link_faces:
            f.material_index = 0

    # 두껍고 자연스럽게 휘어진 챙
    n_bu, n_bv = 24, 6
    brim_thick = 0.0044
    top_grid, bot_grid = [], []
    for iv in range(n_bv):
        vt = iv / (n_bv - 1)
        t_row, b_row = [], []
        for iu in range(n_bu):
            ang = -math.pi * (0.08 + 0.84 * iu / (n_bu - 1))
            ca, sa = math.cos(ang), math.sin(ang)
            frontness = max(0.0, -sa)
            reach = 0.075 * (frontness ** 1.35)
            curve_drop = -0.020 * (ca * ca) * (vt ** 1.2) - 0.015 * (vt ** 1.3) * frontness
            base_x = cx + (rx - 0.002) * ca
            base_y = cy + (ry - 0.002) * sa
            base_z = rim_z(ang) + 0.003
            px = base_x + 0.14 * reach * ca * vt
            py = base_y - reach * vt
            pz = base_z + curve_drop
            th = brim_thick * (1.0 - 0.35 * (vt ** 3))
            t_row.append(bm.verts.new(Vector((px, py, pz + th * 0.5))))
            b_row.append(bm.verts.new(Vector((px, py, pz - th * 0.5))))
        top_grid.append(t_row)
        bot_grid.append(b_row)

    for iv in range(n_bv - 1):
        for iu in range(n_bu - 1):
            bm.faces.new((top_grid[iv][iu], top_grid[iv][iu + 1], top_grid[iv + 1][iu + 1], top_grid[iv + 1][iu])).material_index = 0
            bm.faces.new((bot_grid[iv][iu + 1], bot_grid[iv][iu], bot_grid[iv + 1][iu], bot_grid[iv + 1][iu + 1])).material_index = 1
    for iu in range(n_bu - 1):
        bm.faces.new((top_grid[-1][iu], top_grid[-1][iu + 1], bot_grid[-1][iu + 1], bot_grid[-1][iu])).material_index = 0
    for iv in range(n_bv - 1):
        bm.faces.new((bot_grid[iv][0], top_grid[iv][0], top_grid[iv + 1][0], bot_grid[iv + 1][0])).material_index = 0
        bm.faces.new((top_grid[iv][-1], bot_grid[iv][-1], bot_grid[iv + 1][-1], top_grid[iv + 1][-1])).material_index = 0

    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    me = bpy.data.meshes.new("cap")
    bm.to_mesh(me)
    bm.free()
    set_smooth_shading(me)
    box_project_uv(me, scale=3.0)

    obj = bpy.data.objects.new("cap", me)
    bpy.context.scene.collection.objects.link(obj)
    obj.data.materials.append(mats["cap"])
    obj.data.materials.append(mats["cap_under"])

    write_weights(obj, [{"head": 1.0} for _ in range(len(me.vertices))], bone_names)
    bind_to_armature(obj, arm_obj)
    return obj


# ---------------------------------------------------------------------------
# 7) 짧은 어두운 머리카락(모자 아래) + 3D 눈썹 생성
# ---------------------------------------------------------------------------

def build_hair_and_brows(
    body_me: bpy.types.Mesh,
    body_pts: list[Vector],
    eye_z: float,
    bone_names: list[str],
    mats: dict[str, bpy.types.Material],
    arm_obj: bpy.types.Object,
) -> bpy.types.Object:
    bm = bmesh.new()
    body_kd = build_kdtree(body_pts)

    head_bm = bmesh.new()
    head_bm.from_mesh(body_me)
    head_bm.normal_update()

    def in_hair_zone(p: Vector) -> bool:
        if p.z < eye_z - 0.068 or p.z > eye_z + 0.056:
            return False
        if p.y < -0.072:
            if abs(p.x) > 0.060 and p.z > eye_z - 0.015 and p.y > -0.108:
                return True
            return False
        if abs(p.x) > 0.074 and -0.065 < p.y < -0.015 and (eye_z - 0.036) < p.z < (eye_z + 0.014):
            return False
        nape_cut = eye_z - 0.056 + 0.022 * smoothstep(0.025, 0.075, abs(p.x))
        return p.z >= nape_cut

    del_f = [f for f in head_bm.faces if not any(in_hair_zone(v.co) for v in f.verts)]
    bmesh.ops.delete(head_bm, geom=del_f, context="FACES")
    del_v = [v for v in head_bm.verts if not v.link_faces]
    if del_v:
        bmesh.ops.delete(head_bm, geom=del_v, context="VERTS")

    head_bm.normal_update()
    for v in head_bm.verts:
        p = v.co
        nape_cut = eye_z - 0.056 + 0.022 * smoothstep(0.025, 0.075, abs(p.x))
        fade = smoothstep(nape_cut, nape_cut + 0.030, p.z)
        ang = math.atan2(p.y + 0.04, p.x)
        tuft = 0.0012 * math.sin(ang * 42.0) * fade
        thick = 0.0010 + 0.0050 * fade + tuft
        if v.is_boundary:
            thick = 0.0006
        v.co += v.normal * thick

    v_map = {v: bm.verts.new(v.co) for v in head_bm.verts}
    for f in head_bm.faces:
        try:
            bm.faces.new([v_map[v] for v in f.verts]).material_index = 0
        except ValueError:
            pass
    head_bm.free()

    # 양쪽 3D 눈썹
    brow_xs = [0.011, 0.020, 0.030, 0.040, 0.049, 0.055]
    brow_h = [0.0038, 0.0044, 0.0042, 0.0036, 0.0026, 0.0015]
    brow_z_off = [0.017, 0.0205, 0.0220, 0.0212, 0.0185, 0.0150]
    for sgn in (-1.0, 1.0):
        rings = []
        for bx_abs, bh, bzo in zip(brow_xs, brow_h, brow_z_off):
            bx = sgn * bx_abs
            bz = eye_z + bzo
            front_cands = [
                p for p in body_pts
                if p.y < -0.10 and abs(p.x - bx) < 0.007 and abs(p.z - bz) < 0.008
            ]
            surf = min(front_cands, key=lambda p: p.y) if front_cands else body_kd.find(Vector((bx, -0.155, bz)))[0]
            c_ring = []
            for k in range(6):
                a = 2.0 * math.pi * k / 6.0
                dy = -math.cos(a) * 0.0026 - 0.0008
                dz = math.sin(a) * bh
                c_ring.append(bm.verts.new(Vector((bx, surf.y + dy, bz + dz))))
            rings.append(c_ring)
        for i in range(len(rings) - 1):
            r0, r1 = rings[i], rings[i + 1]
            for k in range(6):
                kn = (k + 1) % 6
                verts_q = (r0[k], r0[kn], r1[kn], r1[k]) if sgn > 0 else (r0[kn], r0[k], r1[k], r1[kn])
                bm.faces.new(verts_q).material_index = 0
        bm.faces.new(list(reversed(rings[0])) if sgn > 0 else rings[0]).material_index = 0
        bm.faces.new(rings[-1] if sgn > 0 else list(reversed(rings[-1]))).material_index = 0

    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    me = bpy.data.meshes.new("hair")
    bm.to_mesh(me)
    bm.free()
    set_smooth_shading(me)
    box_project_uv(me, scale=5.0)

    obj = bpy.data.objects.new("hair", me)
    bpy.context.scene.collection.objects.link(obj)
    obj.data.materials.append(mats["hair"])
    write_weights(obj, [{"head": 1.0} for _ in range(len(me.vertices))], bone_names)
    bind_to_armature(obj, arm_obj)
    return obj


# ---------------------------------------------------------------------------
# 8) 눈 메시 분리 및 정면 투영 UV
# ---------------------------------------------------------------------------

def build_eyes(
    src_me: bpy.types.Mesh,
    eye_comps: list[list[int]],
    bone_names: list[str],
    mats: dict[str, bpy.types.Material],
    arm_obj: bpy.types.Object,
) -> tuple[bpy.types.Object, float]:
    eye_set = set(eye_comps[0]) | set(eye_comps[1])
    bm = bmesh.new()
    bm.from_mesh(src_me)
    bm.verts.ensure_lookup_table()
    del_f = [f for f in bm.faces if not all(v.index in eye_set for v in f.verts)]
    bmesh.ops.delete(bm, geom=del_f, context="FACES")
    del_v = [v for v in bm.verts if not v.link_faces]
    if del_v:
        bmesh.ops.delete(bm, geom=del_v, context="VERTS")
    me = bpy.data.meshes.new("eyes")
    bm.to_mesh(me)
    bm.free()
    set_smooth_shading(me)

    uv_layer = me.uv_layers.new(name="UVMap")
    left_pts = [v.co for v in me.vertices if v.co.x > 0]
    right_pts = [v.co for v in me.vertices if v.co.x < 0]
    c_l = sum(left_pts, Vector((0, 0, 0))) / max(1, len(left_pts))
    c_r = sum(right_pts, Vector((0, 0, 0))) / max(1, len(right_pts))
    r_eye = max(0.011, max((p - c_l).length for p in left_pts))
    for poly in me.polygons:
        for li in poly.loop_indices:
            p = me.vertices[me.loops[li].vertex_index].co
            c = c_l if p.x > 0 else c_r
            d = (p - c) / r_eye
            if d.y < 0.0:
                u = 0.5 + d.x * 0.48
                v = 0.5 + d.z * 0.48
            else:
                u, v = 0.05, 0.05
            uv_layer.data[li].uv = (max(0.01, min(0.99, u)), max(0.01, min(0.99, v)))

    obj = bpy.data.objects.new("eyes", me)
    bpy.context.scene.collection.objects.link(obj)
    obj.data.materials.append(mats["eye"])
    write_weights(obj, [{"head": 1.0} for _ in range(len(me.vertices))], bone_names)
    bind_to_armature(obj, arm_obj)
    return obj, float(0.5 * (c_l.z + c_r.z))


# ---------------------------------------------------------------------------
# 9) 노출 피부 메시 정리 (의류에 덮인 몸통·다리·발 면 삭제)
# ---------------------------------------------------------------------------

def build_exposed_skin(
    body_me: bpy.types.Mesh,
    body_weights: list[dict[str, float]],
    bone_heads: dict[str, Vector],
    eye_z: float,
    bone_names: list[str],
    mats: dict[str, bpy.types.Material],
    arm_obj: bpy.types.Object,
) -> bpy.types.Object:
    sh_l, el_l = bone_heads["upperarm_l"], bone_heads["lowerarm_l"]
    sh_r, el_r = bone_heads["upperarm_r"], bone_heads["lowerarm_r"]
    ud_l, ul_l = (el_l - sh_l).normalized(), (el_l - sh_l).length
    ud_r, ul_r = (el_r - sh_r).normalized(), (el_r - sh_r).length

    def is_exposed_vert(vi: int, p: Vector) -> bool:
        d = body_weights[vi]
        head_neck_w = d.get("head", 0.0) + d.get("neck_01", 0.0)
        if p.z > 0.575 and (head_neck_w > 0.15 or abs(p.x) < 0.095):
            if p.z > eye_z + 0.054:
                return False
            return True
        for s, sh, ud, ul in (("l", sh_l, ud_l, ul_l), ("r", sh_r, ud_r, ul_r)):
            arm_w = sum(
                w for b, w in d.items()
                if b.endswith(f"_{s}") and not b.startswith(("thigh", "calf", "foot", "ball", "clavicle"))
            )
            if arm_w > 0.35:
                t = (p - sh).dot(ud) / ul
                if t > 0.53:
                    return True
        return False

    keep_verts = {i for i, v in enumerate(body_me.vertices) if is_exposed_vert(i, v.co)}
    bm = bmesh.new()
    bm.from_mesh(body_me)
    bm.verts.ensure_lookup_table()
    del_f = [f for f in bm.faces if not any(v.index in keep_verts for v in f.verts)]
    bmesh.ops.delete(bm, geom=del_f, context="FACES")
    del_v = [v for v in bm.verts if not v.link_faces]
    if del_v:
        bmesh.ops.delete(bm, geom=del_v, context="VERTS")

    bm.normal_update()
    for v in bm.verts:
        if v.is_boundary and (v.co.z < 0.605 or v.co.z > eye_z + 0.042):
            v.co -= v.normal * 0.004

    src_pts = [v.co.copy() for v in body_me.vertices]
    me = bpy.data.meshes.new("body_skin")
    bm.to_mesh(me)
    bm.free()
    while me.color_attributes:
        me.color_attributes.remove(me.color_attributes[0])
    set_smooth_shading(me)
    box_project_uv(me, scale=3.5)

    obj = bpy.data.objects.new("body_skin", me)
    bpy.context.scene.collection.objects.link(obj)
    obj.data.materials.append(mats["skin"])

    sw = transfer_weights_kdtree(me, src_pts, body_weights, k=1)
    write_weights(obj, sw, bone_names)
    bind_to_armature(obj, arm_obj)
    return obj


# ---------------------------------------------------------------------------
# 10) 소품: 야구 글러브 (왼손/오른손), 야구공, 나무 배트
# ---------------------------------------------------------------------------

def build_glove_obj(
    side: str,
    bone_heads: dict[str, Vector],
    bone_names: list[str],
    mats: dict[str, bpy.types.Material],
    arm_obj: bpy.types.Object,
) -> bpy.types.Object:
    """투구 시 글러브 손(hand_l 또는 hand_r)에 맞는 절차적 가죽 야구 글러브 생성함 (추정)."""
    h_head = bone_heads[f"hand_{side}"]
    m1 = bone_heads[f"middle_01_{side}"]
    t1 = bone_heads[f"thumb_01_{side}"]
    p1 = bone_heads[f"pinky_01_{side}"]

    fwd = (m1 - h_head).normalized()
    rad = t1 - p1
    rad = (rad - fwd * rad.dot(fwd)).normalized()
    palm_n = fwd.cross(rad).normalized()
    if side == "r":
        palm_n = -palm_n

    def to_world(lx: float, ly: float, lz: float) -> Vector:
        return h_head + rad * lx + fwd * ly + palm_n * lz

    bm = bmesh.new()
    nu, nv = 22, 16
    thick = 0.016
    outer_g, inner_g = [], []
    for iv in range(nv):
        vt = iv / (nv - 1)
        row_o, row_i = [], []
        for iu in range(nu):
            ut = -1.0 + 2.0 * iu / (nu - 1)
            half_w = 0.052 + 0.056 * math.sin(min(1.0, vt * 1.15) * math.pi * 0.68)
            web_dip = 0.016 * math.exp(-((ut - 0.36) / 0.16) ** 2) * smoothstep(0.45, 1.0, vt)
            finger_bump = 0.0
            if ut < 0.24 and vt > 0.35:
                finger_bump = 0.0065 * math.sin((ut + 1.0) * math.pi * 4.0) ** 2 * smoothstep(0.35, 0.85, vt)
            tip_len = 0.245 - 0.042 * (ut * ut) - 0.022 * max(0.0, ut) - web_dip
            ly = -0.024 + vt * (tip_len + 0.024)
            lx = ut * half_w
            # 더 깊고 둥근 포구 포켓 커브
            cup_z = (
                -0.022 * (1.0 - 0.5 * vt)
                + 0.060 * (ut * ut) * (0.35 + 0.65 * vt)
                + 0.068 * (vt ** 2.0)
            )
            p_in = to_world(lx, ly, cup_z + 0.004)
            pad_th = thick * (1.15 - 0.32 * vt) + finger_bump
            p_out = to_world(lx * 1.04, ly, cup_z - pad_th)
            row_i.append(bm.verts.new(p_in))
            row_o.append(bm.verts.new(p_out))
        inner_g.append(row_i)
        outer_g.append(row_o)

    for iv in range(nv - 1):
        for iu in range(nu - 1):
            bm.faces.new((inner_g[iv][iu], inner_g[iv][iu + 1], inner_g[iv + 1][iu + 1], inner_g[iv + 1][iu])).material_index = 0
            bm.faces.new((outer_g[iv][iu + 1], outer_g[iv][iu], outer_g[iv + 1][iu], outer_g[iv + 1][iu + 1])).material_index = 0
    for iu in range(nu - 1):
        bm.faces.new((inner_g[-1][iu], inner_g[-1][iu + 1], outer_g[-1][iu + 1], outer_g[-1][iu])).material_index = 0
        bm.faces.new((outer_g[0][iu], outer_g[0][iu + 1], inner_g[0][iu + 1], inner_g[0][iu])).material_index = 0
    for iv in range(nv - 1):
        bm.faces.new((outer_g[iv][0], inner_g[iv][0], inner_g[iv + 1][0], outer_g[iv + 1][0])).material_index = 0
        bm.faces.new((inner_g[iv][-1], outer_g[iv][-1], outer_g[iv + 1][-1], inner_g[iv + 1][-1])).material_index = 0

    # 손등 덮개 / 손목 스트랩 (손목을 타이트하게 감싸 손가락·손바닥 관통 방지)
    strap_rings = []
    for st_v, ly_s in enumerate((-0.026, 0.012, 0.062, 0.115)):
        ring = []
        hw = 0.052 + 0.020 * (st_v / 3.0)
        arch_z = -0.042 - 0.007 * math.sin((st_v / 3.0) * math.pi)
        for k in range(10):
            ut = -1.0 + 2.0 * k / 9.0
            lz = arch_z + 0.036 * (ut * ut)
            ring.append(bm.verts.new(to_world(ut * hw, ly_s, lz)))
        strap_rings.append(ring)
    for i in range(len(strap_rings) - 1):
        r0, r1 = strap_rings[i], strap_rings[i + 1]
        for k in range(9):
            bm.faces.new((r0[k], r0[k + 1], r1[k + 1], r1[k])).material_index = 0

    # 엄지-검지 바스켓 웹 가죽 끈
    for wi in range(4):
        ly_w = 0.125 + wi * 0.026
        p_a = to_world(0.015, ly_w, 0.026 + wi * 0.009)
        p_b = to_world(0.062, ly_w - 0.006, 0.036 + wi * 0.009)
        mid = 0.5 * (p_a + p_b)
        dv = p_b - p_a
        q = Vector((1.0, 0.0, 0.0)).rotation_difference(dv.normalized()).to_matrix().to_4x4()
        mat_w = Matrix.Translation(mid) @ q @ Matrix.Diagonal((dv.length, 0.007, 0.006, 1.0))
        ret = bmesh.ops.create_cube(bm, size=1.0, matrix=mat_w)
        for v in ret["verts"]:
            for f in v.link_faces:
                f.material_index = 1

    # 상단 테두리 생가죽 레이싱
    for iu in range(1, nu - 2, 2):
        p_a = inner_g[-1][iu].co
        p_b = outer_g[-1][iu + 1].co
        mid = 0.5 * (p_a + p_b)
        dv = p_b - p_a
        if dv.length < 1e-4:
            continue
        q = Vector((1.0, 0.0, 0.0)).rotation_difference(dv.normalized()).to_matrix().to_4x4()
        mat_l = Matrix.Translation(mid) @ q @ Matrix.Diagonal((dv.length * 1.15, 0.005, 0.005, 1.0))
        ret = bmesh.ops.create_cube(bm, size=1.0, matrix=mat_l)
        for v in ret["verts"]:
            for f in v.link_faces:
                f.material_index = 1

    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    name = f"prop_glove_{side}"
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    set_smooth_shading(me)
    box_project_uv(me, scale=4.5)

    obj = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(obj)
    obj.data.materials.append(mats["glove"])
    obj.data.materials.append(mats["glove_lace"])

    write_weights(obj, [{f"hand_{side}": 1.0} for _ in range(len(me.vertices))], bone_names)
    bind_to_armature(obj, arm_obj)
    return obj


def build_baseball_obj(mats: dict[str, bpy.types.Material]) -> bpy.types.Object:
    """공인구 규격(반지름 36.5 mm) 절차적 야구공 생성함 (추정 위치 부착용)."""
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=24, v_segments=14, radius=0.0365)
    me = bpy.data.meshes.new("prop_baseball")
    bm.to_mesh(me)
    bm.free()
    set_smooth_shading(me)

    uv_layer = me.uv_layers.new(name="UVMap")
    for poly in me.polygons:
        for li in poly.loop_indices:
            p = me.vertices[me.loops[li].vertex_index].co.normalized()
            lon = math.atan2(p.y, p.x)
            lat = math.asin(max(-1.0, min(1.0, p.z)))
            u = (lon + math.pi) / (2.0 * math.pi)
            v = (lat + 0.5 * math.pi) / math.pi
            uv_layer.data[li].uv = (u, v)

    obj = bpy.data.objects.new("prop_baseball", me)
    bpy.context.scene.collection.objects.link(obj)
    obj.data.materials.append(mats["baseball"])
    return obj


def build_bat_obj(mats: dict[str, bpy.types.Material]) -> bpy.types.Object:
    """규격 야구 배트 생성함 (노브·그립 테이프·손잡이·테이퍼·배럴·컵 엔드)."""
    bm = bmesh.new()
    profile = [
        (0.000, 0.000, 1),
        (0.002, 0.0210, 1),
        (0.008, 0.0258, 1),
        (0.017, 0.0252, 1),
        (0.025, 0.0190, 1),
        (0.036, 0.0132, 1),
        (0.120, 0.0124, 1),
        (0.220, 0.0125, 1),
        (0.310, 0.0130, 1),
        (0.318, 0.0138, 1),
        (0.324, 0.0128, 0),
        (0.410, 0.0148, 0),
        (0.490, 0.0195, 0),
        (0.560, 0.0255, 0),
        (0.630, 0.0305, 0),
        (0.700, 0.0326, 0),
        (0.820, 0.0332, 0),
        (0.940, 0.0330, 0),
        (0.975, 0.0315, 0),
        (0.992, 0.0260, 0),
        (1.000, 0.0185, 0),
        (0.991, 0.0090, 0),
        (0.986, 0.0000, 0),
    ]
    n_seg = 28
    rings = []
    for z, r, m_idx in profile:
        if r < 1e-6:
            rings.append((z, m_idx, [bm.verts.new(Vector((0.0, 0.0, z)))]))
        else:
            ring = [bm.verts.new(Vector((r * math.cos(2.0 * math.pi * k / n_seg), r * math.sin(2.0 * math.pi * k / n_seg), z))) for k in range(n_seg)]
            rings.append((z, m_idx, ring))

    for i in range(len(rings) - 1):
        _z0, m0, r0 = rings[i]
        _z1, m1, r1 = rings[i + 1]
        mat_slot = m0 if m0 == m1 else m1
        if len(r0) == 1 and len(r1) > 1:
            c = r0[0]
            for k in range(n_seg):
                bm.faces.new((c, r1[(k + 1) % n_seg], r1[k])).material_index = mat_slot
        elif len(r0) > 1 and len(r1) == 1:
            c = r1[0]
            for k in range(n_seg):
                bm.faces.new((r0[k], r0[(k + 1) % n_seg], c)).material_index = mat_slot
        elif len(r0) > 1 and len(r1) > 1:
            for k in range(n_seg):
                kn = (k + 1) % n_seg
                bm.faces.new((r0[k], r0[kn], r1[kn], r1[k])).material_index = mat_slot

    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    me = bpy.data.meshes.new("prop_bat")
    bm.to_mesh(me)
    bm.free()
    set_smooth_shading(me)

    uv_layer = me.uv_layers.new(name="UVMap")
    for poly in me.polygons:
        for li in poly.loop_indices:
            p = me.vertices[me.loops[li].vertex_index].co
            u = (math.atan2(p.y, p.x) + math.pi) / (2.0 * math.pi)
            uv_layer.data[li].uv = (u, max(0.0, min(1.0, p.z)))

    obj = bpy.data.objects.new("prop_bat", me)
    bpy.context.scene.collection.objects.link(obj)
    obj.data.materials.append(mats["bat_wood"])
    obj.data.materials.append(mats["bat_grip"])
    return obj


# ---------------------------------------------------------------------------
# 메인 파이프라인
# ---------------------------------------------------------------------------

def fit_uniform(jersey, pants, belt, socks, bone_names):
    """공통 허리선을 만들고, 골반에서 흉곽까지 회전을 점진적으로 전달한다."""
    # 옆선 리본이 바지와 별개로 접히면서 무릎과 허벅지를 뚫고 나오지 않게 한다.
    bm = bmesh.new()
    bm.from_mesh(pants.data)
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.material_index == 1], context="FACES")
    bm.to_mesh(pants.data)
    bm.free()

    weights = read_weights(jersey)
    for obj in (jersey, pants, belt):
        for v in obj.data.vertices:
            x, y, z = v.co
            core = smoothstep(-0.17, 0.10, z) * (1 - smoothstep(0.22, 0.48, z))
            depth = 1 - 0.16 * core
            if obj == pants:
                depth -= 0.095 * math.exp(-((z + 0.075) / 0.18) ** 2)
            v.co.x *= 1 - 0.085 * core
            v.co.y = (y + 0.024) * depth - 0.024
            if obj == jersey:
                #  소매는 손대지 않고 목과 어깨 사이 경사만 완만하게 한다.
                shoulder = math.exp(-((abs(x)-0.185)/0.085)**2)
                v.co.z -= 0.016 * shoulder * smoothstep(0.50, 0.625, z)
                if z < 0.36:
                    t = smoothstep(0.17, 0.34, z)
                    blend = smoothstep(0.27, 0.36, z)
                    w = {k: a*blend for k, a in weights[v.index].items()}
                    for bone, a in (("pelvis", (1-t)**2), ("spine_01", 2*t*(1-t)), ("spine_02", t*t)):
                        w[bone] = w.get(bone, 0) + a*(1-blend)
                    weights[v.index] = w
        obj.data.update()
    write_weights(jersey, weights, bone_names)

    # 종아리에서 발목으로 부드럽게 좁아지는 윤곽. 양말의 띠도 동일하게 이동한다.
    for v in socks.data.vertices:
        x, y, z = v.co
        full = 0.085 * math.exp(-((z + 0.525) / 0.095)**2)
        v.co.x += (x - math.copysign(0.16, x)) * full
        v.co.y += y * full
    socks.data.update()


def finish_uniform(jersey, skin, socks):
    # 목 둘레의 피부가 소매 위로 솟지 않게 하고, 목선은 쇄골을 따라 올린다.
    for v in skin.data.vertices:
        x, y, z = v.co
        if 0.54 < z < 0.685 and abs(x) < 0.19:
            v.co.z -= 0.035 * smoothstep(0.047, 0.104, abs(x)) * (1 - smoothstep(0.65, 0.685, z))
    for v in jersey.data.vertices:
        x, y, z = v.co
        collar = smoothstep(0.57, 0.643, z) * (1 - smoothstep(0.09, 0.176, abs(x)))
        tuck = 1 - smoothstep(0.10, 0.155, z)
        v.co.x *= 1 - 0.23*collar - 0.16*tuck
        v.co.y *= 1 - 0.07*collar - 0.20*tuck
        v.co.z += 0.014*collar
    # 무릎 안쪽에서 양말이 바지보다 앞으로 튀어나오지 않도록 안쪽으로 접는다.
    for v in socks.data.vertices:
        x, y, z = v.co
        w = 0.24 * smoothstep(-0.443, -0.385, z)
        v.co.x -= (x - math.copysign(0.165, x))*w
        v.co.y *= 1 - w
    for obj in (jersey, skin, socks):
        obj.data.update()


def athlete_contours(jersey, pants, skin):
    # 단면만 조정한다. 관절 중심과 뼈 길이는 원래대로 유지한다.
    for v in pants.data.vertices:
        x, y, z = v.co
        leg = smoothstep(-0.40, -0.27, z) * (1 - smoothstep(-0.12, 0.06, z))
        center = math.copysign(0.095 - 0.17*z, x)
        v.co.x -= 0.09*leg*(x-center)
        v.co.y -= 0.08*leg*(y+0.025)
    for v in jersey.data.vertices:
        x, y, z = v.co
        front = smoothstep(0.04, 0.14, -y) * math.exp(-((z-0.26)/0.105)**2)
        v.co.y += 0.016*front
    for v in skin.data.vertices:
        x, y, z = v.co
        if abs(x) < 0.19:
            neck = smoothstep(0.50, 0.55, z) * (1-smoothstep(0.615, 0.69, z))
            v.co.x -= 0.42*neck*x
            v.co.y -= 0.32*neck*(y+0.015)
    for obj in (jersey, pants, skin):
        obj.data.update()
    for obj, color in ((jersey, (0.025, 0.062, 0.141)), (pants, (0.658, 0.694, 0.738))):
        mat = obj.data.materials[0]
        mat.diffuse_color = (*color, 1.0)
        bsdf = next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
        bsdf.inputs["Base Color"].default_value = (*color, 1.0)


def main(in_path: Path, out_path: Path) -> None:
    src_gltf = read_glb_json(in_path)
    orig_tails = src_gltf.get("extras", {}).get("bone_tails", {})

    if bpy.app.background:
        bpy.ops.wm.read_factory_settings(use_empty=True)
    elif bpy.context.scene.objects:
        raise RuntimeError("빈 장면에서만 선수 모델을 생성할 수 있습니다.")
    bpy.ops.import_scene.gltf(filepath=str(in_path))

    for o in list(bpy.context.scene.objects):
        if o.type == "MESH" and o.name != "body":
            bpy.data.objects.remove(o, do_unlink=True)

    arm_obj = next(o for o in bpy.context.scene.objects if o.type == "ARMATURE")
    src_obj = next(o for o in bpy.context.scene.objects if o.type == "MESH" and o.name == "body")

    new_tails = add_twist_bones(arm_obj, orig_tails)
    bone_names = [b.name for b in arm_obj.data.bones]
    bone_heads = {b.name: b.head_local.copy() for b in arm_obj.data.bones}

    comps = get_connected_components(src_obj.data)
    body_comp = set(comps[0])
    eye_comps = [c for c in comps[1:] if 50 <= len(c) <= 120]
    if len(eye_comps) != 2:
        raise RuntimeError(f"눈 컴포넌트 2개를 찾지 못함: {[len(c) for c in comps]}")

    body_bm = bmesh.new()
    body_bm.from_mesh(src_obj.data)
    body_bm.verts.ensure_lookup_table()
    del_f = [f for f in body_bm.faces if not all(v.index in body_comp for v in f.verts)]
    bmesh.ops.delete(body_bm, geom=del_f, context="FACES")
    del_v = [v for v in body_bm.verts if not v.link_faces]
    if del_v:
        bmesh.ops.delete(body_bm, geom=del_v, context="VERTS")
    body_me = bpy.data.meshes.new("body_work")
    body_bm.to_mesh(body_me)
    body_bm.free()

    orig_pts = [v.co.copy() for v in src_obj.data.vertices]
    orig_w = read_weights(src_obj)
    body_pts = [v.co.copy() for v in body_me.vertices]
    body_w = transfer_weights_kdtree(body_me, orig_pts, orig_w, k=1)
    body_w = redistribute_twist_weights(body_me, body_w, bone_heads)

    joint_smooth_mask = set()
    smooth_bones = {
        "pelvis", "spine_01", "spine_02", "spine_03", "clavicle_l", "clavicle_r",
        "upperarm_twist_01_l", "upperarm_l", "lowerarm_l", "lowerarm_twist_01_l",
        "upperarm_twist_01_r", "upperarm_r", "lowerarm_r", "lowerarm_twist_01_r",
        "thigh_twist_01_l", "thigh_l", "calf_l", "thigh_twist_01_r", "thigh_r", "calf_r",
    }
    for vi, d in enumerate(body_w):
        if any(b in smooth_bones for b in d) and not any(
            b.startswith(("thumb", "index", "middle", "ring", "pinky")) for b in d
        ):
            joint_smooth_mask.add(vi)
    body_w = smooth_weights_graph(body_me, body_w, joint_smooth_mask, iterations=4, factor=0.45)

    tex = build_textures()
    mats = build_materials(tex)

    eyes_obj, eye_z = build_eyes(src_obj.data, eye_comps, bone_names, mats, arm_obj)
    skin_obj = build_exposed_skin(body_me, body_w, bone_heads, eye_z, bone_names, mats, arm_obj)
    pants_obj, waist_pts = build_pants(body_me, body_pts, body_w, bone_heads, bone_names, mats, arm_obj)
    jersey_obj = build_jersey(body_me, body_pts, body_w, pants_obj, bone_heads, bone_names, mats, arm_obj)
    belt_obj = build_belt(waist_pts, pants_obj, bone_names, mats, arm_obj)
    socks_obj = build_socks(body_me, body_pts, body_w, bone_names, mats, arm_obj)
    cleats_obj = build_cleats(body_pts, body_w, bone_heads, bone_names, mats, arm_obj)
    cap_obj = build_cap(body_pts, body_w, eye_z, bone_names, mats, arm_obj)
    hair_obj = build_hair_and_brows(body_me, body_pts, eye_z, bone_names, mats, arm_obj)
    glove_l_obj = build_glove_obj("l", bone_heads, bone_names, mats, arm_obj)
    glove_r_obj = build_glove_obj("r", bone_heads, bone_names, mats, arm_obj)
    ball_obj = build_baseball_obj(mats)
    bat_obj = build_bat_obj(mats)

    # 의상 외곽만 한 단계 세분화한다. 본 변형 전에 적용해 소매와 무릎이
    # 접힐 때 각진 면을 줄이고, 단추와 테두리도 같은 곡면을 따라가게 한다.
    for garment in (jersey_obj, pants_obj):
        bpy.context.view_layer.objects.active = garment
        mod = garment.modifiers.new("Cloth contours", "SUBSURF")
        mod.levels = mod.render_levels = 1
        bpy.ops.object.modifier_move_to_index(modifier=mod.name, index=0)
        bpy.ops.object.modifier_apply(modifier=mod.name)

    fit_uniform(jersey_obj, pants_obj, belt_obj, socks_obj, bone_names)
    finish_uniform(jersey_obj, skin_obj, socks_obj)
    athlete_contours(jersey_obj, pants_obj, skin_obj)
    bpy.data.objects.remove(src_obj, do_unlink=True)
    bpy.data.meshes.remove(body_me, do_unlink=True)

    out_path.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=str(out_path),
        export_format="GLB",
        use_active_scene=True,
        export_texcoords=True,
        export_normals=True,
        export_materials="EXPORT",
        export_skins=True,
        export_all_influences=False,
        export_animations=False,
        export_draco_mesh_compression_enable=False,
        export_image_format="AUTO",
        export_vertex_color="NONE",
        export_extras=True,
    )

    patch_glb_extras(out_path, {"bone_tails": new_tails})

    objs = [
        skin_obj, eyes_obj, hair_obj, cap_obj, jersey_obj, pants_obj,
        belt_obj, socks_obj, cleats_obj, glove_l_obj, glove_r_obj, ball_obj, bat_obj,
    ]
    total_v = sum(len(o.data.vertices) for o in objs)
    total_f = sum(len(o.data.polygons) for o in objs)
    size_mb = out_path.stat().st_size / 1e6
    print(f"=== {out_path} ({size_mb:.2f} MB) ===")
    print(f"Bones: {len(bone_names)}, Total verts: {total_v}, Total polys: {total_f}")
    for o in objs:
        print(f"  {o.name:16s}: {len(o.data.vertices):5d} verts, {len(o.data.polygons):5d} polys, mats={[m.name for m in o.data.materials]}")


if __name__ == "__main__":
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    ap = argparse.ArgumentParser()
    ap.add_argument("--in", dest="in_path", type=Path, default=Path("public/models/human.glb"))
    ap.add_argument("--out", dest="out_path", type=Path, default=Path("public/models/player.glb"))
    args = ap.parse_args(argv)
    main(args.in_path, args.out_path)
