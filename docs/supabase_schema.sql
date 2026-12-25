-- StarCraft Infinity — Section 5: Supabase PostgreSQL Schema & Row-Level Security
-- Run this SQL once in Supabase Dashboard -> SQL Editor when enabling online cloud saves.

create table if not exists public.profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default '',
  email text not null default '',
  avatar_url text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.campaign_states (
  user_id text not null,
  scenario_id text not null,
  world_state_json jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, scenario_id)
);

create table if not exists public.campaign_choices (
  user_id text not null,
  scenario_id text not null,
  choices_json jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, scenario_id)
);

create table if not exists public.campaign_chronicles (
  user_id text not null,
  scenario_id text not null,
  chronicle_json jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, scenario_id)
);

-- Indexes for fast scenario listing per user
create index if not exists idx_campaign_states_user on public.campaign_states(user_id);
create index if not exists idx_campaign_choices_user on public.campaign_choices(user_id);
create index if not exists idx_campaign_chronicles_user on public.campaign_chronicles(user_id);

-- Enable Row-Level Security (RLS)
-- Note: Server backend uses SUPABASE_SERVICE_ROLE_KEY (bypasses RLS safely after verifying JWT).
-- Direct anon client access is restricted strictly to the authenticated user's own rows.
alter table public.profiles enable row level security;
alter table public.campaign_states enable row level security;
alter table public.campaign_choices enable row level security;
alter table public.campaign_chronicles enable row level security;

create policy "Users can view own profile" on public.profiles
  for select using (auth.uid() = user_id);
create policy "Users can update own profile" on public.profiles
  for all using (auth.uid() = user_id);

create policy "Users own campaign_states" on public.campaign_states
  for all using (auth.uid()::text = user_id);
create policy "Users own campaign_choices" on public.campaign_choices
  for all using (auth.uid()::text = user_id);
create policy "Users own campaign_chronicles" on public.campaign_chronicles
  for all using (auth.uid()::text = user_id);

-- ============================================================================
-- AI 사용량 (T004, 2026-12) — 이 구역만 따로 실행해도 됩니다. 여러 번 실행해도 안전합니다.
-- 서버 AI 일일 한도를 서버 재시작·여러 인스턴스와 상관없이 정확히 세기 위한 표와 함수.
-- T163: 날짜는 한국 시간 기준. 계정의 하루 미션('mission:u:<ID>' 가져감, 'mission_back:u:<ID>' 돌려줌),
-- 전황 분석('turnplan:u:<ID>'), 미리보기('preview:u:<ID>'), 서버 하루 비용('cost:mission' 등 종류별 호출 수)을 셉니다.
-- 서버만 secret key로 접근합니다 (RLS 켜고 정책 없음 = 브라우저에서는 읽기·쓰기 불가).
-- ============================================================================
create table if not exists public.ai_usage (
  day date not null,
  usage_key text not null,          -- 'mission:u:<사용자ID>' | 'preview:u:<사용자ID>' | 'cost:mission' 등
  count integer not null default 0,
  updated_at timestamptz not null default now(),
  primary key (day, usage_key)
);

alter table public.ai_usage enable row level security;

-- 여러 키를 한 번에 1씩 올리고 새 값을 돌려줌 (동시에 요청이 와도 정확히 셈)
create or replace function public.increment_ai_usage(p_day date, p_keys text[])
returns table (usage_key text, count integer)
language sql
security definer
set search_path = public
as $$
  insert into public.ai_usage as u (day, usage_key, count)
  select p_day, k, 1 from unnest(p_keys) as k
  on conflict (day, usage_key) do update set count = u.count + 1, updated_at = now()
  returning u.usage_key, u.count;
$$;

-- 오늘 사용량 조회
create or replace function public.get_ai_usage(p_day date, p_keys text[])
returns table (usage_key text, count integer)
language sql
stable
security definer
set search_path = public
as $$
  select u.usage_key, u.count from public.ai_usage u
  where u.day = p_day and u.usage_key = any(p_keys);
$$;

revoke all on function public.increment_ai_usage(date, text[]) from public, anon, authenticated;
revoke all on function public.get_ai_usage(date, text[]) from public, anon, authenticated;
grant execute on function public.increment_ai_usage(date, text[]) to service_role;
grant execute on function public.get_ai_usage(date, text[]) to service_role;

-- 오래된 기록 정리가 필요하면 (선택): delete from public.ai_usage where day < current_date - 30;

