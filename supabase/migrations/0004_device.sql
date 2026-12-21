-- 장비 CSV 가져오기 보강(적용 전 초안. 아직 운영 DB에 실행하지 않음)
-- 근거: docs/DEVICE_FORMATS.md 10절 "앱 저장 칸에서 생기는 빈틈"
-- 1) 장비 이름 칸 없음 → device
-- 2) 중복 방지 키 없음 → external_id + 본인 · 장비 · 외부 번호 유일 제약
-- 앱 쪽 현재 상태: device · externalId는 기기(IndexedDB)에만 저장하고 toRow로 보내지 않음(lib/session.ts).
-- 이 파일을 적용한 뒤 toRow에 device · external_id를 넣는 변경을 함께 해야 함

alter table video_sessions
  -- 장비 이름(lib/devices/import.ts DeviceId와 같은 값)
  add column device text check (device in ('trackman', 'yakkertech', 'rapsodo-pitching', 'blast')),
  -- 장비가 준 고유 번호(TrackMan PitchUID, Yakkertech PitchUUID, Rapsodo Unique ID). 없으면 앱이 만든 조합 키(날짜 · 시각 · 순번, Blast는 스윙 값 지문 = 기기 externalId)
  add column external_id text check (char_length(external_id) <= 100);

-- 장비 값은 장비 기록에만
alter table video_sessions
  add constraint video_sessions_device_fields check (
    source = 'device' or (device is null and external_id is null)
  );

-- 같은 사람이 같은 장비 기록을 두 번 올리지 않게
-- 지금(0004 적용 전): 기록 id = v5(이 기기 설치 고유값 + 장비 + 동작 + 장비 고유 키, lib/devices/install.ts)
--   → 같은 기기 재가져오기는 같은 id(upsert), 다른 기기 · 다른 익명 계정과는 기본 키가 겹치지 않음(42501로 동기화가 멈추지 않게)
--   → 같은 계정의 다른 기기에서 같은 파일을 올리면 id가 달라 두 번 저장됨. 이 제약이 그 중복을 막을 자리
-- 대조 자료: 앱이 기기 전용 SessionRecord.externalId에 장비 고유 키 원문을 이미 보관함(toRow로는 아직 안 보냄)
--   적용 때 toRow에 external_id = externalId를 넣음. 이미 올라간 행의 external_id 채우기 방법은 적용 때 결정(기기 externalId와 id로 대조 가능)
create unique index video_sessions_device_external_uq
  on video_sessions (owner_id, device, motion_type, external_id)
  where device is not null and external_id is not null;
