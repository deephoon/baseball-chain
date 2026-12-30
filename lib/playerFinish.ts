// 기본 자세의 위치를 사용해 옷의 무늬가 관절 움직임을 따라가게 한다.
// 히트맵에서는 유니폼 인쇄를 지우고 얼굴의 고유 색만 남긴다.
const jersey = /* glsl */ `
  vec3 ink = vec3(0.87, 0.92, 0.99);
  vec3 stitch = vec3(0.55, 0.052, 0.029);
  float aa = max(0.00035, length(fwidth(vRest.xy)) * 0.56);
  float xx = abs(vRest.x);
  float line = abs(mod(xx, 0.021) - 0.0105);
  float stripe = 1.0 - smoothstep(0.0005-aa, 0.0005+aa, line);
  float fade = 1.0 - smoothstep(0.0015, 0.005, aa);
  float frontBack = smoothstep(0.065,0.122,abs(vRest.z-0.025));
  float sleeve = smoothstep(0.187,0.244,xx);
  bcOrig = mix(bcOrig, ink, 0.025 * stripe * fade * max(frontBack,sleeve));
  // 양쪽 상완 축을 따라 소매단을 감싸고 축소 시 경계를 부드럽게 한다.
  float cuff = dot(vec2(xx-0.186,0.561-vRest.y),vec2(0.658,0.753));
  float edgeAA = max(0.0003, fwidth(cuff)*0.55);
  float trim = sleeve*(1.0-smoothstep(0.005,0.016,edgeAA));
  bcOrig = mix(bcOrig, ink, trim*(1.0-smoothstep(0.003-edgeAA,0.003+edgeAA,abs(cuff-0.135))));
  bcOrig = mix(bcOrig, stitch, trim*(1.0-smoothstep(0.002-edgeAA,0.002+edgeAA,abs(cuff-0.145))));
  if (vRest.z > 0.08) {
    float placket = abs(xx-0.017);
    bcOrig = mix(bcOrig, stitch, 1.0-smoothstep(0.001-aa, 0.001+aa, placket));
    vec2 q = vRest.xy - vec2(0.094,0.471);
    float ring = abs(length(q)-0.034);
    float opening = smoothstep(0.0,aa,q.x*0.63-abs(q.y));
    float crest = (1.0-opening)*(1.0-smoothstep(0.007-aa,0.007+aa,ring));
    bcOrig = mix(bcOrig, ink, crest);
    bcOrig = mix(bcOrig, stitch, 1.0-smoothstep(0.015-aa,0.015+aa,abs(q.x)+abs(q.y)));
  }
  // 장식용 등번호 07. 선수 식별 정보와 무관하다.
  if (vRest.z < -0.045 && xx < 0.14) {
    float diamond = xx+abs(vRest.y-0.554);
    bcOrig = mix(bcOrig, ink, 1.0-smoothstep(0.016-aa,0.016+aa,diamond));
    bcOrig = mix(bcOrig, stitch, 1.0-smoothstep(0.011-aa,0.011+aa,diamond));
    vec2 q = vec2(-vRest.x, vRest.y-0.432);
    vec2 b = abs(q+vec2(0.058,0.0))-vec2(0.019,0.050);
    float zero = abs(length(max(b,vec2(0.0)))+min(max(b.x,b.y),0.0)-0.020)-0.013;
    float bar = max(abs(q.x-0.059)-0.047, abs(q.y-0.070)-0.013);
    float stem = max(abs(q.x-0.060-0.40*q.y)-0.014,abs(q.y+0.007)-0.076);
    float number = min(zero,min(bar,stem));
    bcOrig = mix(bcOrig, stitch, 1.0-smoothstep(0.004-aa,0.004+aa,number));
    bcOrig = mix(bcOrig, ink, 1.0-smoothstep(-aa,aa,number));
  }`;

const skin = /* glsl */ `
  if (vRest.y > 0.68 && vRest.z > 0.086) {
    float x = abs(vRest.x);
    float y = vRest.y;
    vec2 cheek = vec2((x-0.043)/0.024, (y-0.765)/0.023);
    vec2 socket = vec2((x-0.031)/0.021, (y-0.801)/0.013);
    vec2 mouth = vec2(x/0.025, (y-0.730 + x*0.06)/0.009);
    float shade = (1.0-smoothstep(0.695,0.738,y)) * smoothstep(0.104,0.139,vRest.z);
    float jaw = (1.0-smoothstep(0.727,0.759,y)) * smoothstep(0.019,0.052,x);
    bcOrig *= 1.0 - 0.32*exp(-dot(socket,socket));
    bcOrig *= mix(vec3(1.0),vec3(0.68,0.75,0.82),max(shade,jaw));
    bcOrig *= mix(vec3(1.0),vec3(1.07,0.83,0.79),exp(-dot(cheek,cheek)));
    bcOrig *= mix(vec3(1.0),vec3(0.79,0.49,0.48),1.0-smoothstep(0.56,1.15,length(mouth)));
  }`;

export function surfaceFinish(material: string) {
  if (material === "mat_jersey") return jersey;
  if (material === "mat_skin") return skin;
  return "";
}
