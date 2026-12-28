import { useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  bookForApi, rpc, STATUS_VERB, type BookInput, type CatalogHit, type Entry, type Friend, type Patch, type WorkPage,
} from '../lib/api';
import { cleanIsbn, displayCover, displayTitle } from '../lib/books';
import { Avatar, BookActions, Cover, ErrorNote, formatMonth, Header, Loading } from '../components/ui';

const LANG: Record<string, string> = { por: 'português', pt: 'português', eng: 'inglês', en: 'inglês', spa: 'espanhol', es: 'espanhol', ita: 'italiano', it: 'italiano', fre: 'francês', fr: 'francês', ger: 'alemão', de: 'alemão' };
const lang = (l: string | null) => (l ? LANG[l] ?? l : null);

function friendLine(f: Friend) {
  const parts: string[] = [];
  if (f.status) parts.push(f.status === 'read' && f.finished_on ? `leu em ${formatMonth(f.finished_on)}` : STATUS_VERB[f.status]);
  if (f.owned) parts.push('tem o livro');
  return parts.join(' · ');
}

function FriendRow({ friend, workId }: { friend: Friend; workId: string }) {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [body, setBody] = useState('');
  const ask = useMutation({
    mutationFn: () => rpc<string>('ask_friend', { p_work: workId, p_to: friend.id, p_body: body }),
    onSuccess: (id) => navigate(`/conversas/${id}`),
  });
  return (
    <div className="friend">
      <div className="row">
        <Link to={`/u/${friend.username}`} className="row-main">
          <Avatar person={friend} />
          <span><strong>{friend.display_name}</strong><small>{friendLine(friend)}</small></span>
        </Link>
        {friend.can_ask && !open && <button className="btn small primary" onClick={() => setOpen(true)}>Perguntar</button>}
      </div>
      {open && (
        <form className="ask" onSubmit={(e) => { e.preventDefault(); ask.mutate(); }}>
          <textarea value={body} onChange={(e) => setBody(e.target.value)} autoFocus required maxLength={2000} rows={3}
            placeholder={`O que você quer saber de ${friend.display_name.split(' ')[0]} sobre este livro?`} />
          <ErrorNote error={ask.error} />
          <div className="ask-actions">
            <button type="button" className="btn small" onClick={() => setOpen(false)}>Cancelar</button>
            <button className="btn small primary" disabled={ask.isPending || !body.trim()}>Enviar</button>
          </div>
        </form>
      )}
    </div>
  );
}

/** Detalhes opcionais: edição que li, correção de dados, aviso de duplicata. */
function Details({ data }: { data: WorkPage }) {
  const qc = useQueryClient();
  const done = () => qc.invalidateQueries();
  const [isbn, setIsbn] = useState('');
  const [dupQ, setDupQ] = useState('');
  const [sent, setSent] = useState(false);
  const [title, setTitle] = useState(data.work.title);
  const [authors, setAuthors] = useState(data.work.authors);

  const setEdition = useMutation({
    mutationFn: (edition: object) => rpc('set_my_edition', { p_work: data.work.id, p_edition: edition }),
    onSuccess: () => { setIsbn(''); done(); },
  });
  const fix = useMutation({
    mutationFn: () => rpc('update_work', { p_work: data.work.id, p_patch: { title, authors } }),
    onSuccess: done,
  });
  const dups = useQuery({
    queryKey: ['catalog', dupQ], enabled: dupQ.trim().length >= 3,
    queryFn: () => rpc<CatalogHit[]>('search_catalog', { p_q: dupQ }),
  });
  const suggest = useMutation({
    mutationFn: (other: string) => rpc('suggest_merge', { p_a: data.work.id, p_b: other }),
    onSuccess: () => { setSent(true); setDupQ(''); },
  });
  const validIsbn = cleanIsbn(isbn);
  const mine = data.mine?.edition;

  return (
    <details className="details">
      <summary>Edição e correções</summary>
      {data.mine && (
        <section>
          <h4>Qual edição você leu? <small className="muted">opcional</small></h4>
          {data.editions.length > 0 && (
            <div className="options">
              {data.editions.map((e) => (
                <label key={e.id} className="check">
                  <input type="radio" name="edition" checked={mine?.id === e.id} onChange={() => setEdition.mutate({ id: e.id })} />
                  <span>{[e.title, lang(e.language), e.publisher, e.year, e.isbn13 && `ISBN ${e.isbn13}`].filter(Boolean).join(' · ')}</span>
                </label>
              ))}
            </div>
          )}
          <form className="inline" onSubmit={(e) => { e.preventDefault(); if (validIsbn) setEdition.mutate({ isbn13: validIsbn }); }}>
            <input value={isbn} onChange={(e) => setIsbn(e.target.value)} placeholder="ISBN de outra edição" inputMode="numeric" aria-label="ISBN da edição" />
            <button className="btn small" disabled={!validIsbn || setEdition.isPending}>Usar</button>
          </form>
          <ErrorNote error={setEdition.error} />
        </section>
      )}
      {data.work.editable && (
        <section>
          <h4>Corrigir dados</h4>
          <form className="form" onSubmit={(e) => { e.preventDefault(); fix.mutate(); }}>
            <label>Título<input value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={300} /></label>
            <label>Autor<input value={authors} onChange={(e) => setAuthors(e.target.value)} maxLength={300} /></label>
            <button className="btn small" disabled={fix.isPending}>{fix.isSuccess ? 'Salvo' : 'Salvar'}</button>
            <ErrorNote error={fix.error} />
          </form>
        </section>
      )}
      <section>
        <h4>Este livro aparece duplicado?</h4>
        {sent ? <p className="notice">Obrigado. A sugestão foi registrada para revisão.</p> : (
          <>
            <input value={dupQ} onChange={(e) => setDupQ(e.target.value)} placeholder="Procure o outro cadastro do mesmo livro" aria-label="Buscar duplicata" />
            {dups.data?.filter((w) => w.id !== data.work.id).map((w) => (
              <button key={w.id} className="row book-row" onClick={() => suggest.mutate(w.id)}>
                <Cover title={w.title} authors={w.authors} url={w.cover_url} size="sm" />
                <span className="row-text"><strong>{w.title}</strong><small>{w.authors}</small></span>
              </button>
            ))}
          </>
        )}
      </section>
    </details>
  );
}

export default function Work() {
  const { id } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const preview = !id ? (location.state as { book?: BookInput; manual?: boolean } | null) : null;
  const [draft, setDraft] = useState<BookInput | null>(preview?.book ?? null);

  const page = useQuery({ queryKey: ['work', id], enabled: !!id, queryFn: () => rpc<WorkPage>('get_work', { p_work: id }) });
  const save = useMutation({
    mutationFn: (patch: Patch) =>
      id ? rpc<Entry | null>('save_entry', { p_work: id, p_patch: patch })
         : rpc<Entry | null>('add_book', { p_book: bookForApi(draft!), p_patch: patch }),
    onSuccess: (entry) => {
      qc.invalidateQueries();
      if (!id && entry) navigate(`/obra/${entry.work.id}`, { replace: true });
    },
  });

  // Livro ainda fora do catálogo (resultado externo ou cadastro manual).
  if (!id) {
    if (!draft) return <><Header back title="Livro" /><p className="muted pad">Volte e escolha um livro.</p></>;
    const ready = draft.title.trim().length > 0;
    return (
      <>
        <Header back />
        <div className="work">
          <Cover title={displayTitle(draft) || 'Novo livro'} authors={draft.authors} url={displayCover(draft)} size="lg" />
          {preview?.manual ? (
            <div className="form">
              <label>Título<input value={draft.title} autoFocus maxLength={300} onChange={(e) => setDraft({ ...draft, title: e.target.value })} /></label>
              <label>Autor<input value={draft.authors} maxLength={300} onChange={(e) => setDraft({ ...draft, authors: e.target.value })} /></label>
              <label>ISBN <small className="muted">opcional</small>
                <input value={draft.isbn13 ?? ''} inputMode="numeric" onChange={(e) => setDraft({ ...draft, isbn13: e.target.value })} />
              </label>
            </div>
          ) : (
            <>
              <h1>{displayTitle(draft)}</h1>
              <p className="authors">{draft.authors}{draft.year ? ` · ${draft.year}` : ''}</p>
            </>
          )}
          {ready ? (
            <BookActions status={null} owned={false} finishedOn={null} isPrivate={false} busy={save.isPending} save={(p) => save.mutate(p)} />
          ) : <p className="muted">Escreva o título para continuar.</p>}
          <ErrorNote error={save.error} />
          {draft.source && draft.source !== 'manual' && (
            <p className="credit">
              Dados de {draft.source_url ? <a href={draft.source_url} target="_blank" rel="noreferrer">{draft.source}</a> : draft.source}
            </p>
          )}
        </div>
      </>
    );
  }

  if (page.isLoading) return <><Header back /><Loading /></>;
  if (!page.data) return <><Header back /><ErrorNote error={page.error} /></>;
  const { work, mine, friends } = page.data;
  const shown = mine?.work ?? work;

  return (
    <>
      <Header back />
      <div className="work">
        <Cover title={shown.title} authors={work.authors} url={shown.cover_url} size="lg" />
        <h1>{shown.title}</h1>
        <p className="authors">{work.authors}{work.year ? ` · ${work.year}` : ''}</p>
        {work.original_title !== shown.title && <p className="muted small">Título original: {work.original_title}</p>}
        <BookActions status={mine?.status ?? null} owned={mine?.owned ?? false} finishedOn={mine?.finished_on ?? null}
          isPrivate={mine?.private ?? false} busy={save.isPending} save={(p) => save.mutate(p)} />
        <ErrorNote error={save.error} />
      </div>

      <section className="block">
        <h3 className="section">Amigos</h3>
        {friends.length === 0 ? (
          <p className="muted pad">Nenhuma das pessoas que você segue registrou este livro ainda.</p>
        ) : friends.map((f) => <FriendRow key={f.id} friend={f} workId={work.id} />)}
      </section>

      <Details data={page.data} />
    </>
  );
}
