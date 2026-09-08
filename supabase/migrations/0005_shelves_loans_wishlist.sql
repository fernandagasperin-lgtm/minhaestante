-- Item 4: estantes personalizadas
create table if not exists public.shelves (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  name text not null,
  icon text not null default '📚',
  created_at timestamptz not null default now()
);

alter table public.user_books
  add column if not exists shelf_id uuid references public.shelves(id) on delete set null;

-- Item 5: lista de desejos com prioridade e link de compra
alter table public.user_books
  add column if not exists wish_priority smallint check (wish_priority between 1 and 3), -- 1=alta 2=média 3=baixa
  add column if not exists buy_url text;

-- Item 6: controle de empréstimos
alter table public.user_books
  add column if not exists loan_to text,
  add column if not exists loan_due_date date,
  add column if not exists loan_returned_at timestamptz;

-- RLS para shelves
alter table public.shelves enable row level security;

create policy "shelves: owner access" on public.shelves
  for all using (auth.uid() = user_id);
