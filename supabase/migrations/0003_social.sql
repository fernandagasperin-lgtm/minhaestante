-- Estante 2 — Etapa 3: feed e conversas sobre um livro
--
-- O feed não tem tabela própria: é a própria biblioteca das pessoas que sigo,
-- ordenada pela última mudança (feed_at).
--
-- Pedir opinião abre uma conversa entre duas pessoas SOBRE UMA OBRA.
-- Não é um chat genérico: toda conversa nasce de um livro que o amigo tem.

create table public.conversations (
  id uuid primary key default gen_random_uuid(),
  work_id uuid not null references public.works (id) on delete restrict,
  asker_id uuid not null references public.profiles (id) on delete cascade,
  friend_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  last_at timestamptz not null default now(),
  unique (work_id, asker_id, friend_id),
  check (asker_id <> friend_id)
);
create index conversations_asker_idx on public.conversations (asker_id, last_at desc);
create index conversations_friend_idx on public.conversations (friend_id, last_at desc);

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  sender_id uuid not null references public.profiles (id) on delete cascade,
  body text not null check (char_length(body) between 1 and 2000),
  created_at timestamptz not null default now(),
  read_at timestamptz
);
create index messages_conversation_idx on public.messages (conversation_id, created_at);

alter table public.conversations enable row level security;
alter table public.messages enable row level security;
revoke all on public.conversations, public.messages from anon, authenticated;

-- Atividade recente das pessoas que sigo (e que me deixam ver).
create or replace function public.feed(p_before timestamptz default null, p_limit int default 30) returns jsonb
language plpgsql stable security definer set search_path = public, app as $$
declare v uuid := app.uid();
begin
  return (
    select coalesce(jsonb_agg(item order by feed_at desc), '[]'::jsonb) from (
      select le.feed_at, jsonb_build_object(
        'person', app.person(p), 'work', app.work_card(w, e, app.lang(v)),
        'status', le.status, 'owned', le.owned, 'finished_on', le.finished_on, 'at', le.feed_at,
        'my_status', (select status from library_entries m where m.user_id = v and m.work_id = le.work_id)) as item
      from follows f
      join profiles p on p.id = f.followee_id and p.visibility <> 'private'
      join library_entries le on le.user_id = p.id and not le.private and le.feed_at is not null
      join works w on w.id = le.work_id
      left join editions e on e.id = le.edition_id
      where f.follower_id = v and f.status = 'accepted'
        and (p_before is null or le.feed_at < p_before)
      order by le.feed_at desc
      limit least(greatest(p_limit, 1), 100)) s);
end $$;

-- Pede opinião a um amigo sobre uma obra que ele tem. Reaproveita a conversa se já existir.
create or replace function public.ask_friend(p_work uuid, p_to uuid, p_body text) returns uuid
language plpgsql security definer set search_path = public, app as $$
declare v uuid := app.uid(); w uuid := app.live_work(p_work); c uuid;
begin
  if not app.can_ask(v, p_to) then raise exception 'not_allowed'; end if;
  if not exists (select 1 from library_entries
      where user_id = p_to and work_id = w and not private) then
    raise exception 'not_allowed';
  end if;
  insert into conversations (work_id, asker_id, friend_id) values (w, v, p_to)
  on conflict (work_id, asker_id, friend_id) do update set last_at = now()
  returning id into c;
  insert into messages (conversation_id, sender_id, body) values (c, v, btrim(p_body));
  return c;
end $$;

create or replace function public.send_message(p_conversation uuid, p_body text) returns void
language plpgsql security definer set search_path = public, app as $$
declare v uuid := app.uid();
begin
  update conversations set last_at = now()
  where id = p_conversation and v in (asker_id, friend_id);
  if not found then raise exception 'not_allowed'; end if;
  insert into messages (conversation_id, sender_id, body) values (p_conversation, v, btrim(p_body));
end $$;

create or replace function public.list_conversations() returns jsonb
language plpgsql stable security definer set search_path = public, app as $$
declare v uuid := app.uid();
begin
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
        'id', c.id, 'work', app.work_card(w, null, app.lang(v)), 'person', app.person(p), 'i_asked', c.asker_id = v,
        'last_at', c.last_at,
        'last_body', (select left(m.body, 140) from messages m where m.conversation_id = c.id order by m.created_at desc limit 1),
        'unread', (select count(*) from messages m where m.conversation_id = c.id and m.sender_id <> v and m.read_at is null))
      order by c.last_at desc), '[]'::jsonb)
    from conversations c
    join works w on w.id = c.work_id
    join profiles p on p.id = case when c.asker_id = v then c.friend_id else c.asker_id end
    where v in (c.asker_id, c.friend_id));
end $$;

-- Abre uma conversa e marca como lidas as mensagens recebidas.
create or replace function public.open_conversation(p_id uuid) returns jsonb
language plpgsql security definer set search_path = public, app as $$
declare v uuid := app.uid(); c conversations;
begin
  select * into c from conversations where id = p_id and v in (asker_id, friend_id);
  if c.id is null then raise exception 'not_allowed'; end if;
  update messages set read_at = now()
  where conversation_id = c.id and sender_id <> v and read_at is null;
  return jsonb_build_object(
    'id', c.id,
    'work', (select app.work_card(w, null, app.lang(v)) from works w where w.id = c.work_id),
    'person', (select app.person(p) from profiles p
      where p.id = case when c.asker_id = v then c.friend_id else c.asker_id end),
    'messages', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', m.id, 'mine', m.sender_id = v, 'body', m.body, 'at', m.created_at) order by m.created_at), '[]'::jsonb)
      from messages m where m.conversation_id = c.id));
end $$;

-- me() passa a informar também as mensagens não lidas.
create or replace function public.me() returns jsonb
language plpgsql stable security definer set search_path = public, app as $$
declare v uuid := app.uid(); r jsonb;
begin
  select (to_jsonb(p) - 'search_text') || jsonb_build_object(
    'pending_requests', (select count(*) from follows f where f.followee_id = v and f.status = 'pending'),
    'unread_messages', (select count(*) from messages m join conversations c on c.id = m.conversation_id
      where v in (c.asker_id, c.friend_id) and m.sender_id <> v and m.read_at is null))
  into r from profiles p where p.id = v;
  return r;
end $$;

revoke execute on all functions in schema public from public, anon;
grant execute on all functions in schema public to authenticated;
