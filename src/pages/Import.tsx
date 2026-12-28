import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { bookForApi, rpc, STATUS_LABEL, type BookInput, type Patch, type Status, type WorkCard } from '../lib/api';
import { cleanIsbn, displayCover, displayTitle, guessBook, lookupIsbns, sleep } from '../lib/books';
import { FIELD_LABEL, guessMapping, isGoodreads, parseCsv, toRows, type Field, type ImportRow, type Mapping } from '../lib/csv';
import { Select } from '../components/pickers';
import { Cover, Header } from '../components/ui';

/** Um livro a confirmar antes de entrar na biblioteca. */
export type Candidate = {
  typed: string;                 // o que veio do arquivo, da lista ou da foto
  found: BookInput | null;       // o que as fontes reconheceram
  fallback: BookInput | null;    // cadastro "como digitado" (nulo quando o texto não é confiável)
  patch: Patch;                  // situação que veio do arquivo, se veio
  include: boolean;
};

type DefaultMark = Status | 'owned';
const MARKS: { value: DefaultMark; label: string }[] = [
  { value: 'owned', label: 'Tenho' }, { value: 'read', label: 'Já li' },
  { value: 'reading', label: 'Estou lendo' }, { value: 'want', label: 'Quero ler' },
];

/** Lista de confirmação: nada é gravado antes de a pessoa revisar e tocar em Importar. */
export function Review({ candidates, defaultMark = 'owned', note }: { candidates: Candidate[]; defaultMark?: DefaultMark; note?: string }) {
  const qc = useQueryClient();
  const [items, setItems] = useState(candidates);
  const [mark, setMark] = useState<DefaultMark>(defaultMark);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ imported: number; failed: number } | null>(null);
  const chosen = items.filter((c) => c.include && (c.found || c.fallback));
  const needsMark = chosen.some((c) => !c.patch.status && !c.patch.owned);

  async function run() {
    setBusy(true);
    let imported = 0, failed = 0;
    const payload = chosen.map((c) => ({
      book: bookForApi((c.found ?? c.fallback)!),
      patch: c.patch.status || c.patch.owned ? c.patch : mark === 'owned' ? { owned: true } : { status: mark },
    }));
    for (let i = 0; i < payload.length; i += 100) {
      try {
        const r = await rpc<{ imported: number; failed: unknown[] }>('import_books', { p_items: payload.slice(i, i + 100) });
        imported += r.imported; failed += r.failed.length;
      } catch { failed += Math.min(100, payload.length - i); }
    }
    await qc.invalidateQueries();
    setResult({ imported, failed });
    setBusy(false);
  }

  if (result) {
    return (
      <div className="empty">
        <h2>{result.imported} {result.imported === 1 ? 'livro adicionado' : 'livros adicionados'}</h2>
        {result.failed > 0 && <p>{result.failed} não puderam ser importados.</p>}
        <Link to="/biblioteca" className="btn primary">Ver minha biblioteca</Link>
      </div>
    );
  }
  return (
    <>
      <div className="pad stack">
        {note && <p className="muted">{note}</p>}
        {needsMark && (
          <div className="field">Marcar os livros como
            <Select className="block" label="Marcar os livros como" value={mark} onChange={setMark} options={MARKS.map((m) => ({ value: m.value, label: m.label }))} />
          </div>
        )}
      </div>
      {items.map((c, i) => {
        const b = c.found ?? c.fallback;
        return (
          <label key={i} className={`row book-row ${b ? '' : 'disabled'}`}>
            <input type="checkbox" checked={c.include && !!b} disabled={!b || busy}
              onChange={(e) => setItems(items.map((x, j) => (j === i ? { ...x, include: e.target.checked } : x)))} />
            <Cover title={b ? displayTitle(b) : c.typed} authors={b?.authors} url={b ? displayCover(b) : null} size="sm" />
            <span className="row-text">
              <strong>{b ? displayTitle(b) : c.typed}</strong>
              <small>{b?.authors}</small>
              <span className="chips">
                {c.patch.status && <span className="chip">{STATUS_LABEL[c.patch.status]}</span>}
                {c.patch.owned && <span className="chip">Tenho</span>}
                {!c.found && c.fallback && <span className="chip">Sem capa · como digitado</span>}
                {!b && <span className="chip">Não reconhecido</span>}
              </span>
              {c.found && c.typed && <small className="muted">Lido como: {c.typed}</small>}
            </span>
          </label>
        );
      })}
      <div className="pad sticky-bottom">
        <button className="btn primary block" disabled={busy || chosen.length === 0} onClick={run}>
          {busy ? 'Importando…' : `Importar ${chosen.length} ${chosen.length === 1 ? 'livro' : 'livros'}`}
        </button>
      </div>
    </>
  );
}

/** Transforma linhas (CSV ou lista) em candidatos, consultando as fontes com parcimônia. */
async function resolve(rows: ImportRow[], searchByTitle: boolean, onProgress: (msg: string) => void): Promise<Candidate[]> {
  const isbns = [...new Set(rows.map((r) => r.isbn).filter((x): x is string => !!x))];
  const byIsbn = isbns.length ? await lookupIsbns(isbns, (n) => onProgress(`Reconhecendo ISBNs: ${n} de ${isbns.length}`)) : new Map<string, BookInput>();
  // Sem ISBN: antes de ir à internet, vê se o catálogo já tem o mesmo título e autor.
  const loose = rows.filter((r) => !(r.isbn && byIsbn.get(r.isbn)) && r.title);
  const local = new Map<ImportRow, WorkCard>();
  for (let i = 0; i < loose.length; i += 300) {
    const part = loose.slice(i, i + 300);
    const hits = await rpc<(WorkCard | null)[]>('match_titles', { p_items: part.map((r) => ({ title: r.title, authors: r.authors })) }).catch(() => []);
    hits.forEach((h, j) => h && local.set(part[j], h));
  }
  const out: Candidate[] = [];
  let searched = 0;
  for (const r of rows) {
    const known = local.get(r);
    let found: BookInput | null = (r.isbn && byIsbn.get(r.isbn)) || null;
    if (!found && known) found = { work_id: known.id, title: known.title, authors: known.authors, cover_url: known.cover_url };
    if (!found && !r.isbn && searchByTitle && r.title && searched < 40) {
      searched++;
      onProgress(`Procurando: ${r.title}`);
      found = await guessBook(`${r.title} ${r.authors}`.trim()).catch(() => null);
      await sleep(1000);
    }
    out.push({
      typed: found ? [r.title, r.authors].filter(Boolean).join(' — ') : '',
      found,
      fallback: r.title ? { title: r.title, authors: r.authors, isbn13: r.isbn, source: 'manual' } : null,
      patch: { ...(r.status ? { status: r.status } : {}), ...(r.finished_on ? { finished_on: r.finished_on } : {}), ...(r.owned ? { owned: true } : {}) },
      include: true,
    });
  }
  return out;
}

function CsvImport({ onDone, onProgress }: { onDone: (c: Candidate[], note: string) => void; onProgress: (m: string) => void }) {
  const [table, setTable] = useState<string[][] | null>(null);
  const [map, setMap] = useState<Mapping | null>(null);
  const [error, setError] = useState('');

  async function load(file: File) {
    setError('');
    const rows = parseCsv(await file.text());
    if (rows.length < 2) return setError('Não encontrei linhas nesse arquivo. Ele precisa ser um CSV com uma linha de cabeçalho.');
    setTable(rows); setMap(guessMapping(rows[0]));
  }
  if (!table || !map) {
    return (
      <div className="pad stack">
        <p>Escolha um arquivo CSV. A exportação do Goodreads é reconhecida sozinha; para qualquer outra planilha você confere as colunas no próximo passo.</p>
        <input type="file" accept=".csv,text/csv,text/plain" onChange={(e) => e.target.files?.[0] && load(e.target.files[0])} aria-label="Arquivo CSV" />
        {error && <p className="error">{error}</p>}
        <p className="muted small">O Skoob não oferece exportação oficial. Se você tiver seus livros em uma planilha, salve como CSV e importe aqui.</p>
      </div>
    );
  }
  const header = table[0];
  const rows = toRows(table.slice(1), map, header);
  return (
    <div className="pad stack">
      <p>{isGoodreads(header) ? 'Arquivo do Goodreads reconhecido.' : 'Confira qual coluna é o quê.'} {table.length - 1} linhas.</p>
      {(Object.keys(FIELD_LABEL) as Field[]).map((f) => (
        <div className="field" key={f}>{FIELD_LABEL[f]}
          <Select className="block" label={FIELD_LABEL[f]} value={map[f]} onChange={(v) => setMap({ ...map, [f]: v })} search={header.length > 8 ? 'Buscar coluna' : undefined}
            options={[{ value: -1, label: 'Não há' }, ...header.map((h, i) => ({ value: i, label: h || `Coluna ${i + 1}` }))]} />
        </div>
      ))}
      {map.title < 0 && map.isbn < 0 && <p className="error">Indique ao menos a coluna do título ou do ISBN.</p>}
      <button className="btn primary block" disabled={rows.length === 0}
        onClick={async () => onDone(await resolve(rows, true, onProgress), 'Confira os livros reconhecidos. Os que não foram encontrados entram como estão no arquivo, sem capa.')}>
        Continuar com {rows.length} livros
      </button>
    </div>
  );
}

function ListImport({ onDone, onProgress }: { onDone: (c: Candidate[], note: string) => void; onProgress: (m: string) => void }) {
  const [text, setText] = useState('');
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  const rows: ImportRow[] = lines.map((l) => {
    const isbn = cleanIsbn(l);
    const [title, ...rest] = l.split(/\s+[-–—]\s+|\s*;\s*|\t/);
    return { title: isbn ? '' : title.trim(), authors: isbn ? '' : rest.join(' ').trim(), isbn, status: null, finished_on: null, owned: false };
  });
  return (
    <div className="pad stack">
      <p>Um livro por linha: o ISBN, ou “Título - Autor”.</p>
      <textarea rows={10} value={text} onChange={(e) => setText(e.target.value)} aria-label="Lista de livros"
        placeholder={'Dom Casmurro - Machado de Assis\n9788535914849\nA hora da estrela - Clarice Lispector'} />
      {lines.length > 40 && <p className="muted small">Até 40 títulos são procurados por vez; os demais entram como digitados.</p>}
      <button className="btn primary block" disabled={rows.length === 0}
        onClick={async () => onDone(await resolve(rows, true, onProgress), 'Confira se reconhecemos os livros certos. Desmarque o que não for.')}>
        Procurar {rows.length || ''} {rows.length === 1 ? 'livro' : 'livros'}
      </button>
    </div>
  );
}

export default function ImportPage() {
  const [mode, setMode] = useState<'menu' | 'csv' | 'list'>('menu');
  const [progress, setProgress] = useState('');
  const [review, setReview] = useState<{ candidates: Candidate[]; note: string } | null>(null);
  const done = (candidates: Candidate[], note: string) => { setProgress(''); setReview({ candidates, note }); };

  return (
    <>
      <Header back title="Importar livros" />
      {review ? <Review candidates={review.candidates} note={review.note} />
        : progress ? <p className="muted center pad" role="status">{progress}</p>
        : mode === 'csv' ? <CsvImport onDone={done} onProgress={setProgress} />
        : mode === 'list' ? <ListImport onDone={done} onProgress={setProgress} />
        : (
          <div className="menu pad">
            <Link to="/escanear"><strong>Código de barras</strong><small>Aponte a câmera para o ISBN, um livro após o outro</small></Link>
            <button onClick={() => setMode('list')}><strong>Lista</strong><small>Cole títulos ou ISBNs, um por linha</small></button>
            <button onClick={() => setMode('csv')}><strong>Arquivo CSV</strong><small>Goodreads ou qualquer planilha</small></button>
            <Link to="/estante"><strong>Foto da estante</strong><small>Experimental: reconhece as lombadas e você confirma</small></Link>
          </div>
        )}
    </>
  );
}
