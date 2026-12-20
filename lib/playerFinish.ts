// 기본 자세의 위치를 사용해 옷의 무늬가 관절 움직임을 따라가게 한다.
// 열지도에서는 유니폼 인쇄를 지우고 얼굴의 고유 색만 남긴다.
const jersey = /* glsl */ `
  vec3 ink = vec3(0.009, 0.023, 0.060);
  vec3 stitch = vec3(0.55, 0.052, 0.029);
  float aa = max(0.00035, length(fwidth(vRest.xy)) * 0.56);
  float xx = abs(vRest.x);
  float line = abs(mod(xx, 0.021) - 0.0105);
  float stripe = 1.0 - smoothstep(0.0005-aa, 0.0005+aa, line);
  float fade = 1.0 - smoothstep(0.0015, 0.005, aa);
  float frontBack = smoothstep(0.065,0.122,abs(vRest.z-0.025));
  float sleeve = smoothstep(0.187,0.244,xx);
  bcOrig = mix(bcOrig, ink, 0.38 * stripe * fade * max(frontBack,sleeve));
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
    bcOrig *= 1.0 - 0.29*exp(-dot(socket,socket)) - 0.15*shade;
    bcOrig *= mix(vec3(1.0),vec3(1.07,0.83,0.79),exp(-dot(cheek,cheek)));
    bcOrig *= mix(vec3(1.0),vec3(0.79,0.49,0.48),1.0-smoothstep(0.56,1.15,length(mouth)));
  }`;

export function surfaceFinish(material: string) {
  if (material === "mat_jersey") return jersey;
  if (material === "mat_skin") return skin;
  return "";
}
