import { useEffect, useState, type PointerEvent } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  bookForApi, rpc, STATUS_VERB, type BookInput, type CatalogHit, type Entry, type Friend, type Patch, type WorkPage,
} from '../lib/api';
import { cleanIsbn, displayCover, displayTitle } from '../lib/books';
import { ShelfToggles } from './Library';
import {
  Avatar, Avatars, Bar, BookActions, Cover, ErrorNote, firstName, formatFinished, Header, Icon, Loading, Mark, namesOf, openLog, percentOf, progressLabel, savedMessage, Sheet, shortDate, toast, todayIso,
} from '../components/ui';

const LANG: Record<string, string> = { por: 'português', pt: 'português', eng: 'inglês', en: 'inglês', spa: 'espanhol', es: 'espanhol', ita: 'italiano', it: 'italiano', fre: 'francês', fr: 'francês', ger: 'alemão', de: 'alemão' };
const lang = (l: string | null) => (l ? LANG[l] ?? l : null);

function friendLine(f: Friend) {
  const parts: string[] = [];
  if (f.status) parts.push(f.status === 'read' && f.finished_on ? `leu em ${formatFinished(f.finished_on)}` : STATUS_VERB[f.status]);
  if (f.owned) parts.push('tem o livro');
  return parts.join(' · ');
}

/** A capa inclina sob o cursor; em telas de toque fica parada. */
function TiltCover({ title, authors, url }: { title: string; authors: string; url: string | null }) {
  const move = (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== 'mouse') return;
    const el = e.currentTarget, r = el.getBoundingClientRect();
    el.style.setProperty('--ry', `${((e.clientX - r.left) / r.width - 0.5) * 12}deg`);
    el.style.setProperty('--rx', `${-((e.clientY - r.top) / r.height - 0.5) * 9}deg`);
  };
  const leave = (e: PointerEvent<HTMLDivElement>) => { e.currentTarget.style.removeProperty('--rx'); e.currentTarget.style.removeProperty('--ry'); };
  return <div className="tilt" onPointerMove={move} onPointerLeave={leave}><Cover title={title} authors={authors} url={url} size="lg" /></div>;
}

function FriendRow({ friend, onAsk }: { friend: Friend; onAsk: () => void }) {
  return (
    <div className="row">
      <Link to={`/u/${friend.username}`} className="row-main">
        <Avatar person={friend} size={40} />
        <span>
          <strong>{friend.display_name}</strong>
          <span className="line"><Mark state={friend.status ?? 'own'} />{friendLine(friend)}</span>
        </span>
      </Link>
      {friend.can_ask && <button className={`btn small ${friend.status === 'read' ? 'accent' : ''}`} onClick={onAsk}>Perguntar</button>}
    </div>
  );
}

/** Amigos com o livro: quem leu vem primeiro e em destaque; depois quem está lendo, quer ler ou só possui. */
function Friends({ friends, workId, title }: { friends: Friend[]; workId: string; title: string }) {
  const navigate = useNavigate();
  const [asking, setAsking] = useState<Friend | null>(null);
  const [body, setBody] = useState('');
  useEffect(() => { setBody(''); }, [asking?.id]);
  const ask = useMutation({
    mutationFn: () => rpc<string>('ask_friend', { p_work: workId, p_to: asking!.id, p_body: body }),
    onSuccess: (id) => navigate(`/conversas/${id}`),
  });
  if (friends.length === 0) {
    return <section className="panel ghost"><p className="muted">Nenhuma das pessoas que você segue registrou este livro ainda.</p></section>;
  }
  const order = { read: 0, reading: 1, want: 2 };
  const sorted = [...friends].sort((a, b) => (a.status ? order[a.status] : 3) - (b.status ? order[b.status] : 3));
  const read = sorted.filter((f) => f.status === 'read');
  return (
    <section className="panel">
      <div className="ph">
        {read.length > 0 ? (
          <><Avatars people={read} size={34} max={4} /><h2 className="h2">{namesOf(read)} já {read.length > 1 ? 'leram' : 'leu'}</h2></>
        ) : <h2 className="h2">Nenhum amigo terminou ainda</h2>}
      </div>
      {sorted.map((f) => <FriendRow key={f.id} friend={f} onAsk={() => setAsking(f)} />)}
      <Sheet open={!!asking} onClose={() => setAsking(null)} label="Perguntar a um amigo">
        {asking && (
          <>
            <div className="ctx">
              <Avatar person={asking} size={42} />
              <p>Perguntar a {firstName(asking)}<span>sobre {title} · {friendLine(asking)}</span></p>
            </div>
            <form onSubmit={(e) => { e.preventDefault(); ask.mutate(); }}>
              <textarea value={body} onChange={(e) => setBody(e.target.value)} autoFocus required maxLength={2000} rows={4}
                placeholder="O que você quer saber?" aria-label="Sua pergunta" />
              <ErrorNote error={ask.error} />
              <button className="btn accent block" disabled={ask.isPending || !body.trim()}>Enviar pergunta</button>
            </form>
          </>
        )}
      </Sheet>
    </section>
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
            <div><button className="btn small" disabled={fix.isPending}>{fix.isSuccess ? 'Salvo' : 'Salvar'}</button></div>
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

/** Progresso, datas, favorito e estantes: o que é só meu neste livro. */
function MyReading({ entry }: { entry: Entry }) {
  const qc = useQueryClient();
  const [total, setTotal] = useState(entry.pages_total ? String(entry.pages_total) : '');
  useEffect(() => { setTotal(entry.pages_total ? String(entry.pages_total) : ''); }, [entry.pages_total]);
  const extra = useMutation({
    mutationFn: (patch: Record<string, unknown>) => rpc<Entry>('set_entry_extra', { p_work: entry.work.id, p_patch: patch }),
    onSuccess: (_, patch) => { if ('favorite' in patch) toast(patch.favorite ? 'Nos seus favoritos' : 'Tirado dos favoritos'); qc.invalidateQueries(); },
  });
  const reading = entry.status === 'reading';
  const pct = percentOf(entry);
  return (
    <div className="myread">
      {reading && (
        <div className="card nowreading">
          <div className="cardhead"><span className="label">Sua leitura</span><span className="small num">{progressLabel(entry)}</span></div>
          <Bar value={pct ?? 0} total={100} label={progressLabel(entry)} />
          <button className="btn primary block" onClick={() => openLog(entry.work.id)}><Icon name="book" />Registrar leitura</button>
        </div>
      )}
      {(reading || entry.status === 'read') && (
        <div className="dates">
          <label>Comecei em
            <input type="date" value={entry.started_on ?? ''} max={todayIso()} disabled={extra.isPending}
              onChange={(e) => extra.mutate({ started_on: e.target.value })} />
          </label>
          {entry.status === 'read' && entry.finished_on && <p>Terminei em <b>{formatFinished(entry.finished_on)}</b></p>}
          {entry.unit === 'page' && (
            <label>Páginas da minha edição
              <input type="number" inputMode="numeric" min={1} max={20000} value={total} placeholder="—" disabled={extra.isPending}
                onChange={(e) => setTotal(e.target.value)}
                onBlur={() => { if (total !== String(entry.pages_total ?? '')) extra.mutate({ pages_total: total }); }} />
            </label>
          )}
        </div>
      )}
      {entry.started_on && entry.status === 'want' && <p className="muted small">Começou em {shortDate(entry.started_on)}</p>}
      <div className="chips" style={{ marginTop: 14 }}>
        <button className={`chip ${entry.favorite ? 'on' : ''}`} aria-pressed={entry.favorite} disabled={extra.isPending}
          onClick={() => extra.mutate({ favorite: !entry.favorite })}><Icon name="star" />{entry.favorite ? 'Favorito' : 'Marcar como favorito'}</button>
      </div>
      <ShelfToggles workId={entry.work.id} />
      <ErrorNote error={extra.error} />
    </div>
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
    onSuccess: (entry, patch) => {
      toast(savedMessage(patch));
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
          <TiltCover title={displayTitle(draft) || 'Novo livro'} authors={draft.authors} url={displayCover(draft)} />
          <div className="info">
            {preview?.manual ? (
              <div className="form" style={{ maxWidth: 520 }}>
                <span className="label">Novo livro</span>
                <label>Título<input value={draft.title} autoFocus maxLength={300} onChange={(e) => setDraft({ ...draft, title: e.target.value })} /></label>
                <label>Autor<input value={draft.authors} maxLength={300} onChange={(e) => setDraft({ ...draft, authors: e.target.value })} /></label>
                <label>ISBN <small className="muted">opcional</small>
                  <input value={draft.isbn13 ?? ''} inputMode="numeric" onChange={(e) => setDraft({ ...draft, isbn13: e.target.value })} />
                </label>
              </div>
            ) : (
              <>
                <span className="label">{draft.authors}{draft.year ? ` · ${draft.year}` : ''}</span>
                <h1 className="h1">{displayTitle(draft)}</h1>
              </>
            )}
            {ready ? (
              <BookActions status={null} owned={false} finishedOn={null} isPrivate={false} busy={save.isPending} save={(p) => save.mutate(p)} />
            ) : <p className="muted" style={{ marginTop: 18 }}>Escreva o título para continuar.</p>}
            <ErrorNote error={save.error} />
            {draft.source && draft.source !== 'manual' && (
              <p className="credit">
                Dados de {draft.source_url ? <a href={draft.source_url} target="_blank" rel="noreferrer">{draft.source}</a> : draft.source}
              </p>
            )}
          </div>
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
        <TiltCover title={shown.title} authors={work.authors} url={shown.cover_url} />
        <div className="info">
          <span className="label">{work.authors}{work.year ? ` · ${work.year}` : ''}</span>
          <h1 className={`h1 ${shown.title.length > 60 ? 'long' : shown.title.length > 32 ? 'mid' : ''}`}>{shown.title}</h1>
          {work.original_title !== shown.title && <p className="muted small orig">Título original: {work.original_title}</p>}
          <BookActions status={mine?.status ?? null} owned={mine?.owned ?? false} finishedOn={mine?.finished_on ?? null}
            isPrivate={mine?.private ?? false} busy={save.isPending} save={(p) => save.mutate(p)} />
          <ErrorNote error={save.error} />
          {mine && (mine.status || mine.owned) && <MyReading entry={mine} />}
          <Friends friends={friends} workId={work.id} title={shown.title} />
          <Details data={page.data} />
        </div>
      </div>
    </>
  );
}
