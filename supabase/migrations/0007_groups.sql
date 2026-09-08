-- Grupos de leitura
create table if not exists public.reading_groups (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  description text,
  owner_id uuid not null references public.profiles(id) on delete cascade,
  goal_days_per_week smallint not null default 3, -- meta: 1/2/3/4/5/6/7
  invite_code text unique not null default upper(substring(gen_random_uuid()::text, 1, 8)),
  created_at timestamptz not null default now()
);

create table if not exists public.group_members (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.reading_groups(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  joined_at timestamptz not null default now(),
  unique(group_id, user_id)
);

-- Item 10: reações
create table if not exists public.group_reactions (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.reading_groups(id) on delete cascade,
  progress_entry_id uuid references public.reading_progress_entries(id) on delete cascade,
  from_user_id uuid not null references public.profiles(id) on delete cascade,
  emoji text not null check (emoji in ('👏', '❤️', '📚')),
  created_at timestamptz not null default now(),
  unique(progress_entry_id, from_user_id, emoji)
);

alter table public.reading_groups enable row level security;
alter table public.group_members enable row level security;
alter table public.group_reactions enable row level security;

create policy "groups: member read" on public.reading_groups
  for select using (
    exists (select 1 from public.group_members gm where gm.group_id = id and gm.user_id = auth.uid())
    or owner_id = auth.uid()
  );
create policy "groups: owner manage" on public.reading_groups
  for all using (owner_id = auth.uid());

create policy "members: member read" on public.group_members
  for select using (
    exists (select 1 from public.group_members gm2 where gm2.group_id = group_id and gm2.user_id = auth.uid())
  );
create policy "members: self manage" on public.group_members
  for all using (user_id = auth.uid());

create policy "reactions: member access" on public.group_reactions
  for all using (
    exists (select 1 from public.group_members gm where gm.group_id = group_id and gm.user_id = auth.uid())
  );
