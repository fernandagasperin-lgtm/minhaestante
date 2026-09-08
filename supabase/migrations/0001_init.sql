-- Estante: schema inicial (MVP + tabelas de Fase 2 já modeladas)
-- Convenções: uuid pk default gen_random_uuid(), timestamps em timestamptz, RLS habilitado em tudo.
--
-- Todas as policies são escopadas `to authenticated`: não há nenhuma tela pública/anônima
-- no MVP, então não faz sentido expor nenhuma linha ao role `anon`.
--
-- Ordem de dependências (objetos referenciados antes de referenciar):
--   profiles → works → editions → friendships → user_books → reading_progress_entries
--   → reading_sessions → reading_days → reviews → loans
--
-- CORREÇÃO v2: friendships movida para ANTES de user_books e reviews, pois ambas
-- possuem policies com subquery `exists (select 1 from friendships ...)`.
-- Postgres valida nomes de tabelas em `CREATE POLICY` no momento da criação,
-- então referências antecipadas causam ERROR: 42P01.

create extension if not exists "pgcrypto";

-- =========================================================
-- PROFILES
-- =========================================================
create table profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  username text unique not null,
  display_name text not null,
  avatar_url text,
  library_privacy text not null default 'private' check (library_privacy in ('private', 'friends', 'public')),
  history_privacy text not null default 'private' check (history_privacy in ('private', 'friends', 'public')),
  loan_availability_privacy text not null default 'private' check (loan_availability_privacy in ('private', 'friends', 'public')),
  created_at timestamptz not null default now()
);

alter table profiles enable row level security;

create policy "profiles are viewable by authenticated users"
  on profiles for select to authenticated using (true);

create policy "users can update own profile"
  on profiles for update to authenticated using (auth.uid() = id) with check (auth.uid() = id);

create policy "users can insert own profile"
  on profiles for insert to authenticated with check (auth.uid() = id);

-- =========================================================
-- WORKS  (obra conceitual, ex: "Dom Casmurro")
-- =========================================================
create table works (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  primary_author text not null,
  description text,
  created_at timestamptz not null default now()
);

alter table works enable row level security;

create policy "works are readable by authenticated users"
  on works for select to authenticated using (true);

create policy "authenticated users can add works"
  on works for insert to authenticated with check (true);

-- =========================================================
-- EDITIONS  (edição física de uma obra)
-- =========================================================
create table editions (
  id uuid primary key default gen_random_uuid(),
  work_id uuid not null references works (id) on delete cascade,
  isbn text unique,
  title text not null,
  author text not null,
  publisher text,
  published_date text,
  cover_url text,
  page_count integer,
  source text not null default 'manual' check (source in ('google_books', 'open_library', 'manual')),
  source_id text,
  created_at timestamptz not null default now()
);

create index editions_work_id_idx on editions (work_id);
create index editions_isbn_idx on editions (isbn);
create index editions_title_author_idx on editions (lower(title), lower(author));

alter table editions enable row level security;

create policy "editions are readable by authenticated users"
  on editions for select to authenticated using (true);

create policy "authenticated users can add editions"
  on editions for insert to authenticated with check (true);

-- =========================================================
-- FRIENDSHIPS  (Fase 2 — relação bilateral)
-- DEVE vir ANTES de user_books e reviews, pois ambas têm policies
-- com `exists (select 1 from friendships ...)`.
-- user_id_a < user_id_b sempre, para evitar linhas duplicadas.
-- =========================================================
create table friendships (
  id uuid primary key default gen_random_uuid(),
  user_id_a uuid not null references profiles (id) on delete cascade,
  user_id_b uuid not null references profiles (id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted')),
  requested_by uuid not null references profiles (id),
  created_at timestamptz not null default now(),
  check (user_id_a < user_id_b),
  unique (user_id_a, user_id_b)
);

alter table friendships enable row level security;
create policy "users see/manage their own friendships"
  on friendships for all to authenticated using (auth.uid() = user_id_a or auth.uid() = user_id_b)
  with check (auth.uid() = user_id_a or auth.uid() = user_id_b);

-- =========================================================
-- USER_BOOKS  (relação usuário <-> edição)
-- status: reading list state | ownership: physical possession — independentes.
-- =========================================================
create table user_books (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles (id) on delete cascade,
  edition_id uuid not null references editions (id) on delete cascade,
  status text not null default 'want_to_read' check (status in ('want_to_read', 'reading', 'read')),
  ownership text not null default 'not_owned' check (ownership in ('owned', 'borrowed', 'loaned', 'not_owned')),
  current_page integer not null default 0 check (current_page >= 0),
  started_at timestamptz,
  finished_at timestamptz,
  last_read_at timestamptz,
  created_at timestamptz not null default now(),
  unique (user_id, edition_id)
);

create index user_books_user_id_idx on user_books (user_id);
create index user_books_status_idx on user_books (user_id, status);

alter table user_books enable row level security;

create policy "users manage their own user_books"
  on user_books for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- friendships já existe aqui — esta policy não vai falhar.
create policy "friends/public can view per privacy setting"
  on user_books for select to authenticated using (
    auth.uid() = user_id
    or exists (
      select 1 from profiles p
      where p.id = user_books.user_id
        and (
          p.library_privacy = 'public'
          or (p.library_privacy = 'friends' and exists (
            select 1 from friendships f
            where f.status = 'accepted'
              and ((f.user_id_a = auth.uid() and f.user_id_b = user_books.user_id)
                or (f.user_id_b = auth.uid() and f.user_id_a = user_books.user_id))
          ))
        )
    )
  );

-- =========================================================
-- READING_PROGRESS_ENTRIES  (histórico append-only de avanço de página)
-- O cliente nunca escreve aqui diretamente — sempre via RPC log_reading_progress.
-- =========================================================
create table reading_progress_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles (id) on delete cascade,
  user_book_id uuid not null references user_books (id) on delete cascade,
  previous_page integer not null check (previous_page >= 0),
  new_page integer not null check (new_page >= 0),
  pages_read integer generated always as (greatest(new_page - previous_page, 0)) stored,
  source text not null default 'manual' check (source in ('manual', 'session', 'log_only')),
  created_at timestamptz not null default now()
);

create index reading_progress_user_book_idx on reading_progress_entries (user_book_id, created_at desc);

alter table reading_progress_entries enable row level security;
create policy "users manage their own progress entries"
  on reading_progress_entries for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- =========================================================
-- READING_SESSIONS  (opcional, com ou sem cronômetro)
-- =========================================================
create table reading_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles (id) on delete cascade,
  user_book_id uuid not null references user_books (id) on delete cascade,
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  start_page integer,
  end_page integer,
  created_at timestamptz not null default now()
);

alter table reading_sessions enable row level security;
create policy "users manage their own sessions"
  on reading_sessions for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- =========================================================
-- READING_DAYS  (base do hábito: 1 linha por dia com leitura)
-- =========================================================
create table reading_days (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles (id) on delete cascade,
  day date not null,
  created_at timestamptz not null default now(),
  unique (user_id, day)
);

alter table reading_days enable row level security;
create policy "users manage their own reading days"
  on reading_days for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- =========================================================
-- REVIEWS
-- =========================================================
create table reviews (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles (id) on delete cascade,
  user_book_id uuid not null references user_books (id) on delete cascade,
  opinion text not null check (opinion in ('loved', 'liked', 'ok', 'disliked')),
  note text,
  visibility text not null default 'private' check (visibility in ('private', 'friends', 'public')),
  created_at timestamptz not null default now(),
  unique (user_book_id)
);

alter table reviews enable row level security;

create policy "users manage their own reviews"
  on reviews for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- friendships já existe aqui — esta policy não vai falhar.
create policy "reviews visible per visibility setting"
  on reviews for select to authenticated using (
    auth.uid() = user_id
    or visibility = 'public'
    or (visibility = 'friends' and exists (
      select 1 from friendships f
      where f.status = 'accepted'
        and ((f.user_id_a = auth.uid() and f.user_id_b = reviews.user_id)
          or (f.user_id_b = auth.uid() and f.user_id_a = reviews.user_id))
    ))
  );

-- =========================================================
-- LOANS  (Fase 2 — empréstimo de um user_book)
-- =========================================================
create table loans (
  id uuid primary key default gen_random_uuid(),
  user_book_id uuid not null references user_books (id) on delete cascade,
  lender_id uuid not null references profiles (id) on delete cascade,
  borrower_id uuid references profiles (id),
  borrower_name text,
  loaned_at date not null default current_date,
  expected_return_at date,
  returned_at date,
  note text,
  created_at timestamptz not null default now(),
  check (borrower_id is not null or borrower_name is not null)
);

alter table loans enable row level security;
create policy "lender manages their loans"
  on loans for all to authenticated using (auth.uid() = lender_id) with check (auth.uid() = lender_id);
create policy "borrower can view loans made to them"
  on loans for select to authenticated using (auth.uid() = borrower_id);
