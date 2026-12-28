import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { rpc, STATUS_VERB, type FeedItem } from '../lib/api';
import { useMe } from '../lib/auth';
import { Avatar, Cover, Empty, ErrorNote, Loading, timeAgo } from '../components/ui';

export default function Home() {
  const me = useMe();
  const feed = useQuery({ queryKey: ['feed'], queryFn: () => rpc<FeedItem[]>('feed') });

  return (
    <>
      <header className="header">
        <h1 className="brand">Estante</h1>
        <div className="header-action">
          <Link to="/conversas" className="btn small">
            Conversas{me.unread_messages > 0 && <b className="count">{me.unread_messages}</b>}
          </Link>
        </div>
      </header>

      {me.pending_requests > 0 && (
        <Link to="/conexoes" className="banner">
          {me.pending_requests === 1 ? '1 pessoa quer' : `${me.pending_requests} pessoas querem`} seguir você
          <span>Ver</span>
        </Link>
      )}

      {feed.isLoading && <Loading />}
      <ErrorNote error={feed.error} />
      {feed.data?.length === 0 && (
        <Empty title="Seu início ainda está em silêncio">
          <p>Aqui aparece o que as pessoas que você segue estão lendo.</p>
          <div className="stack">
            <Link to="/buscar?aba=pessoas" className="btn primary">Encontrar amigos</Link>
            <Link to="/buscar" className="btn">Adicionar um livro</Link>
          </div>
        </Empty>
      )}

      <div className="feed">
        {feed.data?.map((item) => (
          <article key={item.person.id + item.work.id} className="feed-item">
            <Link to={`/obra/${item.work.id}`} className="feed-cover">
              <Cover title={item.work.title} authors={item.work.authors} url={item.work.cover_url} />
            </Link>
            <div className="feed-body">
              <Link to={`/u/${item.person.username}`} className="feed-person">
                <Avatar person={item.person} size={28} />
                <span><strong>{item.person.display_name}</strong> {item.status ? STATUS_VERB[item.status] : 'tem'}</span>
              </Link>
              <Link to={`/obra/${item.work.id}`} className="feed-title">
                <h2>{item.work.title}</h2>
                <p>{item.work.authors}</p>
              </Link>
              <small className="muted">
                {timeAgo(item.at)}
                {item.my_status === 'read' && ' · você também leu'}
                {item.my_status === 'reading' && ' · você está lendo'}
                {item.my_status === 'want' && ' · está na sua lista'}
              </small>
            </div>
          </article>
        ))}
      </div>
    </>
  );
}
