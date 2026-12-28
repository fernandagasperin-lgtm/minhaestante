import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { rpc, STATUS_LABEL, type Entry } from '../lib/api';
import { BookGrid, Empty, ErrorNote, Loading } from '../components/ui';

export type Shelf = 'reading' | 'want' | 'read' | 'owned' | 'common';
const SHELVES: { key: Shelf; label: string }[] = [
  { key: 'reading', label: 'Lendo' },
  { key: 'want', label: 'Quero ler' },
  { key: 'read', label: 'Lidos' },
  { key: 'owned', label: 'Tenho' },
];

const inShelf = (e: Entry, s: Shelf) =>
  s === 'owned' ? e.owned : s === 'common' ? !!e.my_status : e.status === s;

/** Abas + grade de capas. Usada na minha biblioteca e no perfil de outra pessoa. */
export function Shelves({ entries, withCommon }: { entries: Entry[]; withCommon?: boolean }) {
  const shelves = withCommon ? [{ key: 'common' as Shelf, label: 'Em comum' }, ...SHELVES] : SHELVES;
  const firstFilled = shelves.find((s) => entries.some((e) => inShelf(e, s.key)))?.key ?? shelves[0].key;
  const [picked, setPicked] = useState<Shelf | null>(null);
  const shelf = picked ?? firstFilled;
  const list = entries.filter((e) => inShelf(e, shelf));
  return (
    <>
      <div className="tabs" role="tablist">
        {shelves.map((s) => {
          const n = entries.filter((e) => inShelf(e, s.key)).length;
          return (
            <button key={s.key} role="tab" aria-selected={shelf === s.key} className={shelf === s.key ? 'on' : ''} onClick={() => setPicked(s.key)}>
              {s.label} <small>{n}</small>
            </button>
          );
        })}
      </div>
      {list.length === 0 ? <p className="muted center pad">Nada por aqui.</p> : (
        <BookGrid books={list.map((e) => ({
          work: e.work,
          badge: e.private ? 'Privado' : withCommon && shelf !== 'common' && e.my_status ? `Você: ${STATUS_LABEL[e.my_status].toLowerCase()}` : null,
        }))} />
      )}
    </>
  );
}

export default function Library() {
  const lib = useQuery({ queryKey: ['library', 'me'], queryFn: () => rpc<Entry[]>('library') });
  return (
    <>
      <header className="header">
        <h1>Biblioteca</h1>
        <div className="header-action"><Link to="/buscar" className="btn small primary">Adicionar</Link></div>
      </header>
      {lib.isLoading && <Loading />}
      <ErrorNote error={lib.error} />
      {lib.data?.length === 0 && (
        <Empty title="Sua biblioteca começa aqui">
          <p>Adicione os livros que você leu, está lendo ou quer ler.</p>
          <div className="stack">
            <Link to="/buscar" className="btn primary">Buscar um livro</Link>
            <Link to="/importar" className="btn">Trazer vários de uma vez</Link>
          </div>
        </Empty>
      )}
      {lib.data && lib.data.length > 0 && <Shelves entries={lib.data} />}
    </>
  );
}
