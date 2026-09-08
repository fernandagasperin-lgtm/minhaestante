-- Item 7: emblemas
create table if not exists public.user_badges (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  badge_id text not null,
  earned_at timestamptz not null default now(),
  unique(user_id, badge_id)
);

alter table public.user_badges enable row level security;
create policy "badges: owner read" on public.user_badges for select using (auth.uid() = user_id);
create policy "badges: owner insert" on public.user_badges for insert with check (auth.uid() = user_id);

-- Item 8: ritmo em dupla
create table if not exists public.reading_pacts (
  id uuid primary key default gen_random_uuid(),
  user_id_a uuid not null references public.profiles(id) on delete cascade,
  user_id_b uuid not null references public.profiles(id) on delete cascade,
  frequency_per_week smallint not null default 3,
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  constraint pact_order check (user_id_a < user_id_b),
  unique(user_id_a, user_id_b)
);

alter table public.reading_pacts enable row level security;
create policy "pacts: members access" on public.reading_pacts
  for all using (auth.uid() = user_id_a or auth.uid() = user_id_b);
