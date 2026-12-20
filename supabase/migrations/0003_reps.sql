-- video_sessions를 "동작 1회" 기록 표로 넓힘
-- 1행 = 스윙 1번 또는 투구 1번. 출처는 영상 분석, 손 기록(존 탭), 측정 장비 CSV 중 하나
-- 영상 없이 기록한 동작도 약점·강점 지도에 쓰기 위함(지도는 코스 50스윙부터 표시)

alter table video_sessions
  add column source text not null default 'video' check (source in ('video', 'manual', 'device')),
  -- 한 번 촬영(또는 한 번 연습)에서 나온 동작 묶음과 그 안 순서
  add column capture_id uuid,
  add column rep_index int check (rep_index between 0 and 9999),
  -- 투수가 노린 코스(zone과 같은 칸 체계). 실제 코스(zone)와 비교해 빗나감 지도에 씀
  add column intended_zone text check (intended_zone ~ '^(in-[1-9]|out)$'),
  -- 장비 값(선택). 홈플레이트 통과 위치, 포수 시점 m(+ = 포수 기준 오른쪽), 높이는 지면 기준 m
  add column plate_x real check (plate_x between -1.5 and 1.5),
  add column plate_z real check (plate_z between -0.5 and 2.5),
  add column launch_angle_deg real check (launch_angle_deg between -90 and 90);

-- 영상 분석 값은 영상 기록에만 필수
alter table video_sessions
  alter column real_hz drop not null,
  alter column metrics drop not null,
  alter column algo_version drop not null,
  alter column pose_model drop not null,
  -- 기본값 'mediapipe-full'이 손 기록에 잘못 붙지 않게 제거
  alter column pose_model drop default;

alter table video_sessions
  add constraint video_sessions_video_fields check (
    source <> 'video'
    or (real_hz is not null and metrics is not null and algo_version is not null and pose_model is not null)
  );

create index video_sessions_capture_idx on video_sessions (owner_id, capture_id) where capture_id is not null;
