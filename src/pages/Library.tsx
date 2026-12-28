import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMe } from '../lib/auth';
import { rpc, type CustomShelf, type Entry, type Patch, type Person, type Visibility, type WorkCard } from '../lib/api';
import {
  Avatars, BookActions, Cover, ErrorNote, firstName, Icon, Loading, openLog, percentOf, progressLabel, savedMessage, Seg, Sheet, SHORT_LABEL, Slots, statusIcon, toast,
} from '../components/ui';
import { Popover, Select } from '../components/pickers';

// Situação de leitura é uma coisa; ter o livro e gostar dele são filtros à parte; estantes próprias são coleções.
type Situation = 'all' | 'reading' | 'read' | 'want';
const SITUATIONS: { key: Situation; label: string }[] = [
  { key: 'all', label: 'Todos' },
  { key: 'reading', label: 'Lendo' },
  { key: 'read', label: 'Lidos' },
  { key: 'want', label: 'Quero ler' },
];

/** Mudar o estado de leitura ou a posse sem abrir a página do livro. */
/** Em quais das minhas estantes personalizadas este livro está. */
export function ShelfToggles({ workId }: { workId: string }) {
  const qc = useQueryClient();
  const shelves = useQuery({ queryKey: ['shelves', 'me'], queryFn: () => rpc<CustomShelf[]>('shelves') });
  const toggle = useMutation({
    mutationFn: (v: { shelf: string; on: boolean }) => rpc('set_shelf_item', { p_shelf: v.shelf, p_work: workId, p_on: v.on }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['shelves'] }),
  });
  if (!shelves.data?.length) return null;
  return (
    <div className="chips shelfchips">
      {shelves.data.map((s) => {
        const on = s.works.some((w) => w.id === workId);
        return (
          <button key={s.id} type="button" className={`chip ${on ? 'on' : ''}`} aria-pressed={on} disabled={toggle.isPending}
            onClick={() => toggle.mutate({ shelf: s.id, on: !on })}>
            <Icon name={on ? 'check' : 'plus'} />{s.name}
          </button>
        );
      })}
    </div>
  );
}

/** Guardar o livro em estantes próprias, ou criar uma na hora, sem sair da página. */
export function ShelfMenu({ workId }: { workId: string }) {
  const qc = useQueryClient();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const shelves = useQuery({ queryKey: ['shelves', 'me'], queryFn: () => rpc<CustomShelf[]>('shelves') });
  const done = () => qc.invalidateQueries({ queryKey: ['shelves'] });
  const toggle = useMutation({
    mutationFn: (v: { shelf: string; on: boolean }) => rpc('set_shelf_item', { p_shelf: v.shelf, p_work: workId, p_on: v.on }),
    onSuccess: done,
  });
  const create = useMutation({
    mutationFn: async (n: string) => {
      const id = await rpc<string>('save_shelf', { p_shelf: { name: n, visibility: 'friends' } });
      await rpc('set_shelf_item', { p_shelf: id, p_work: workId, p_on: true });
    },
    onSuccess: (_, n) => { toast(`Guardado em “${n}”`); setName(''); done(); },
  });
  const inside = shelves.data?.filter((s) => s.works.some((w) => w.id === workId)).length ?? 0;
  return (
    <>
      <button ref={setAnchor} type="button" className="btn shelfbtn" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon name="library" />Estantes{inside > 0 && <b className="count">{inside}</b>}
      </button>
      <Popover anchor={anchor} open={open} onClose={() => setOpen(false)} label="Guardar em uma estante" width={280} className="listpop shelfmenu">
        {(shelves.data?.length ?? 0) > 0 && (
          <div className="poplist" role="menu" aria-label="Minhas estantes">
            {shelves.data!.map((s) => {
              const on = s.works.some((w) => w.id === workId);
              return (
                <button key={s.id} type="button" role="menuitemcheckbox" aria-checked={on} aria-selected={on} disabled={toggle.isPending}
                  onClick={() => toggle.mutate({ shelf: s.id, on: !on })}><span>{s.name}</span>{on && <Icon name="check" />}</button>
              );
            })}
          </div>
        )}
        <form className="newshelf" onSubmit={(e) => { e.preventDefault(); if (name.trim()) create.mutate(name.trim()); }}>
          <input value={name} maxLength={60} placeholder="Nova estante" aria-label="Nome da nova estante" onChange={(e) => setName(e.target.value)} />
          <button className="btn small" disabled={!name.trim() || create.isPending}>Criar</button>
        </form>
        <ErrorNote error={toggle.error ?? create.error} />
      </Popover>
    </>
  );
}

/** Quando o perfil restringe mais do que a escolha feita aqui, diz quem de fato vai ver. */
export function PrivacyCap({ choice }: { choice: Visibility }) {
  const me = useMe();
  if (choice === 'private') return null;
  if (me.visibility === 'private') return <small className="muted cap">Seu perfil está privado: por enquanto, só você vê.</small>;
  if (me.visibility === 'friends' && choice === 'public') return <small className="muted cap">Seu perfil é só para amigos aprovados: só eles veem.</small>;
  return null;
}

function ShelfForm({ shelf, onClose }: { shelf: CustomShelf | 'new' | null; onClose: (deleted?: boolean) => void }) {
  const qc = useQueryClient();
  const [name, setName] = useState('');
  const [visibility, setVisibility] = useState<Visibility>('friends');
  useEffect(() => {
    if (shelf === 'new') { setName(''); setVisibility('friends'); } else if (shelf) { setName(shelf.name); setVisibility(shelf.visibility); }
  }, [shelf]);
  const id = shelf && shelf !== 'new' ? shelf.id : undefined;
  const save = useMutation({
    mutationFn: () => rpc('save_shelf', { p_shelf: { ...(id ? { id } : {}), name, visibility } }),
    onSuccess: () => { toast(id ? 'Estante atualizada' : 'Estante criada'); qc.invalidateQueries({ queryKey: ['shelves'] }); onClose(); },
  });
  const remove = useMutation({
    mutationFn: () => rpc('delete_shelf', { p_id: id }),
    onSuccess: () => { toast('Estante apagada'); qc.invalidateQueries({ queryKey: ['shelves'] }); onClose(true); },
  });
  return (
    <Sheet open={!!shelf} onClose={() => onClose()} label="Estante">
      <h2 className="h2">{id ? 'Editar estante' : 'Nova estante'}</h2>
      <form onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <label className="field">Nome<input value={name} maxLength={60} required placeholder="Para reler, Poesia, Emprestados…" onChange={(e) => setName(e.target.value)} /></label>
        <div className="field">Quem vê
          <Seg className="wide" label="Quem vê" value={visibility} onChange={setVisibility}
            options={[{ value: 'private', label: 'Só eu' }, { value: 'friends', label: 'Amigos' }, { value: 'public', label: 'Todos' }]} />
          <PrivacyCap choice={visibility} />
        </div>
        <ErrorNote error={save.error ?? remove.error} />
        <div className="foot">
          {id
            ? <button type="button" className="btn danger" disabled={remove.isPending} onClick={() => { if (window.confirm('Apagar esta estante? Os livros continuam com você.')) remove.mutate(); }}><Icon name="trash" />Apagar</button>
            : <button type="button" className="btn" onClick={() => onClose()}>Cancelar</button>}
          <button className="btn primary" disabled={save.isPending}>Salvar</button>
        </div>
      </form>
    </Sheet>
  );
}

function QuickSheet({ work, entry, anchor, onClose }: { work: WorkCard | null; entry: Entry | undefined; anchor: HTMLElement | null; onClose: () => void }) {
  const qc = useQueryClient();
  const save = useMutation({
    mutationFn: (patch: Patch) => rpc<Entry | null>('save_entry', { p_work: work!.id, p_patch: patch }),
    onSuccess: (_, patch) => { toast(savedMessage(patch)); qc.invalidateQueries(); },
  });
  return (
    <Popover anchor={anchor} open={!!work} onClose={onClose} label="Estado de leitura" width={340} className="quickpop">
      {work && (
        <>
          <div className="ctx">
            <Cover title={work.title} url={work.cover_url} />
            <p>{work.title}<span>{work.authors}</span></p>
          </div>
          <BookActions status={entry?.status ?? null} owned={entry?.owned ?? false} finishedOn={entry?.finished_on ?? null}
            isPrivate={entry?.private ?? false} busy={save.isPending} save={(p) => save.mutate(p)} />
          <ErrorNote error={save.error} />
          {entry && <ShelfToggles workId={work.id} />}
          <Link className="more" to={`/obra/${work.id}`}>Abrir página do livro<Icon name="next" /></Link>
        </>
      )}
    </Popover>
  );
}

/**
 * Categorias + grade de capas. Na minha estante, cada capa tem a ação rápida de estado;
 * na de outra pessoa, os livros em comum vêm antes.
 */
type Sort = 'recent' | 'title' | 'author' | 'finished';
const lastName = (authors: string) => (authors.split(',')[0].trim().split(/\s+/).pop() ?? '').toLowerCase();

export function Shelves({ entries, owner }: { entries: Entry[]; owner?: Pick<Person, 'id' | 'username' | 'display_name' | 'avatar_url'> }) {
  const mine = !owner;
  const [situation, setSituation] = useState<Situation>('all');
  const [onlyOwned, setOnlyOwned] = useState(false);
  const [onlyFav, setOnlyFav] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [sort, setSort] = useState<Sort>('recent');
  const [form, setForm] = useState<CustomShelf | 'new' | null>(null);
  const custom = useQuery({
    queryKey: ['shelves', owner?.username ?? 'me'],
    queryFn: () => rpc<CustomShelf[]>('shelves', owner ? { p_username: owner.username } : {}),
  });
  const [dense, setDense] = useState(false);
  const [quick, setQuick] = useState<{ work: WorkCard; anchor: HTMLElement } | null>(null);
  const own = custom.data?.find((s) => s.id === open);
  const scope: { work: WorkCard; e?: Entry }[] = own
    ? own.works.map((w) => ({ work: w, e: entries.find((x) => x.work.id === w.id) }))
    : entries.map((e) => ({ work: e.work, e }));
  const extra = ({ e }: { e?: Entry }) => (!onlyOwned || !!e?.owned) && (!onlyFav || !!e?.favorite);
  const base = scope.filter((x) => (situation === 'all' || x.e?.status === situation) && extra(x));
  const filtered = situation !== 'all' || onlyOwned || onlyFav;
  const clear = () => { setSituation('all'); setOnlyOwned(false); setOnlyFav(false); };
  const count = (n: number) => `${n} ${n === 1 ? 'livro' : 'livros'}`;
  const list = sort === 'recent' ? base : [...base].sort((a, b) =>
    sort === 'title' ? a.work.title.localeCompare(b.work.title, 'pt')
      : sort === 'author' ? lastName(a.work.authors).localeCompare(lastName(b.work.authors), 'pt')
      : (b.e?.finished_on ?? '').localeCompare(a.e?.finished_on ?? ''));
  const common = owner ? entries.filter((e) => e.my_status) : [];
  const relation = (e: Entry) =>
    e.status === 'read' && e.my_status === 'read' ? 'Vocês leram'
      : e.status === 'read' ? `${firstName(owner!)} leu · você ${e.my_status === 'want' ? 'quer ler' : 'está lendo'}`
      : e.my_status === 'read' ? 'Você leu'
      : 'Na estante dos dois';

  return (
    <>
      {owner && common.length > 0 && (
        <>
          <div className="sec" style={{ marginTop: 8 }}>
            <h2 className="h2"><span className="num">{common.length}</span> em comum</h2>
          </div>
          <div className="common">
            {common.map((e) => (
              <Link key={e.work.id} to={`/obra/${e.work.id}`} className="it">
                <Cover title={e.work.title} authors={e.work.authors} url={e.work.cover_url} />
                <span className="meta"><b>{e.work.title}</b><span>{relation(e)}</span></span>
              </Link>
            ))}
          </div>
          <div className="sec"><Avatars people={[owner]} size={26} /><h2 className="h2">Estante de {firstName(owner)}</h2></div>
        </>
      )}
      {own && (
        <div className="shelfopen">
          <button className="more" onClick={() => { setOpen(null); clear(); }}><Icon name="back" />{mine ? 'Toda a estante' : `Estante de ${firstName(owner!)}`}</button>
          <h2 className="h2">{own.name}<small className="num">{count(own.works.length)}</small></h2>
          {mine && <button className="more" onClick={() => setForm(own)}>Editar estante</button>}
        </div>
      )}
      <div className="shelfbar">
        <Seg className="scrollx" label="Situação de leitura" value={situation} onChange={setSituation}
          options={SITUATIONS.map((s) => ({ value: s.key, label: s.label, count: scope.filter((x) => (s.key === 'all' || x.e?.status === s.key) && extra(x)).length }))} />
        <div className="tools">
          <Select quiet align="end" label="Ordenar" value={sort} onChange={setSort} width={196}
            options={[{ value: 'recent', label: 'Recentes' }, { value: 'title', label: 'Título' }, { value: 'author', label: 'Autor' }, { value: 'finished', label: 'Ano de conclusão' }]} />
        <Seg label="Tamanho das capas" value={dense ? 'dense' : 'cozy'} onChange={(v) => setDense(v === 'dense')}
          options={[{ value: 'cozy', label: <Icon name="grid" />, title: 'Capas grandes' }, { value: 'dense', label: <Icon name="dense" />, title: 'Capas pequenas' }]} />
        </div>
      </div>
      <div className="shelffilters">
        <span className="label">Filtros</span>
        <button className={`chip ${onlyOwned ? 'on' : ''}`} aria-pressed={onlyOwned} onClick={() => setOnlyOwned(!onlyOwned)}>
          <Icon name={onlyOwned ? 'check' : 'box'} />{mine ? 'Tenho' : 'Tem o livro'}
        </button>
        <button className={`chip ${onlyFav ? 'on' : ''}`} aria-pressed={onlyFav} onClick={() => setOnlyFav(!onlyFav)}>
          <Icon name={onlyFav ? 'check' : 'star'} />Favoritos
        </button>
        {filtered && <button className="more" onClick={clear}>Limpar</button>}
      </div>
      {list.length === 0 ? (
        <div className="shelfvoid">
          {filtered ? (
            <><p className="muted">Nenhum livro com esses filtros.</p><button className="btn small" onClick={clear}>Ver todos</button></>
          ) : own && mine ? (
            <><p className="muted">Esta estante ainda está vazia.</p>
              <button className="btn small" onClick={() => setOpen(null)}>Escolher livros na minha estante</button></>
          ) : <p className="muted">Nenhum livro aqui.</p>}
        </div>
      ) : (
        <div className={`grid ${dense ? 'dense' : ''}`}>
          {list.map(({ work, e }) => (
            <div key={work.id} className="it">
              <div className="wrap">
                <Link to={`/obra/${work.id}`}><Cover title={work.title} authors={work.authors} url={work.cover_url} /></Link>
                {e?.status === 'reading' && <i className="ribbon" aria-hidden="true" />}
                {mine && e && (
                  <button className={`quick ${e.status ? '' : 'none'}`} onClick={(ev) => setQuick(quick?.work.id === work.id ? null : { work, anchor: ev.currentTarget })} aria-label={`Alterar estado de ${work.title}`}>
                    <Icon name={statusIcon(e.status)} /><b>{e.status ? SHORT_LABEL[e.status] : 'Marcar'}</b>
                  </button>
                )}
              </div>
              {dense && e?.status && <span className="densest">{SHORT_LABEL[e.status]}</span>}
              {e?.status === 'reading' && !dense && (
                mine
                  ? <button className="prog" onClick={() => openLog(work.id)} aria-label={`Registrar leitura de ${work.title}`}><span className="bar"><i style={{ width: `${percentOf(e) ?? 0}%` }} /></span></button>
                  : <span className="prog"><span className="bar"><i style={{ width: `${percentOf(e) ?? 0}%` }} /></span></span>
              )}
              <Link to={`/obra/${work.id}`} className="meta">
                <b>{e?.private && <Icon name="lock" />}{work.title}</b>
                <span>{owner && e?.my_status ? `Você: ${SHORT_LABEL[e.my_status].toLowerCase()}` : e?.status === 'reading' && (e.page_now > 0) ? progressLabel(e) : work.authors}</span>
                {e?.owned && !onlyOwned && <span className="tiny">Tenho{e.private ? ' · escondido' : ''}</span>}
                {e?.private && !(e.owned && !onlyOwned) && <span className="tiny">Escondido dos outros</span>}
              </Link>
            </div>
          ))}
        </div>
      )}
      {!own && (mine || (custom.data?.length ?? 0) > 0) && (
        <section className="myshelves">
          <div className="sec">
            <h2 className="h2">{mine ? 'Minhas estantes' : `Estantes de ${firstName(owner!)}`}</h2>
            {mine && <button className="btn small" onClick={() => setForm('new')}><Icon name="plus" />Nova estante</button>}
          </div>
          <div className="shelfcards">
            {custom.data?.map((s) => (
              <button key={s.id} className="shelfcard" onClick={() => { clear(); setOpen(s.id); window.scrollTo({ top: 0 }); }}>
                <span className="minis">
                  {s.works.slice(0, 3).map((w) => <Cover key={w.id} title={w.title} authors={w.authors} url={w.cover_url} size="sm" />)}
                  {s.works.length === 0 && <i />}
                </span>
                <span className="t"><b>{s.visibility === 'private' && <Icon name="lock" />}{s.name}</b><small className="num">{count(s.works.length)}</small></span>
                <Icon name="next" />
              </button>
            ))}
          </div>
        </section>
      )}
      {mine && <QuickSheet work={quick?.work ?? null} anchor={quick?.anchor ?? null} entry={entries.find((e) => e.work.id === quick?.work.id)} onClose={() => setQuick(null)} />}
      {mine && <ShelfForm shelf={form} onClose={(deleted) => { setForm(null); if (deleted) setOpen(null); }} />}
    </>
  );
}

export default function Library() {
  const lib = useQuery({ queryKey: ['library', 'me'], queryFn: () => rpc<Entry[]>('library') });
  const n = lib.data?.length ?? 0;
  return (
    <>
      <div className="head">
        <h1 className="h1">Minha estante{lib.data && n > 0 && <small className="num">{n} {n === 1 ? 'livro' : 'livros'}</small>}</h1>
        <div className="head-action">
          <Link to="/importar" className="btn"><Icon name="upload" />Importar</Link>
          <Link to="/buscar" className="btn primary"><Icon name="plus" />Adicionar livro</Link>
        </div>
      </div>
      {lib.isLoading && <Loading />}
      <ErrorNote error={lib.error} />
      {lib.data && n === 0 && <Slots />}
      {lib.data && n > 0 && <Shelves entries={lib.data} />}
    </>
  );
}
