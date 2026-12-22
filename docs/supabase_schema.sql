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
