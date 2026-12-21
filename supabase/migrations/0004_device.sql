-- 장비 CSV 가져오기 보강(적용 전 초안. 아직 운영 DB에 실행하지 않음)
-- 근거: docs/DEVICE_FORMATS.md 10절 "앱 저장 칸에서 생기는 빈틈"
-- 1) 장비 이름 칸 없음 → device
-- 2) 중복 방지 키 없음 → external_id + 본인 · 장비 · 외부 번호 유일 제약
-- 앱 쪽 현재 상태: device는 기기(IndexedDB)에만 저장하고 toRow로 보내지 않음(lib/session.ts).
-- 이 파일을 적용한 뒤 toRow에 device · external_id를 넣는 변경을 함께 해야 함

alter table video_sessions
  -- 장비 이름(lib/devices/import.ts DeviceId와 같은 값)
  add column device text check (device in ('trackman', 'yakkertech', 'rapsodo-pitching', 'blast')),
  -- 장비가 준 고유 번호(TrackMan PitchUID, Yakkertech PitchUUID, Rapsodo Unique ID). 없으면 null
  add column external_id text check (char_length(external_id) <= 100);

-- 장비 값은 장비 기록에만
alter table video_sessions
  add constraint video_sessions_device_fields check (
    source = 'device' or (device is null and external_id is null)
  );

-- 같은 사람이 같은 장비 기록을 두 번 올리지 않게. 지금은 기록 id(결정적 UUID)가 이 역할을 함
-- id 방식은 다른 사람이 같은 파일을 올리면 기본 키가 겹침 → 이 제약으로 옮긴 뒤 id는 기기마다 새로 만들어도 됨
create unique index video_sessions_device_external_uq
  on video_sessions (owner_id, device, motion_type, external_id)
  where device is not null and external_id is not null;
