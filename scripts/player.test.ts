import test from "node:test";
import assert from "node:assert/strict";
import * as T from "three";
import { comparisonOptions, matchFrames, syncEvents } from "../lib/poseComparison.ts";
import { cleatLaces, fieldGlove, headwear } from "../lib/playerGear.ts";
import { fitRatio, poseSurface, prepareSurface } from "../lib/playerShape.ts";

test("선수별 비율은 중앙값 기반으로 제한하며 결측 시 표준 모델을 유지한다", () => {
  assert.equal(fitRatio([0,NaN,1], 1,1,0.1), 0);
  assert.equal(fitRatio([1,1,1,100], 1,1,0.1), 0);
  assert.equal(fitRatio([2,2,2], 1,1,0.09), 0.09);
  assert.equal(fitRatio([0.1,0.1,0.1], 1,1,0.09), -0.09);
});

test("왼쪽 무릎이 굽혀져도 반대쪽 무릎과 허리 위치는 고정된다", () => {
  const geometry = new T.BufferGeometry();
  geometry.setAttribute("position", new T.Float32BufferAttribute([0.15,-0.314,0.1, -0.15,-0.314,0.1, 0,0.15,0.1],3));
  geometry.setAttribute("normal", new T.Float32BufferAttribute([0,0,1, 0,0,1, 0,0,1],3));
  const mesh = new T.SkinnedMesh(geometry);
  const surface = prepareSurface(mesh, "pants")!;
  const raw = geometry.getAttribute("position");
  const flex = {arm:{l:0,r:0}, reach:{l:0,r:0}, leg:{l:1,r:0}};
  poseSurface(surface,{chest:0,hips:0,trunk:0},flex);
  const delta = (i:number) => T.Mesh.prototype.getVertexPosition.call(mesh,i,new T.Vector3()).z - raw.getZ(i);
  assert.ok(delta(0) > 0.005);
  assert.equal(delta(1),0);
  assert.ok(Math.abs(delta(2)) < 1e-6);
  flex.leg.l = 0;
  poseSurface(surface,{chest:0,hips:0,trunk:0},flex);
  assert.equal(delta(0),0);
});

test("모든 장비가 유효한 인덱스, 노멀, 색을 가진 단일 메시다", () => {
  for (const item of [headwear(true),headwear(false),cleatLaces(),fieldGlove()]) {
    const geo = item.geometry;
    const {position,normal,color} = geo.attributes;
    assert.equal(color.count,position.count);
    assert.equal(normal.count,position.count);
    for (const attr of [position,normal,color]) assert.ok(attr.array.every(Number.isFinite));
    assert.ok(geo.index!.array.every(i => i < position.count));
    assert.ok(geo.index!.count > 0);
    assert.ok(!Array.isArray(item.material));
  }
});

test("이벤트 동기화는 서로 다른 샘플링 주기와 시간 범위를 처리한다", () => {
  assert.deepEqual(syncEvents("pitch"), ["ball_release","foot_contact"]);
  assert.deepEqual(syncEvents("swing"), ["contact","front_foot_contact"]);
  const a = Float32Array.of(-20,-10,0,10,20);
  const b = Float32Array.of(10,15,20,25,30);
  assert.deepEqual([...matchFrames(a,b,20)],[-1,0,2,4,-1]);
  assert.deepEqual([...matchFrames(a,b,NaN)],[-1,-1,-1,-1,-1]);
});

test("비교 후보는 같은 동작과 방향, 다른 선수 한 명당 가장 가까운 속도 한 기록", () => {
  const base = {id:"a",motion:"pitch" as const,hand:"R" as const,athlete:"one",mph:90,level:null,force:true,frames:1};
  const rows = [base,{...base,id:"b"}, {...base,id:"c",athlete:"two",mph:82},
    {...base,id:"d",athlete:"two",mph:91}, {...base,id:"e",athlete:"three",hand:"L" as const},
    {...base,id:"f",athlete:"four",motion:"swing" as const}];
  assert.deepEqual(comparisonOptions(rows,base).map(r=>r.id),["d"]);
  assert.deepEqual(comparisonOptions(rows,{...base,hand:null}),[]);
});
