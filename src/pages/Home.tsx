import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { rpc, STATUS_VERB, type Entry, type FeedItem } from '../lib/api';
import { useMe } from '../lib/auth';
import { Avatar, Avatars, Cover, ErrorNote, firstName, Icon, InviteButton, Loading, Mark, namesOf, Slots, timeAgo } from '../components/ui';

const MINE = { read: 'Você também leu', reading: 'Você está lendo', want: 'Está na sua lista' };

export default function Home() {
  const me = useMe();
  const feed = useQuery({ queryKey: ['feed'], queryFn: () => rpc<FeedItem[]>('feed') });
  const items = feed.data ?? [];
  const quiet = feed.isSuccess && items.length === 0;
  // Só para escolher o convite certo quando ainda não há atividade.
  const library = useQuery({ queryKey: ['library', 'me'], queryFn: () => rpc<Entry[]>('library'), enabled: quiet });
  const hasBooks = (library.data?.length ?? 0) > 0;

  // Quem está lendo agora: uma pessoa, um livro.
  const now = items.filter((i) => i.status === 'reading').filter((i, n, all) => all.findIndex((x) => x.person.id === i.person.id) === n);
  // Um cartão por livro: quem registrou por último abre o cartão, os demais aparecem logo abaixo da capa.
  const posts: { first: FeedItem; others: FeedItem[] }[] = [];
  for (const item of items) {
    const post = posts.find((p) => p.first.work.id === item.work.id);
    if (!post) posts.push({ first: item, others: [] });
    else if (item.person.id !== post.first.person.id && !post.others.some((o) => o.person.id === item.person.id)) post.others.push(item);
  }

  return (
    <>
      {me.pending_requests > 0 && (
        <Link to="/conexoes" className="banner">
          {me.pending_requests === 1 ? '1 pessoa quer' : `${me.pending_requests} pessoas querem`} seguir você
          <span>Ver</span>
        </Link>
      )}
      {feed.isLoading && <Loading />}
      <ErrorNote error={feed.error} />

      {quiet && (
        <>
          <div className="head" style={{ paddingBottom: 0 }}>
            <div>
              <span className="label">Olá, {firstName(me)}</span>
              <h1 className="h1" style={{ marginTop: 12 }}>{hasBooks ? 'Agora, chame alguém.' : 'Comece por um livro.'}</h1>
            </div>
          </div>
          {!hasBooks && <Slots />}
          <div className="chips" style={{ marginTop: hasBooks ? 26 : 0 }}>
            {hasBooks ? (
              <>
                <InviteButton className="btn primary" />
                <Link to="/buscar?aba=pessoas" className="btn"><Icon name="users" />Encontrar amigos</Link>
                <Link to="/buscar" className="btn line"><Icon name="plus" />Adicionar um livro</Link>
              </>
            ) : (
              <>
                <Link to="/buscar" className="btn primary"><Icon name="search" />Buscar um livro</Link>
                <Link to="/importar" className="btn"><Icon name="upload" />Trazer vários</Link>
                <Link to="/buscar?aba=pessoas" className="btn line"><Icon name="users" />Encontrar amigos</Link>
              </>
            )}
          </div>
          <p className="muted" style={{ marginTop: 40, maxWidth: '40ch' }}>O que seus amigos lerem aparece aqui.</p>
        </>
      )}

      {now.length > 0 && (
        <>
          <div className="head" style={{ paddingBottom: 10 }}><span className="label">Lendo agora</span></div>
          <div className="now">
            {now.map((i) => (
              <Link key={i.person.id} className="duo" to={`/obra/${i.work.id}`}>
                <span className="who">
                  <Avatar person={i.person} />
                  <Cover title={i.work.title} url={i.work.cover_url} />
                </span>
                <p>{firstName(i.person)}<span>{i.work.title}</span></p>
              </Link>
            ))}
          </div>
        </>
      )}

      {posts.length > 0 && (
        <>
          <div className="head" style={{ paddingTop: now.length ? 8 : 26 }}><h1 className="h1">Entre seus amigos</h1></div>
          <div className="wall">
            {posts.map(({ first, others }) => {
              const read = others.filter((o) => o.status === 'read').map((o) => o.person);
              const rest = others.filter((o) => o.status !== 'read').map((o) => o.person);
              return (
                <article key={first.work.id} className="post">
                  <Link className="by" to={`/u/${first.person.username}`}>
                    <Avatar person={first.person} />
                    <span>
                      <b>{firstName(first.person)}</b>{' '}
                      <span className={`verb ${first.status ?? ''}`}>{first.status ? STATUS_VERB[first.status] : 'tem'}</span>
                    </span>
                    {first.status === 'read' && <Mark state="read" />}
                    <time>{timeAgo(first.at)}</time>
                  </Link>
                  <Link to={`/obra/${first.work.id}`}>
                    <Cover title={first.work.title} authors={first.work.authors} url={first.work.cover_url} />
                    <span className="t">{first.work.title}<span>{first.work.authors}</span></span>
                  </Link>
                  {read.length > 0 && (
                    <div className="also"><Avatars people={read} size={20} /><span>{namesOf(read)} também {read.length > 1 ? 'leram' : 'leu'}</span></div>
                  )}
                  {read.length === 0 && rest.length > 0 && (
                    <div className="also"><Avatars people={rest} size={20} /><span>{namesOf(rest)} também {rest.length > 1 ? 'têm' : 'tem'} na estante</span></div>
                  )}
                  {first.my_status && <p className="mine">{MINE[first.my_status]}</p>}
                </article>
              );
            })}
          </div>
        </>
      )}
    </>
  );
}
