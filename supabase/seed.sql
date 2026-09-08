-- Dados fictícios apenas para avaliação visual do produto.
-- Roda depois das migrations: cria works + editions (não depende de usuário autenticado).

insert into works (id, title, primary_author, description) values
  ('00000000-0000-0000-0000-000000000001', 'O Nome da Rosa', 'Umberto Eco', 'Um mosteiro medieval, uma série de mortes misteriosas e um frade que investiga.'),
  ('00000000-0000-0000-0000-000000000002', 'A Vegetariana', 'Han Kang', 'Uma mulher decide parar de comer carne e sua vida desmorona ao redor disso.'),
  ('00000000-0000-0000-0000-000000000003', 'Torto Arado', 'Itamar Vieira Junior', 'Duas irmãs no sertão da Bahia e os segredos de sua família.'),
  ('00000000-0000-0000-0000-000000000004', 'A Montanha Mágica', 'Thomas Mann', 'Um jovem visita um sanatório nos Alpes suíços e acaba ficando por sete anos.'),
  ('00000000-0000-0000-0000-000000000005', 'Ensaio sobre a Cegueira', 'José Saramago', 'Uma epidemia de cegueira branca se espalha por uma cidade sem nome.')
on conflict (id) do nothing;

insert into editions (id, work_id, isbn, title, author, publisher, published_date, cover_url, page_count, source) values
  ('00000000-0000-0000-0000-000000000101', '00000000-0000-0000-0000-000000000001', '9788501063904', 'O Nome da Rosa', 'Umberto Eco', 'Record', '2019', null, 574, 'manual'),
  ('00000000-0000-0000-0000-000000000102', '00000000-0000-0000-0000-000000000002', '9788543813810', 'A Vegetariana', 'Han Kang', 'Todavia', '2018', null, 176, 'manual'),
  ('00000000-0000-0000-0000-000000000103', '00000000-0000-0000-0000-000000000003', '9788594541868', 'Torto Arado', 'Itamar Vieira Junior', 'Todavia', '2019', null, 296, 'manual'),
  ('00000000-0000-0000-0000-000000000104', '00000000-0000-0000-0000-000000000004', '9788535914608', 'A Montanha Mágica', 'Thomas Mann', 'Companhia das Letras', '2016', null, 936, 'manual'),
  ('00000000-0000-0000-0000-000000000105', '00000000-0000-0000-0000-000000000005', '9788535902466', 'Ensaio sobre a Cegueira', 'José Saramago', 'Companhia das Letras', '1995', null, 310, 'manual')
on conflict (id) do nothing;
