import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  bookForApi, rpc, STATUS_VERB, type BookInput, type CatalogHit, type Entry, type Friend, type Patch, type Status, type WorkPage,
} from '../lib/api';
import { cleanIsbn, displayCover, displayTitle } from '../lib/books';
import { ShelfMenu } from './Library';
import { DateField, Popover } from '../components/pickers';
import {
  Avatar, Avatars, Bar, Cover, ErrorNote, FinishedDate, firstName, formatFinished, Header, Icon, Loading, Mark, namesOf, openLog, percentOf, progressLabel, savedMessage, Sheet, statusIcon, toast, todayIso,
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
    return (
      <section className="booksec">
        <h2 className="label">Entre amigos</h2>
        <p className="muted">Ninguém que você segue registrou este livro ainda.</p>
        <Link to="/buscar?aba=pessoas" className="more">Encontrar amigos<Icon name="next" /></Link>
      </section>
    );
  }
  const order = { read: 0, reading: 1, want: 2 };
  const sorted = [...friends].sort((a, b) => (a.status ? order[a.status] : 3) - (b.status ? order[b.status] : 3));
  const read = sorted.filter((f) => f.status === 'read');
  return (
    <section className="booksec">
      <h2 className="label">Entre amigos</h2>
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
function Details({ data, children, box }: { data: WorkPage; children?: ReactNode; box: React.RefObject<HTMLDetailsElement | null> }) {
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
    <details className="details" ref={box}>
      <summary>Organizar e configurar livro</summary>
      {children}
      {data.mine && (
        <section id="edicao">
          <h4>Minha edição <small className="muted">opcional</small></h4>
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

const STATE_LABEL: Record<Status, string> = { want: 'Quero ler', reading: 'Lendo', read: 'Lido' };

/** Livro ainda fora da estante: uma pergunta só, com as três respostas possíveis. */
function AddToShelf({ busy, save }: { busy: boolean; save: (p: Patch) => void }) {
  return (
    <div className="addbook">
      <span className="label">Adicionar à minha estante</span>
      <div className="chips">
        <button className="btn primary" disabled={busy} onClick={() => save({ status: 'want' })}><Icon name={statusIcon('want')} />Quero ler</button>
        <button className="btn" disabled={busy} onClick={() => save({ status: 'reading' })}><Icon name={statusIcon('reading')} />Lendo</button>
        <button className="btn" disabled={busy} onClick={() => save({ status: 'read' })}><Icon name={statusIcon('read')} />Lido</button>
      </div>
      <button className="more" disabled={busy} onClick={() => save({ owned: true })}>Só tenho o livro, sem marcar leitura</button>
    </div>
  );
}

/** A situação atual em destaque; mudar é um toque, e a ação seguinte depende de onde o livro está. */
function StateBar({ entry, busy, save }: { entry: Entry; busy: boolean; save: (p: Patch) => void }) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [open, setOpen] = useState(false);
  const pick = (p: Patch) => { setOpen(false); save(p); };
  return (
    <div className="statebar">
      <button ref={setAnchor} className={`statepill ${entry.status ?? 'own'}`} disabled={busy} aria-haspopup="menu" aria-expanded={open}
        aria-label={`Situação de leitura: ${entry.status ? STATE_LABEL[entry.status] : 'sem situação'}. Alterar`} onClick={() => setOpen(!open)}>
        <Icon name={entry.status ? statusIcon(entry.status) : 'box'} />{entry.status ? STATE_LABEL[entry.status] : 'Na minha estante'}<Icon name="down" className="chev" />
      </button>
      {entry.status === 'want' && <button className="btn primary" disabled={busy} onClick={() => save({ status: 'reading' })}>Começar a ler</button>}
      {entry.status === 'reading' && <button className="btn primary" onClick={() => openLog(entry.work.id)}><Icon name="bookplus" />Registrar leitura</button>}
      {entry.status === null && <button className="btn primary" disabled={busy} onClick={() => save({ status: 'reading' })}>Começar a ler</button>}
      <ShelfMenu workId={entry.work.id} />
      <Popover anchor={anchor} open={open} onClose={() => setOpen(false)} label="Alterar situação de leitura" width={250} className="listpop">
        <div className="poplist" role="menu" aria-label="Situação de leitura">
          {(['want', 'reading', 'read'] as Status[]).map((s) => (
            <button key={s} type="button" role="menuitemradio" aria-checked={entry.status === s} aria-selected={entry.status === s} onClick={() => pick({ status: s })}>
              <span>{STATE_LABEL[s]}</span>{entry.status === s && <Icon name="check" />}
            </button>
          ))}
          {entry.status && <button type="button" role="menuitem" onClick={() => pick({ status: null })}><span className="muted">{entry.owned ? 'Tirar a situação' : 'Tirar da minha estante'}</span></button>}
        </div>
      </Popover>
    </div>
  );
}

/** O que é só meu neste livro: progresso e datas. Só aparece o que faz sentido para a situação. */
function MyReading({ entry, busy, save, onEdition }: { entry: Entry; busy: boolean; save: (p: Patch) => void; onEdition: () => void }) {
  const qc = useQueryClient();
  const [total, setTotal] = useState(entry.pages_total ? String(entry.pages_total) : '');
  useEffect(() => { setTotal(entry.pages_total ? String(entry.pages_total) : ''); }, [entry.pages_total]);
  const extra = useMutation({
    mutationFn: (patch: Record<string, unknown>) => rpc<Entry>('set_entry_extra', { p_work: entry.work.id, p_patch: patch }),
    onSuccess: () => qc.invalidateQueries(),
  });
  const reading = entry.status === 'reading';
  const read = entry.status === 'read';
  const ed = entry.edition;
  const edText = ed ? [ed.publisher, ed.year].filter(Boolean).join(' · ') || ed.title || 'Escolhida' : null;
  return (
    <section className="booksec myread">
      <h2 className="label">Minha leitura</h2>
      <div className="myfacts">
        {reading && (
          <div className="prog"><span>Progresso</span><b className="num">{progressLabel(entry)}</b>
            <Bar value={percentOf(entry) ?? 0} total={100} label={progressLabel(entry)} />
          </div>
        )}
        {(reading || read) && (
          <div><span>Comecei em</span>
            <DateField label="Comecei em" value={entry.started_on ?? ''} max={todayIso()} disabled={extra.isPending}
              onChange={(v) => extra.mutate({ started_on: v })} />
          </div>
        )}
        {read && <div><span>Concluí em</span><FinishedDate bare value={entry.finished_on} busy={busy} save={(v) => save({ finished_on: v })} /></div>}
        {reading && entry.unit === 'page' && (
          <div><label htmlFor="pgs">Páginas da minha edição</label>
            <input id="pgs" type="number" inputMode="numeric" min={1} max={20000} value={total} placeholder="—" disabled={extra.isPending}
              onChange={(e) => setTotal(e.target.value)}
              onBlur={() => { if (total !== String(entry.pages_total ?? '')) extra.mutate({ pages_total: total }); }} />
          </div>
        )}
        <div><span>Minha edição</span><button className={`selectbtn ${edText ? '' : 'empty'}`} onClick={onEdition}><span>{edText ?? 'Escolher edição'}</span><Icon name="down" className="chev" /></button></div>
      </div>
      <ErrorNote error={extra.error} />
    </section>
  );
}

/** Favoritar fica ao lado do título: é um gesto, não uma configuração. */
function FavButton({ entry }: { entry: Entry }) {
  const qc = useQueryClient();
  const fav = useMutation({
    mutationFn: (on: boolean) => rpc<Entry>('set_entry_extra', { p_work: entry.work.id, p_patch: { favorite: on } }),
    onSuccess: (_, on) => { toast(on ? 'Nos seus favoritos' : 'Tirado dos favoritos'); qc.invalidateQueries(); },
  });
  return (
    <button className={`favbtn ${entry.favorite ? 'on' : ''}`} aria-pressed={entry.favorite} disabled={fav.isPending}
      aria-label={entry.favorite ? 'Tirar dos favoritos' : 'Favoritar'} title={entry.favorite ? 'Tirar dos favoritos' : 'Favoritar'}
      onClick={() => fav.mutate(!entry.favorite)}><Icon name="star" /></button>
  );
}

/** Posse e privacidade: organização, fora do caminho principal. */
function Organize({ entry, busy, save }: { entry: Entry; busy: boolean; save: (p: Patch) => void }) {
  const toggle = (on: boolean, label: string, change: (v: boolean) => void) => (
    <label className={`toggle ${on ? 'on' : ''}`}>
      <input type="checkbox" checked={on} disabled={busy} onChange={(e) => change(e.target.checked)} />
      <span className="box"><Icon name="check" /></span>{label}
    </label>
  );
  return (
    <section className="organize">
      {toggle(entry.owned, 'Tenho este livro', (v) => save({ owned: v }))}
      {toggle(entry.private, 'Esconder este livro dos outros', (v) => save({ private: v }))}
    </section>
  );
}

export default function Work() {
  const { id } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const preview = !id ? (location.state as { book?: BookInput; manual?: boolean } | null) : null;
  const [draft, setDraft] = useState<BookInput | null>(preview?.book ?? null);
  const box = useRef<HTMLDetailsElement>(null);
  const toEdition = () => {
    if (box.current) box.current.open = true;
    window.setTimeout(() => document.getElementById('edicao')?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 60);
  };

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
                <label><span>ISBN <small className="muted">opcional</small></span>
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
              <AddToShelf busy={save.isPending} save={(p) => save.mutate(p)} />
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
          <div className="titlerow">
            <h1 className={`h1 ${shown.title.length > 60 ? 'long' : shown.title.length > 32 ? 'mid' : ''}`}>{shown.title}</h1>
            {mine && (mine.status || mine.owned) && <FavButton entry={mine} />}
          </div>
          {work.original_title !== shown.title && <p className="muted small orig">Título original: {work.original_title}</p>}
          {mine && (mine.status || mine.owned)
            ? <StateBar entry={mine} busy={save.isPending} save={(p) => save.mutate(p)} />
            : <AddToShelf busy={save.isPending} save={(p) => save.mutate(p)} />}
          <ErrorNote error={save.error} />
          {mine && (mine.status || mine.owned) && <MyReading entry={mine} busy={save.isPending} save={(p) => save.mutate(p)} onEdition={toEdition} />}
          <Friends friends={friends} workId={work.id} title={shown.title} />
          <Details data={page.data} box={box}>
            {mine && (mine.status || mine.owned) && <Organize entry={mine} busy={save.isPending} save={(p) => save.mutate(p)} />}
          </Details>
        </div>
      </div>
    </>
  );
}
