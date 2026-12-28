import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { rpc, type Entry, type Patch, type Person, type WorkCard } from '../lib/api';
import {
  Avatars, BookActions, Cover, ErrorNote, firstName, Icon, Loading, savedMessage, Seg, Sheet, SHORT_LABEL, Slots, statusIcon, toast,
} from '../components/ui';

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
function QuickSheet({ work, entry, onClose }: { work: WorkCard | null; entry: Entry | undefined; onClose: () => void }) {
  const qc = useQueryClient();
  const save = useMutation({
    mutationFn: (patch: Patch) => rpc<Entry | null>('save_entry', { p_work: work!.id, p_patch: patch }),
    onSuccess: (_, patch) => { toast(savedMessage(patch)); qc.invalidateQueries(); },
  });
  return (
    <Sheet open={!!work} onClose={onClose} label="Estado de leitura">
      {work && (
        <>
          <div className="ctx">
            <Cover title={work.title} url={work.cover_url} />
            <p>{work.title}<span>{work.authors}</span></p>
          </div>
          <BookActions status={entry?.status ?? null} owned={entry?.owned ?? false} finishedOn={entry?.finished_on ?? null}
            isPrivate={entry?.private ?? false} busy={save.isPending} save={(p) => save.mutate(p)} />
          <ErrorNote error={save.error} />
          <div className="foot">
            <Link className="btn small" to={`/obra/${work.id}`}>Abrir página do livro</Link>
            <button className="btn small primary" onClick={onClose}>Pronto</button>
          </div>
        </>
      )}
    </Sheet>
  );
}

/**
 * Categorias + grade de capas. Na minha estante, cada capa tem a ação rápida de estado;
 * na de outra pessoa, os livros em comum vêm antes.
 */
export function Shelves({ entries, owner }: { entries: Entry[]; owner?: Pick<Person, 'id' | 'display_name' | 'avatar_url'> }) {
  const mine = !owner;
  const firstFilled = SHELVES.find((s) => entries.some((e) => inShelf(e, s.key)))?.key ?? 'read';
  const [picked, setPicked] = useState<Shelf | null>(null);
  const [dense, setDense] = useState(false);
  const [quick, setQuick] = useState<WorkCard | null>(null);
  const shelf = picked ?? firstFilled;
  const list = entries.filter((e) => inShelf(e, shelf));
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
          options={SHELVES.map((s) => ({ value: s.key, label: s.label, count: entries.filter((e) => inShelf(e, s.key)).length }))} />
        <Seg label="Tamanho das capas" value={dense ? 'dense' : 'cozy'} onChange={(v) => setDense(v === 'dense')}
          options={[{ value: 'cozy', label: <Icon name="grid" />, title: 'Capas grandes' }, { value: 'dense', label: <Icon name="dense" />, title: 'Capas pequenas' }]} />
      </div>
      {list.length === 0 ? <p className="muted pad">Nenhum livro aqui.</p> : (
        <div className={`grid ${dense ? 'dense' : ''}`}>
          {list.map((e) => (
            <div key={e.work.id} className="it">
              <div className="wrap">
                <Link to={`/obra/${e.work.id}`}><Cover title={e.work.title} authors={e.work.authors} url={e.work.cover_url} /></Link>
                {e.status === 'reading' && <i className="ribbon" aria-hidden="true" />}
                {e.owned && shelf !== 'owned' && <span className="own">tenho</span>}
                {e.private && <span className="own left"><Icon name="lock" />privado</span>}
                {mine && (
                  <button className={`quick ${e.status ? '' : 'none'}`} onClick={() => setQuick(e.work)} aria-label={`Alterar estado de ${e.work.title}`}>
                    <Icon name={statusIcon(e.status)} />{e.status && <b>{SHORT_LABEL[e.status]}</b>}
                  </button>
                )}
              </div>
              <Link to={`/obra/${e.work.id}`} className="meta">
                <b>{e.work.title}</b>
                <span>{owner && e.my_status ? `Você: ${SHORT_LABEL[e.my_status].toLowerCase()}` : e.work.authors}</span>
              </Link>
            </div>
          ))}
        </div>
      )}
      {mine && <QuickSheet work={quick} entry={entries.find((e) => e.work.id === quick?.id)} onClose={() => setQuick(null)} />}
    </>
  );
}

export default function Library() {
  const lib = useQuery({ queryKey: ['library', 'me'], queryFn: () => rpc<Entry[]>('library') });
  const n = lib.data?.length ?? 0;
  return (
    <>
      <div className="head">
        <div>
          <span className="label">Seu acervo{lib.data && <> · <span className="num">{n}</span> {n === 1 ? 'livro' : 'livros'}</>}</span>
          <h1 className="h1" style={{ marginTop: 10 }}>Estante</h1>
        </div>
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
