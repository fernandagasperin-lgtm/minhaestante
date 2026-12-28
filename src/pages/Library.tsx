import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { rpc, type CustomShelf, type Entry, type Patch, type Person, type Visibility, type WorkCard } from '../lib/api';
import {
  Avatars, BookActions, Cover, ErrorNote, firstName, Icon, Loading, openLog, percentOf, progressLabel, savedMessage, Seg, Sheet, SHORT_LABEL, Slots, statusIcon, toast,
} from '../components/ui';
import { Popover, Select } from '../components/pickers';

export type Shelf = 'read' | 'reading' | 'want' | 'owned';
// Lidos primeiro: é o que os amigos mais procuram na estante de alguém.
const SHELVES: { key: Shelf; label: string }[] = [
  { key: 'read', label: 'Lidos' },
  { key: 'reading', label: 'Lendo' },
  { key: 'want', label: 'Quero ler' },
  { key: 'owned', label: 'Tenho' },
];
const inShelf = (e: Entry, s: Shelf) => (s === 'owned' ? e.owned : e.status === s);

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
        </div>
        {!id && <p className="muted small">Depois, toque em um livro e escolha a estante.</p>}
        <ErrorNote error={save.error ?? remove.error} />
        <div className="foot">
          {id
            ? <button type="button" className="btn danger" disabled={remove.isPending} onClick={() => { if (window.confirm('Apagar esta estante? Os livros continuam na sua biblioteca.')) remove.mutate(); }}><Icon name="trash" />Apagar</button>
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
  const firstFilled = SHELVES.find((s) => entries.some((e) => inShelf(e, s.key)))?.key ?? 'read';
  const [picked, setPicked] = useState<string | null>(null);
  const [sort, setSort] = useState<Sort>('recent');
  const [form, setForm] = useState<CustomShelf | 'new' | null>(null);
  const custom = useQuery({
    queryKey: ['shelves', owner?.username ?? 'me'],
    queryFn: () => rpc<CustomShelf[]>('shelves', owner ? { p_username: owner.username } : {}),
  });
  const [dense, setDense] = useState(false);
  const [quick, setQuick] = useState<{ work: WorkCard; anchor: HTMLElement } | null>(null);
  const shelf = picked ?? firstFilled;
  const own = custom.data?.find((s) => `s:${s.id}` === shelf);
  const base: { work: WorkCard; e?: Entry }[] = own
    ? own.works.map((w) => ({ work: w, e: entries.find((x) => x.work.id === w.id) }))
    : entries.filter((e) => inShelf(e, shelf as Shelf)).map((e) => ({ work: e.work, e }));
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
      <div className="shelfbar">
        <Seg className="scrollx" label="Categorias" value={shelf} onChange={setPicked}
          options={[...SHELVES.map((s) => ({ value: s.key as string, label: s.label, count: entries.filter((e) => inShelf(e, s.key)).length })),
            ...(custom.data ?? []).map((s) => ({ value: `s:${s.id}`, label: s.name, count: s.works.length }))]} />
        <div className="tools">
          <Select quiet align="end" label="Ordenar" value={sort} onChange={setSort} width={196}
            options={[{ value: 'recent', label: 'Recentes' }, { value: 'title', label: 'Título' }, { value: 'author', label: 'Autor' }, { value: 'finished', label: 'Ano de conclusão' }]} />
        <Seg label="Tamanho das capas" value={dense ? 'dense' : 'cozy'} onChange={(v) => setDense(v === 'dense')}
          options={[{ value: 'cozy', label: <Icon name="grid" />, title: 'Capas grandes' }, { value: 'dense', label: <Icon name="dense" />, title: 'Capas pequenas' }]} />
        </div>
      </div>
      {mine && (
        <div className="shelfnote">
          {own ? <button className="more" onClick={() => setForm(own)}>Editar “{own.name}”</button> : <span />}
          <button className="more" onClick={() => setForm('new')}><Icon name="plus" />Nova estante</button>
        </div>
      )}
      {list.length === 0 ? <p className="muted pad">Nenhum livro aqui.</p> : (
        <div className={`grid ${dense ? 'dense' : ''}`}>
          {list.map(({ work, e }) => (
            <div key={work.id} className="it">
              <div className="wrap">
                <Link to={`/obra/${work.id}`}><Cover title={work.title} authors={work.authors} url={work.cover_url} /></Link>
                {e?.status === 'reading' && <i className="ribbon" aria-hidden="true" />}
                {mine && e && (
                  <button className={`quick ${e.status ? '' : 'none'}`} onClick={(ev) => setQuick(quick?.work.id === work.id ? null : { work, anchor: ev.currentTarget })} aria-label={`Alterar estado de ${work.title}`}>
                    <Icon name={statusIcon(e.status)} />{e.status && <b>{SHORT_LABEL[e.status]}</b>}
                  </button>
                )}
              </div>
              {e?.status === 'reading' && !dense && (
                mine
                  ? <button className="prog" onClick={() => openLog(work.id)} aria-label={`Registrar leitura de ${work.title}`}><span className="bar"><i style={{ width: `${percentOf(e) ?? 0}%` }} /></span></button>
                  : <span className="prog"><span className="bar"><i style={{ width: `${percentOf(e) ?? 0}%` }} /></span></span>
              )}
              <Link to={`/obra/${work.id}`} className="meta">
                <b>{e?.private && <Icon name="lock" />}{work.title}</b>
                <span>{owner && e?.my_status ? `Você: ${SHORT_LABEL[e.my_status].toLowerCase()}` : e?.status === 'reading' && (e.page_now > 0) ? progressLabel(e) : work.authors}</span>
                {e?.owned && shelf !== 'owned' && <span className="tiny">Tenho{e.private ? ' · escondido' : ''}</span>}
                {e?.private && !(e.owned && shelf !== 'owned') && <span className="tiny">Escondido dos outros</span>}
              </Link>
            </div>
          ))}
        </div>
      )}
      {mine && <QuickSheet work={quick?.work ?? null} anchor={quick?.anchor ?? null} entry={entries.find((e) => e.work.id === quick?.work.id)} onClose={() => setQuick(null)} />}
      {mine && <ShelfForm shelf={form} onClose={(deleted) => { setForm(null); if (deleted) setPicked(null); }} />}
    </>
  );
}

export default function Library() {
  const lib = useQuery({ queryKey: ['library', 'me'], queryFn: () => rpc<Entry[]>('library') });
  const n = lib.data?.length ?? 0;
  return (
    <>
      <div className="head">
        <h1 className="h1">Estante{lib.data && n > 0 && <small className="num">{n} {n === 1 ? 'livro' : 'livros'}</small>}</h1>
        <div className="head-action">
          <Link to="/importar" className="btn"><Icon name="upload" />Importar</Link>
          <Link to="/buscar" className="btn primary"><Icon name="plus" />Adicionar</Link>
        </div>
      </div>
      {lib.isLoading && <Loading />}
      <ErrorNote error={lib.error} />
      {lib.data && n === 0 && <Slots />}
      {lib.data && n > 0 && <Shelves entries={lib.data} />}
    </>
  );
}
