-- Adiciona sort_order em user_books para permitir reordenar a fila "quero ler"
alter table public.user_books
  add column if not exists sort_order integer not null default 0;

create index if not exists user_books_sort_order_idx
  on public.user_books (user_id, sort_order);
