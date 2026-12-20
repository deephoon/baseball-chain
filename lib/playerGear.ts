// 치수는 mm. 장비 한 개를 정점색 메시 하나로 합쳐 끈·봉제선마다 draw call이 늘지 않게 한다.
import * as T from "three";

type Point = [number, number, number];
const navy = 0x162945, edge = 0x37516e, thread = 0xe9ddbf, red = 0xca4835;
const vec = (p: Point) => new T.Vector3(...p);

class Parts {
  private xyz: number[] = [];
  private rgb: number[] = [];
  private indices: number[] = [];

  add(g: T.BufferGeometry, tint: number) {
    const offset = this.xyz.length / 3;
    const color = new T.Color(tint);
    const pos = g.getAttribute("position");
    for (let i = 0; i < pos.count; i++) {
      this.xyz.push(pos.getX(i), pos.getY(i), pos.getZ(i));
      this.rgb.push(color.r, color.g, color.b);
    }
    for (const i of g.index!.array) this.indices.push(i + offset);
    g.dispose();
  }

  oval(center: Point, radius: Point, tint: number, tilt = 0) {
    this.add(new T.SphereGeometry(1, 16, 10).scale(...radius).rotateZ(tilt).translate(...center), tint);
  }

  cord(points: Point[], r: number, tint: number, steps = 8) {
    const curve = new T.CatmullRomCurve3(points.map(vec));
    this.add(new T.TubeGeometry(curve, steps, r, 6), tint);
  }

  mesh(name: string, roughness: number) {
    const g = new T.BufferGeometry();
    g.setAttribute("position", new T.Float32BufferAttribute(this.xyz, 3));
    g.setAttribute("color", new T.Float32BufferAttribute(this.rgb, 3));
    g.setIndex(this.indices);
    g.scale(0.001, 0.001, 0.001);
    g.computeVertexNormals();
    const mesh = new T.Mesh(g, new T.MeshStandardMaterial({ vertexColors: true, roughness }));
    mesh.name = name;
    mesh.castShadow = mesh.receiveShadow = true;
    return mesh;
  }
}

// 손목 원점. +x 엄지 쪽, +y 손끝, +z 손바닥. 좌우 반전은 손 좌표계가 담당한다.
export function fieldGlove() {
  const p = new Parts();
  const hide = 0x84431f, welting = 0xd49354, lace = 0x42220f;
  p.oval([1, 78, 1], [85, 93, 38], hide);
  // 손등에 손가락별 가죽 덧댐과 두 줄의 파이핑을 연결한다.
  for (const x of [-54,-24,6,36]) {
    const z = -37 + x*x*0.003;
    p.oval([x,107,z+6],[21,67,13],0x74371d,-x*0.003);
    for (const side of [-1,1]) {
      p.cord([[x+11*side,53,z-1],[x+13*side,105,z-6],[x*1.2+10*side,150,z]],1.6,welting);
    }
  }
  p.oval([0, 124, 2], [70, 59, 36], hide);
  p.oval([2, 83, 29], [66, 72, 13], 0x783b20);
  // 손가락별 길이, 벌어짐, 두께와 바깥쪽 웰팅
  const fingers: [number, number, number, number][] = [
    [-81, 204, 24, 0.29], [-48, 232, 23, 0.17], [-12, 246, 23, 0.06],
    [25, 240, 25, -0.08], [108, 172, 32, -0.48],
  ];
  const tips: Point[] = [];
  for (const [x, y, width, tilt] of fingers) {
    const length = y * 0.34;
    const cx = x + Math.sin(tilt) * length;
    const cy = y - Math.cos(tilt) * length;
    const dz = Math.abs(x) * 0.25;
    p.oval([cx, cy, 12 + dz], [width, length, 34], hide, tilt);
    p.oval([x, y - 21, 30 + dz], [width - 2, 24, 29], hide, tilt);
    p.cord([[cx + Math.sin(tilt)*40, cy - 40, dz - 15], [cx, cy, dz - 22],
      [x, y - 22, dz + 1], [x, y - 1, dz + 24]], 2.1, welting);
    p.cord([[cx,cy,dz-22],[x,y-32,dz-9],[x,y-14,dz+1]], 4.5, lace);
    p.cord([[cx,cy,dz-26],[x,y-32,dz-13],[x,y-14,dz-3]], 1.6, welting);
    tips.push([x, y - 16, dz + 16]);
    p.cord([[x - 9, y - 14, dz + 4], [x - 3, y + 1, dz + 24], [x + 8, y - 14, dz + 55]], 3, lace);
  }
  p.cord(tips.slice(0, 4), 4, lace, 14);
  // 엄지와 검지 사이의 H형 웹과 교차 끈
  for (const t of [0, 1]) {
    p.cord([[23, 143 + t * 66, 28], [61, 132 + t * 56, 47], [96, 110 + t * 46, 53]], 10, hide);
    p.cord([[24, 146 + t * 66, 36], [62, 135 + t * 56, 56], [96, 113 + t * 46, 61]], 2, welting);
  }
  p.cord([[59, 125, 46], [60, 155, 46], [63, 197, 46]], 12, hide);
  for (let i = 0; i < 4; i++) {
    const y = 134 + i * 14;
    p.cord([[50, y, 52], [60, y + 5, 59], [72, y + 11, 50]], 2.5, lace, 4);
  }
  // 엄지 바깥쪽 테두리
  p.cord([[52,35,-19],[76,78,-13],[104,135,11],[111,165,37]],4,lace);
  p.oval([0, 15, -10], [64, 32, 40], 0x6f341b);
  for (const y of [3, 29]) p.cord([[-57,y,-27],[0,y,-50],[57,y,-27]], 2.5, welting);
  p.oval([0, 16, -49], [24, 13, 3], navy);
  p.cord([[-12,13,-52], [0,21,-53], [12,13,-52]], 2, thread);
  return p.mesh("field_glove", 0.68);
}

// 머리 뼈를 기준으로 기존 챙과 크라운을 유지하고 투구·타격별 부품을 교체한다.
export function headwear(helmet: boolean) {
  const p = new Parts();
  if (helmet) {
    // 기존 크라운을 공용으로 쓰고 양쪽 귀와 후두부만 감싼다.
    p.oval([0, 54, -57], [76, 48, 54], navy);
    for (const s of [-1,1]) {
      p.oval([78*s, 35, -4], [18, 69, 53], navy);
      p.oval([90*s, 20, -8], [9, 26, 24], edge);
      p.oval([96*s, 20, -8], [4, 18, 16], 0x080f19);
      p.cord([[84*s,4,33],[87*s,-24,14],[83*s,-27,-26],[74*s,5,-66]], 3, edge);
      for (let i = 0; i < 3; i++) {
        const z = -38 + 27*i;
        p.oval([(77-0.003*z*z)*s, 110, z], [4, 10, 5], 0x090f1a, s*0.24);
      }
      p.cord([[82*s, 40, 35],[83*s, 70, 32],[79*s, 91, 19]], 3, edge);
      p.oval([91*s, 58, -21], [4,5,5], 0x8494a4);
    }
  } else {
    p.oval([0, 179, -1], [9, 4, 9], navy);
    for (const s of [-1,1]) {
      p.cord([[s*68,63,67],[s*65,126,70],[s*43,166,45],[0,178,1]], 1.4, edge, 16);
      p.oval([s*36,148,91],[4,4,3],edge);
    }
  }
  // 자수 형태의 C 심볼과 안쪽 다이아몬드
  p.cord([[12,130,115],[-3,135,116],[-15,123,119],[-12,108,120],[0,103,121],[13,109,120]], 3.4, thread, 20);
  p.cord([[2,125,121],[8,119,122],[2,113,122],[-4,119,122],[2,125,121]], 1.8, red);
  return p.mesh(helmet ? "batting_helmet" : "cap_stitching", helmet ? 0.29 : 0.76);
}

// 기존 GLB의 평평한 신발끈 위에 굽은 끈과 매듭을 더한다.
export function cleatLaces() {
  const p = new Parts();
  const rows = [[39, 15], [57, 4], [76, -3], [96, 1], [116, -5], [136, -14]];
  for (let i = 1; i < rows.length; i++) {
    const [z0,y0] = rows[i-1], [z1,y1] = rows[i];
    for (const side of [-1,1]) {
      p.cord([[6+side*21,y0-6,z0],[6,(y0+y1)/2+side*1.6,(z0+z1)/2],[6-side*21,y1-6,z1]], 2, 0xd4dae3, 4);
    }
  }
  for (const s of [-1,1]) {
    p.cord([[6,17,43],[6+23*s,19,39],[6+26*s,16,47],[6,17,43],[6+24*s,6,68]], 2, thread, 12);
  }
  return p.mesh("cleat_laces", 0.86);
}
