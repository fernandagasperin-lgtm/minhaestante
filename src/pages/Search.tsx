import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { rpc, STATUS_LABEL, type BookInput, type CatalogHit, type Person, type Status } from '../lib/api';
import { cleanIsbn, displayCover, displayTitle, hasGoogle, lookupIsbn, searchExternal } from '../lib/books';
import { Cover, ErrorNote, FollowButton, Loading, PersonRow } from '../components/ui';

function useDebounced<T>(value: T, ms: number) {
  const [v, setV] = useState(value);
  useEffect(() => { const t = setTimeout(() => setV(value), ms); return () => clearTimeout(t); }, [value, ms]);
  return v;
}

type Match = { work_id: string; friends: number; my_status: Status | null } | null;

function BookRow({ title, authors, cover, friends, status, onClick }: {
  title: string; authors: string; cover: string | null; friends: number; status: Status | null; onClick: () => void;
}) {
  return (
    <button className="row book-row" onClick={onClick}>
      <Cover title={title} authors={authors} url={cover} size="sm" />
      <span className="row-text">
        <strong>{title}</strong>
        <small>{authors}</small>
        <span className="chips">
          {friends > 0 && <span className="chip accent">{friends === 1 ? '1 amigo' : `${friends} amigos`}</span>}
          {status && <span className="chip">{STATUS_LABEL[status]}</span>}
        </span>
      </span>
    </button>
  );
}

function Books({ q }: { q: string }) {
  const navigate = useNavigate();
  const term = useDebounced(q.trim(), 350);
  const isbn = cleanIsbn(term);
  const [askedOutside, setAskedOutside] = useState('');

  // 1º: sempre o catálogo local.
  const local = useQuery({
    queryKey: ['catalog', term], enabled: term.length >= 2,
    queryFn: () => rpc<CatalogHit[]>('search_catalog', { p_q: term }),
  });
  // 2º: fontes externas — sozinhas só quando o catálogo não achou nada; senão, a pedido.
  const wantOutside = term.length >= 3 && local.isSuccess && (local.data.length === 0 || askedOutside === term);
  const outside = useQuery({
    queryKey: ['external', term], enabled: wantOutside, staleTime: 3_600_000,
    queryFn: async () => {
      const books = isbn ? [await lookupIsbn(isbn)].filter((b): b is BookInput => !!b) : await searchExternal(term);
      const matches = books.length
        ? await rpc<Match[]>('match_catalog', { p_items: books.map((b) => ({ ol_work_key: b.ol_work_key, isbn13: b.isbn13, google_volume_id: b.google_volume_id })) })
        : [];
      const known = new Set(local.data?.map((w) => w.id));
      return books.map((book, i) => ({ book, match: matches[i] })).filter((x) => !x.match || !known.has(x.match.work_id));
    },
  });

  if (term.length < 2) {
    return (
      <div className="pad stack">
        <p className="muted">Procure por título, autor ou ISBN.</p>
        <Link to="/escanear" className="btn">Ler código de barras</Link>
        <Link to="/importar" className="btn">Importar vários livros</Link>
      </div>
    );
  }
  const manual = () => navigate('/livro', { state: { book: { title: isbn ? '' : term, authors: '', isbn13: isbn, source: 'manual' } satisfies BookInput, manual: true } });

  return (
    <>
      {local.isLoading && <Loading />}
      <ErrorNote error={local.error} />
      {local.data?.map((w) => (
        <BookRow key={w.id} title={w.title} authors={w.authors} cover={w.cover_url} friends={w.friends} status={w.my_status}
          onClick={() => navigate(`/obra/${w.id}`)} />
      ))}

      {outside.isFetching && <p className="muted center pad">Procurando em outras fontes…</p>}
      {outside.data && outside.data.length > 0 && (
        <>
          {local.data && local.data.length > 0 && <h3 className="section">Mais resultados</h3>}
          {outside.data.map(({ book, match }, i) => (
            <BookRow key={i} title={displayTitle(book)} authors={book.authors} cover={displayCover(book)}
              friends={match?.friends ?? 0} status={match?.my_status ?? null}
              onClick={() => (match ? navigate(`/obra/${match.work_id}`) : navigate('/livro', { state: { book } }))} />
          ))}
          <p className="credit">
            Dados de{' '}
            {[...new Set(outside.data.map((x) => x.book.source))].join(', ')}
            {outside.data.some((x) => x.book.source === 'Google Books') && ' · powered by Google'}
          </p>
        </>
      )}
      {outside.isError && <p className="muted center pad">As fontes externas não responderam agora. Você pode cadastrar o livro manualmente.</p>}

      <div className="pad stack">
        {local.isSuccess && local.data.length > 0 && askedOutside !== term && !outside.data && (
          <button className="btn" onClick={() => setAskedOutside(term)}>Não é nenhum desses? Procurar mais</button>
        )}
        {local.isSuccess && (!wantOutside || outside.isFetched) && (
          <button className="btn" onClick={manual}>Cadastrar manualmente</button>
        )}
        {!hasGoogle && outside.isFetched && outside.data?.length === 0 && (
          <p className="muted center">Nada encontrado. Cadastre o livro você mesmo — leva poucos segundos.</p>
        )}
      </div>
    </>
  );
}

function People({ q }: { q: string }) {
  const term = useDebounced(q.trim(), 350);
  const people = useQuery({
    queryKey: ['people', term], enabled: term.length >= 2,
    queryFn: () => rpc<Person[]>('search_people', { p_q: term }),
  });
  if (term.length < 2) return <p className="muted pad">Procure pelo nome ou pelo @usuário de quem você conhece.</p>;
  return (
    <>
      {people.isLoading && <Loading />}
      <ErrorNote error={people.error} />
      {people.data?.length === 0 && <p className="muted center pad">Ninguém encontrado com esse nome.</p>}
      {people.data?.map((p) => <PersonRow key={p.id} person={p}><FollowButton person={p} /></PersonRow>)}
    </>
  );
}

export default function Search() {
  const [params, setParams] = useSearchParams();
  const tab = params.get('aba') === 'pessoas' ? 'pessoas' : 'livros';
  const q = params.get('q') ?? '';
  const set = (next: { q?: string; aba?: string }) => {
    const p = new URLSearchParams(params);
    if (next.q !== undefined) next.q ? p.set('q', next.q) : p.delete('q');
    if (next.aba !== undefined) next.aba === 'pessoas' ? p.set('aba', 'pessoas') : p.delete('aba');
    setParams(p, { replace: true });
  };
  return (
    <>
      <div className="searchbar">
        <input type="search" value={q} onChange={(e) => set({ q: e.target.value })} autoFocus
          placeholder={tab === 'livros' ? 'Título, autor ou ISBN' : 'Nome ou @usuário'} aria-label="Buscar" />
        <div className="seg">
          <button className={tab === 'livros' ? 'on' : ''} onClick={() => set({ aba: 'livros' })}>Livros</button>
          <button className={tab === 'pessoas' ? 'on' : ''} onClick={() => set({ aba: 'pessoas' })}>Pessoas</button>
        </div>
      </div>
      {tab === 'livros' ? <Books q={q} /> : <People q={q} />}
    </>
  );
}
