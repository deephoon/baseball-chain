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
  const leather = 0x713820, binding = 0xa65e32, lace = 0x301b14;
  // 가로 단면을 손목부터 손끝까지 이어 포켓과 막힌 웹을 한 장으로 만든다.
  // u=0 새끼, 4 검지 끝, 5~6 엄지. t=0 손목, 1 글러브 상단.
  const point = (u: number, t: number, side: number, lift = 0): Point => {
    const w = u/3 - 1;
    const width = 49 + 75*Math.sin(t*2.38);
    const thumb = T.MathUtils.smoothstep(u, 3.6, 5.7);
    const ridge = Math.sin(Math.PI*u)**2;
    const seam = T.MathUtils.smoothstep(t, 0.25, 0.85);
    const web = T.MathUtils.smoothstep(u,3.9,4.2)*(1-T.MathUtils.smoothstep(u,4.8,5.1));
    const top = 245 - 6*(u-2.45)**2 - 26*thumb + (5-4*web)*ridge;
    const x = width*w - 12*t + 13*thumb*t;
    const y = -5 + (top+5)*t;
    const bowl = 100*w*w*t + 78*t**3 + 5*t + 32*thumb*t;
    const section = Math.sqrt(Math.max(0,1-w*w));
    const depth = (42 - 27*t**4 + 8*ridge*seam - 18*web*seam)*section;
    const pad = 42*Math.exp(-(((u-4.65)/0.74)**2 + ((t-0.44)/0.24)**2));
    return [x,y,bowl+side*(depth+lift)+(side>0 ? pad*section : 0)];
  };
  const rows = 32, cols = 96;
  const vertices: number[] = [], indices: number[] = [];
  for (let j=0; j<=rows; j++) {
    for (let i=0; i<cols; i++) {
      const a = i*2*Math.PI/cols;
      vertices.push(...point(3-3*Math.cos(a),j/rows,i<cols/2 ? 1 : -1));
      const k = j*cols+i, next = j*cols+(i+1)%cols;
      if (j<rows) indices.push(k,next,k+cols,next,next+cols,k+cols);
      if (j===rows && i>0 && i<cols/2) {
        const other = j*cols+cols-i;
        indices.push(k,next,other);
        indices.push(k,other,i===1 ? j*cols : other+1);
      }
    }
  }
  const shell = new T.BufferGeometry();
  shell.setAttribute("position", new T.Float32BufferAttribute(vertices,3));
  shell.setIndex(indices);
  p.add(shell,leather);
  const path = (fn: (s: number) => Point, r: number, color: number, n=20) =>
    p.cord(Array.from({length:n+1},(_,i)=>fn(i/n)),r,color,n);
  // 다섯 손가락의 솟은 가죽 심과 엄지 쪽 웹의 가죽 띠
  for (const u of [1,2,3,4,5]) {
    path(s=>point(u,0.17+s*0.83,-1),3.6,lace);
    path(s=>point(u,0.17+s*0.83,-1,3),1.65,binding);
  }
  for (const t of [0.48,0.69,0.89]) {
    path(s=>point(4+s,t,-1),6,leather,8);
    path(s=>point(4+s,t,-1,5),1.6,binding,8);
  }
  for (const side of [-1,1]) {
    path(s=>point(6*s,1,side),5,binding,64);
    path(s=>point(6*s,0,side),4.5,binding);
    path(s=>point(6*s,0.16,side),3,lace);
    for (let i=0; i<12; i++) {
      path(s=>point((i+0.10+s*0.8)/2,0.89+0.065*s,side,2),3.4,lace,5);
    }
    for (const u of [0.08,5.92]) path(s=>point(u,s,side),3.8,lace);
  }
  // 포켓을 감싸는 엄지 패드와 교차 매듭
  path(s=>point(4.08+0.57*s,0.19+0.72*s,1),3,binding);
  for (let i=0; i<6; i++) {
    path(s=>point(4.16+s*0.7,0.52+0.07*(i+s),-1,3),2.8,lace,6);
    path(s=>point(4.16+s*0.7,0.52+0.07*(i+1-s),-1,3),2.8,lace,6);
  }
  // 포켓 양옆의 두툼한 가죽 테두리
  for (const u of [0.25,5.68]) {
    path(s=>point(u,0.11+0.79*s,1,-6),15,leather);
    path(s=>point(u,0.11+0.79*s,1,9),2,binding);
  }
  // 손목 패치
  p.oval([0,15,-42],[23,13,3],navy);
  p.cord([[-12,14,-46],[0,22,-46],[12,14,-46]],2,thread);
  return p.mesh("field_glove",0.55);
}

// 목 아래의 둥근 시보리. 기본 자세의 목뼈 원점을 기준으로 앞쪽을 낮춘다.
export function jerseyCollar() {
  const p = new Parts();
  const rim = (r: number, y: number) => Array.from({length:49},(_,i): Point => {
    const a = i*Math.PI/24;
    return [r*Math.sin(a), y-21*Math.cos(a), (r+5)*Math.cos(a)+8];
  });
  p.cord(rim(72,5),12,navy,48);
  p.cord(rim(78,-5),7,navy,48);

  return p.mesh("jersey_collar",0.83);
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
