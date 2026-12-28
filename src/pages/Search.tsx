import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { rpc, type BookInput, type CatalogHit, type Person, type Status, type WorkPage } from '../lib/api';
import { cleanIsbn, displayCover, displayTitle, hasGoogle, lookupIsbn, searchExternal } from '../lib/books';
import { Avatars, Cover, ErrorNote, FollowButton, Icon, Loading, Mark, namesOf, PersonRow, SHORT_LABEL, useMedia } from '../components/ui';

function useDebounced<T>(value: T, ms: number) {
  const [v, setV] = useState(value);
  useEffect(() => { const t = setTimeout(() => setV(value), ms); return () => clearTimeout(t); }, [value, ms]);
  return v;
}

type Match = { work_id: string; friends: number; my_status: Status | null } | null;

/**
 * Quem, entre os amigos, tem o livro — separando quem leu de quem está lendo, quer ler ou só possui.
 * Usa a mesma consulta da página do livro, então respeita as mesmas regras de privacidade.
 */
function FriendLines({ workId, count }: { workId: string; count: number }) {
  const page = useQuery({ queryKey: ['work', workId], queryFn: () => rpc<WorkPage>('get_work', { p_work: workId }) });
  const friends = page.data?.friends;
  if (!friends) return <div className="soc minor"><span>{count === 1 ? '1 amigo' : `${count} amigos`}</span></div>;
  const read = friends.filter((f) => f.status === 'read');
  const reading = friends.filter((f) => f.status === 'reading');
  const want = friends.filter((f) => f.status === 'want');
  const own = friends.filter((f) => !f.status && f.owned);
  return (
    <>
      {read.length > 0 && <div className="soc"><Avatars people={read} size={22} /><span><b>{namesOf(read)}</b> {read.length > 1 ? 'leram' : 'leu'}</span></div>}
      {reading.length > 0 && <div className="soc minor"><Mark state="reading" /><span>{namesOf(reading)} {reading.length > 1 ? 'estão lendo' : 'está lendo'}</span></div>}
      {want.length > 0 && <div className="soc minor"><Mark state="want" /><span>{namesOf(want)} {want.length > 1 ? 'querem ler' : 'quer ler'}</span></div>}
      {own.length > 0 && <div className="soc minor"><Mark state="own" /><span>{namesOf(own)} {own.length > 1 ? 'têm o livro' : 'tem o livro'}</span></div>}
    </>
  );
}

function BookTile({ title, authors, cover, friends, status, workId, onClick }: {
  title: string; authors: string; cover: string | null; friends: number; status: Status | null; workId?: string; onClick: () => void;
}) {
  return (
    <button className="it tile" onClick={onClick}>
      <Cover title={title} authors={authors} url={cover} />
      <span className="meta"><b>{title}</b><span>{authors}</span></span>
      {friends > 0 && workId && <FriendLines workId={workId} count={friends} />}
      {status && <div className="soc you"><span>Você: {SHORT_LABEL[status].toLowerCase()}</span></div>}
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
      <div className="chips">
        <Link to="/escanear" className="btn"><Icon name="barcode" />Ler código de barras</Link>
        <Link to="/importar" className="btn"><Icon name="upload" />Importar vários livros</Link>
      </div>
    );
  }
  const manual = () => navigate('/livro', { state: { book: { title: isbn ? '' : term, authors: '', isbn13: isbn, source: 'manual' } satisfies BookInput, manual: true } });
  const canAskMore = local.isSuccess && local.data.length > 0 && askedOutside !== term && !outside.data;
  const canManual = local.isSuccess && (!wantOutside || outside.isFetched);

  return (
    <>
      {local.isLoading && <Loading />}
      <ErrorNote error={local.error} />
      {local.data && local.data.length > 0 && (
        <div className="grid start">
          {local.data.map((w) => (
            <BookTile key={w.id} title={w.title} authors={w.authors} cover={w.cover_url} friends={w.friends} status={w.my_status} workId={w.id}
              onClick={() => navigate(`/obra/${w.id}`)} />
          ))}
        </div>
      )}

      {outside.isFetching && <p className="muted pad" role="status">Procurando em outras fontes…</p>}
      {outside.data && outside.data.length > 0 && (
        <>
          {local.data && local.data.length > 0 && <h3 className="section sub-head">Mais resultados</h3>}
          <div className="grid start">
            {outside.data.map(({ book, match }, i) => (
              <BookTile key={i} title={displayTitle(book)} authors={book.authors} cover={displayCover(book)}
                friends={match?.friends ?? 0} status={match?.my_status ?? null} workId={match?.work_id}
                onClick={() => (match ? navigate(`/obra/${match.work_id}`) : navigate('/livro', { state: { book } }))} />
            ))}
          </div>
          <p className="credit">
            Dados de{' '}
            {[...new Set(outside.data.map((x) => x.book.source))].join(', ')}
            {outside.data.some((x) => x.book.source === 'Google Books') && ' · powered by Google'}
          </p>
        </>
      )}
      {outside.isError && <p className="muted pad">As fontes externas não responderam agora. Você pode cadastrar o livro manualmente.</p>}
      {!hasGoogle && outside.isFetched && outside.data?.length === 0 && (
        <p className="muted pad">Nada encontrado. Cadastre o livro você mesmo — leva poucos segundos.</p>
      )}

      {(canAskMore || canManual) && (
        <div className="outside">
          <span>{canAskMore ? 'Não é nenhum desses?' : 'Não achou o livro?'}</span>
          {canAskMore && <button className="btn small" onClick={() => setAskedOutside(term)}><Icon name="search" />Procurar mais</button>}
          {canManual && <button className="btn small line" onClick={manual}><Icon name="plus" />Cadastrar manualmente</button>}
        </div>
      )}
    </>
  );
}

function People({ q }: { q: string }) {
  const term = useDebounced(q.trim(), 350);
  const people = useQuery({
    queryKey: ['people', term], enabled: term.length >= 2,
    queryFn: () => rpc<Person[]>('search_people', { p_q: term }),
  });
  if (term.length < 2) return <p className="muted">Procure pelo nome ou pelo @usuário de quem você conhece.</p>;
  return (
    <div className="list">
      {people.isLoading && <Loading />}
      <ErrorNote error={people.error} />
      {people.data?.length === 0 && <p className="muted pad">Ninguém encontrado com esse nome.</p>}
      {people.data?.map((p) => <PersonRow key={p.id} person={p}><FollowButton person={p} /></PersonRow>)}
    </div>
  );
}

export default function Search() {
  const [params, setParams] = useSearchParams();
  const wide = useMedia('(min-width: 721px)');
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
      <div className="head">
        <h1 className="h1">{q.trim() ? <><span className="muted">Busca por</span> “{q.trim()}”</> : tab === 'livros' ? 'Encontre um livro' : 'Encontre pessoas'}</h1>
        <div className="chips">
          <button className={`chip ${tab === 'livros' ? 'on' : ''}`} aria-pressed={tab === 'livros'} onClick={() => set({ aba: 'livros' })}>Livros</button>
          <button className={`chip ${tab === 'pessoas' ? 'on' : ''}`} aria-pressed={tab === 'pessoas'} onClick={() => set({ aba: 'pessoas' })}>Pessoas</button>
        </div>
      </div>
      {/* No computador o campo é o próprio dock; no celular fica aqui em cima, longe do teclado. */}
      {!wide && (
        <div className="searchbar">
          <Icon name="search" />
          <input type="search" value={q} onChange={(e) => set({ q: e.target.value })} autoFocus enterKeyHint="search"
            placeholder={tab === 'livros' ? 'Título, autor ou ISBN' : 'Nome ou @usuário'} aria-label="Buscar" />
        </div>
      )}
      {tab === 'livros' ? <Books q={q} /> : <People q={q} />}
    </>
  );
}
