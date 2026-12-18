-- Baseball Chain 초기 스키마
-- 종목(투구/타격)에 공통으로 씁니다. trials.motion_type으로 구분합니다.

create table athletes (
  id text primary key,                 -- 'obp-{OBP user id}'
  source text not null default 'obp',
  level text,
  height_in real,
  mass_lbs real,
  best_trial_id text,
  trial_count int not null default 0
);

create table trials (
  id text primary key,                 -- '{pitch|swing}-{OBP session id}'
  athlete_id text not null references athletes(id),
  motion_type text not null check (motion_type in ('pitch', 'swing')),
  handedness text,                     -- 투구: 던지는 손, 타격: 타석 방향 (L/R)
  result_mph real,                     -- 구속 또는 타구 속도
  events jsonb not null default '{}',  -- 기준 이벤트 0ms 상대시간 (ms)
  has_force boolean not null default false,
  has_energy boolean not null default false,
  quality_status text not null default 'ok' check (quality_status in ('ok', 'partial')),
  file_path text not null,             -- Storage 객체 경로 ({motion_type}/{id}), 버킷 trials
  frame_count int not null,
  sample_hz real not null default 360
);
create index trials_athlete_idx on trials (athlete_id);

create table metric_defs (
  code text primary key,
  motion_type text not null check (motion_type in ('pitch', 'swing')),
  name_ko text not null,
  unit text not null,
  evidence text not null check (evidence in ('measured', 'computed', 'estimated')),
  player_text_neg text,
  player_text_pos text,
  focus_event text,
  focus_parts text[] not null default '{}',
  version int not null default 1
);

create table trial_metrics (
  trial_id text not null references trials(id) on delete cascade,
  metric_code text not null references metric_defs(code),
  value real,
  primary key (trial_id, metric_code)
);

create table athlete_metric_stats (
  athlete_id text not null references athletes(id),
  metric_code text not null references metric_defs(code),
  mean real,
  sd real,
  primary key (athlete_id, metric_code)
);

create table notes (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null default auth.uid() references auth.users(id),
  trial_a text not null references trials(id),
  trial_b text references trials(id),
  t_ms real not null,
  body_part text,
  content text not null check (char_length(content) between 1 and 2000),
  created_at timestamptz not null default now()
);

create table share_links (
  token text primary key check (char_length(token) >= 22),
  author_id uuid not null default auth.uid() references auth.users(id),
  trial_a text not null references trials(id),
  trial_b text references trials(id),
  created_at timestamptz not null default now()
);

-- RLS: 공개 데이터는 읽기만, 메모와 공유 링크는 작성자만 씁니다.
alter table athletes enable row level security;
alter table trials enable row level security;
alter table metric_defs enable row level security;
alter table trial_metrics enable row level security;
alter table athlete_metric_stats enable row level security;
alter table notes enable row level security;
alter table share_links enable row level security;

create policy "public read" on athletes for select using (true);
create policy "public read" on trials for select using (true);
create policy "public read" on metric_defs for select using (true);
create policy "public read" on trial_metrics for select using (true);
create policy "public read" on athlete_metric_stats for select using (true);

create policy "author read" on notes for select using (author_id = auth.uid());
create policy "author insert" on notes for insert with check (author_id = auth.uid());
create policy "author update" on notes for update using (author_id = auth.uid());
create policy "author delete" on notes for delete using (author_id = auth.uid());

create policy "author read" on share_links for select using (author_id = auth.uid());
create policy "author insert" on share_links for insert with check (author_id = auth.uid());
create policy "author delete" on share_links for delete using (author_id = auth.uid());

-- 공유 화면: 토큰을 아는 사람만 해당 비교의 메모를 읽습니다.
create function get_shared_notes(p_token text)
returns setof notes
language sql
security definer
set search_path = public
stable
as $$
  select n.*
  from share_links s
  join notes n
    on n.author_id = s.author_id
   and n.trial_a = s.trial_a
   and n.trial_b is not distinct from s.trial_b
  where s.token = p_token
  order by n.t_ms;
$$;
revoke all on function get_shared_notes(text) from public;
grant execute on function get_shared_notes(text) to anon, authenticated;

-- Storage: 공개 읽기 버킷 (파일 업로드는 service_role 스크립트만)
insert into storage.buckets (id, name, public) values ('trials', 'trials', true)
on conflict (id) do nothing;
