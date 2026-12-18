-- 폰 영상 진단 기록
-- 영상은 저장하지 않습니다. 영상에서 추정한 지표와 사용자가 입력한 결과값(구속, 타구 속도)만 저장합니다.
-- 사용자 구분: Supabase 익명 로그인(auth.uid())을 씁니다. 기기마다 익명 계정이 하나 생깁니다.
-- 나중에 정식 로그인으로 바꾸면 같은 owner_id를 이어서 쓸 수 있습니다(익명 계정 → 정식 계정 연결).

create table video_sessions (
  id uuid primary key,                                   -- 브라우저에서 만든 UUID(기기 기록과 같은 값)
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  recorded_on date not null default current_date,       -- 촬영한 날(사용자 입력)
  label text check (char_length(label) <= 40),           -- 선수 이름이나 별칭(선택)
  motion_type text not null check (motion_type in ('pitch', 'swing')),
  handedness text not null check (handedness in ('L', 'R')),
  swing_kind text check (swing_kind in ('ball', 'tee', 'empty')), -- 실제 타격, 티 배팅, 빈 스윙
  -- 영상 정보와 계산 조건
  real_hz real not null check (real_hz > 0 and real_hz <= 2000),
  file_fps real check (file_fps > 0 and file_fps <= 1000),
  frame_count int check (frame_count between 1 and 5000),
  detect_rate real check (detect_rate between 0 and 1),
  pose_model text not null default 'mediapipe-full'
    check (pose_model ~ '^mediapipe-(lite|full)(\+motionbert-full)?$'),     -- 3D 보정을 켜면 +motionbert-full
  algo_version text not null check (char_length(algo_version) <= 20),
  -- 영상에서 추정한 지표(순서, 타이밍 ms, 각도 deg). 모두 "추정"입니다.
  metrics jsonb not null check (pg_column_size(metrics) < 8000),
  -- 사용자가 잰 결과값(선택). 단위는 km/h로 통일합니다.
  pitch_speed_kmh real check (pitch_speed_kmh between 30 and 180),
  exit_velo_kmh real check (exit_velo_kmh between 20 and 220),
  bat_speed_kmh real check (bat_speed_kmh between 20 and 180),
  -- 투구 상황과 결과(선택). "기록 기반 약점 지도" 실험에 씁니다. 타격 기록만 채웁니다.
  setting text check (setting in ('machine', 'live', 'game')),            -- 배팅 머신, 라이브, 경기
  zone text check (zone ~ '^(in-[1-9]|out)$'),                             -- 3×3 존 칸(타자 기준: 행 = 높/중/낮, 열 = 몸쪽/가운데/바깥쪽, 1 = 높은 몸쪽, 9 = 낮은 바깥쪽) 또는 존 밖
  pitch_type text check (pitch_type in ('fastball', 'breaking', 'offspeed', 'unknown')),
  swing_result text check (swing_result in ('take', 'whiff', 'foul', 'in_play')),
  contact_quality text check (contact_quality in ('weak', 'medium', 'hard')), -- 타구일 때만
  outcome_source text check (outcome_source in ('radar', 'app', 'sensor', 'other')),
  note text check (char_length(note) <= 500)
);
create index video_sessions_owner_idx on video_sessions (owner_id, recorded_on desc);

alter table video_sessions enable row level security;

-- 본인 기록만 읽고 씁니다. 익명 계정도 본인 기록은 씁니다.
create policy "owner read" on video_sessions for select to authenticated using (owner_id = auth.uid());
create policy "owner insert" on video_sessions for insert to authenticated with check (owner_id = auth.uid());
create policy "owner update" on video_sessions for update to authenticated using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create policy "owner delete" on video_sessions for delete to authenticated using (owner_id = auth.uid());
