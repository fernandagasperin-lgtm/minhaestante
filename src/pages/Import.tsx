import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { bookForApi, rpc, STATUS_LABEL, type BookInput, type Entry, type Patch, type Status, type WorkCard } from '../lib/api';
import { cleanIsbn, displayCover, displayTitle, guessBook, lookupIsbns, searchExternal, sleep } from '../lib/books';
import { FIELD_LABEL, guessMapping, isGoodreads, parseCsv, toRows, type Field, type ImportRow, type Mapping } from '../lib/csv';
import { Select } from '../components/pickers';
import { Dropzone, FileCard, Progress, SkeletonRows } from '../components/Dropzone';
import { Cover, Header, Icon, Sheet, toast, type IconName } from '../components/ui';

/** Um livro a confirmar antes de entrar na biblioteca. */
export type Candidate = {
  typed: string;                 // o que veio do arquivo, da lista ou da foto
  found: BookInput | null;       // o que as fontes reconheceram
  fallback: BookInput | null;    // cadastro "como digitado" (nulo quando o texto não é confiável)
  patch: Patch;                  // situação que veio do arquivo, se veio
  include: boolean;
  guess?: boolean;               // palpite (foto): precisa de conferência
};
export type Job = { label: string; done?: number; total?: number };
export type Control = { cancelled: boolean };
export class Cancelled extends Error {}

type DefaultMark = Status | 'owned';
const MARKS: { value: DefaultMark; label: string }[] = [
  { value: 'owned', label: 'Tenho' }, { value: 'read', label: 'Já li' },
  { value: 'reading', label: 'Estou lendo' }, { value: 'want', label: 'Quero ler' },
];

const plain = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const keyOf = (b: { title: string; authors?: string | null }) => `${plain(b.title)}|${plain(b.authors ?? '').split(' ').filter((w) => w.length >= 4).sort()[0] ?? ''}`;
type Group = 'ok' | 'doubt' | 'dup';
const GROUPS: { key: Group; title: string; hint?: string }[] = [
  { key: 'ok', title: 'Identificados' },
  { key: 'doubt', title: 'Para conferir', hint: 'Sem correspondência segura. Corrija ou desmarque.' },
  { key: 'dup', title: 'Já na sua estante', hint: 'Ficam de fora, a menos que você marque.' },
];

/** Buscar outro livro para uma linha que veio errada. */
function FixSheet({ item, onPick, onClose }: { item: Candidate | null; onPick: (b: BookInput) => void; onClose: () => void }) {
  const [q, setQ] = useState('');
  const [asked, setAsked] = useState('');
  useEffect(() => {
    if (!item) return;
    const b = item.found ?? item.fallback;
    const start = (item.typed || (b ? `${b.title} ${b.authors}` : '')).replace(/\s+[—·]\s+/g, ' ').trim();
    setQ(start); setAsked(start);
  }, [item]);
  const res = useQuery({ queryKey: ['import-fix', asked], queryFn: () => searchExternal(asked), enabled: !!item && asked.trim().length >= 3, staleTime: 60_000 });
  return (
    <Sheet open={!!item} onClose={onClose} label="Corrigir correspondência">
      <h2 className="h2">Qual é o livro?</h2>
      <form className="fixform" onSubmit={(e) => { e.preventDefault(); setAsked(q.trim()); }}>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Título, autor ou ISBN" aria-label="Buscar livro" autoFocus />
        <button className="btn" disabled={q.trim().length < 3}>Buscar</button>
      </form>
      <div className="fixlist">
        {res.isFetching && <SkeletonRows count={3} />}
        {!res.isFetching && res.isError && <p className="error">A busca falhou. Tente de novo.</p>}
        {!res.isFetching && res.data?.length === 0 && <p className="muted small">Nada encontrado com esse texto.</p>}
        {!res.isFetching && res.data?.slice(0, 6).map((b, i) => (
          <button type="button" key={i} className="row book-row" onClick={() => onPick(b)}>
            <Cover title={displayTitle(b)} authors={b.authors} url={displayCover(b)} size="sm" />
            <span className="row-text"><strong>{displayTitle(b)}</strong><small>{[b.authors, b.year].filter(Boolean).join(' · ')}</small></span>
          </button>
        ))}
      </div>
    </Sheet>
  );
}

/** Lista de confirmação: nada é gravado antes de a pessoa revisar e tocar em Importar. */
export function Review({ candidates, defaultMark = 'owned', note, onRestart }: { candidates: Candidate[]; defaultMark?: DefaultMark; note?: string; onRestart?: () => void }) {
  const qc = useQueryClient();
  const [items, setItems] = useState(candidates);
  const [mark, setMark] = useState<DefaultMark>(defaultMark);
  const [job, setJob] = useState<Job | null>(null);
  const [fix, setFix] = useState<number | null>(null);
  const [result, setResult] = useState<{ imported: number; failed: number } | null>(null);
  const lib = useQuery({ queryKey: ['library', 'me'], queryFn: () => rpc<Entry[]>('library') });

  // Duplicado: já está na estante, ou repete uma linha anterior desta mesma importação.
  const groups = useMemo(() => {
    const mine = new Set<string>(), ids = new Set<string>(), seen = new Set<string>();
    lib.data?.forEach((e) => { ids.add(e.work.id); mine.add(keyOf(e.work)); });
    return items.map((c): Group => {
      const b = c.found ?? c.fallback;
      if (!b) return 'doubt';
      const k = keyOf({ title: displayTitle(b), authors: b.authors }), k2 = keyOf(b);
      const dup = (b.work_id && ids.has(b.work_id)) || mine.has(k) || mine.has(k2) || seen.has(k);
      seen.add(k);
      return dup ? 'dup' : c.found && !c.guess ? 'ok' : 'doubt';
    });
  }, [items, lib.data]);
  // Os duplicados começam desmarcados, uma única vez, quando a estante termina de carregar.
  const settled = useRef(false);
  useEffect(() => {
    if (settled.current || !lib.isSuccess) return;
    settled.current = true;
    setItems((list) => list.map((c, i) => (groups[i] === 'dup' ? { ...c, include: false } : c)));
  }, [lib.isSuccess, groups]);

  const busy = !!job;
  const chosen = items.filter((c) => c.include && (c.found || c.fallback));
  const needsMark = chosen.some((c) => !c.patch.status && !c.patch.owned);
  const setAt = (i: number, next: Partial<Candidate>) => setItems((list) => list.map((x, j) => (j === i ? { ...x, ...next } : x)));

  async function run() {
    let imported = 0, failed = 0;
    const payload = chosen.map((c) => ({
      book: bookForApi((c.found ?? c.fallback)!),
      patch: c.patch.status || c.patch.owned ? c.patch : mark === 'owned' ? { owned: true } : { status: mark },
    }));
    const size = 25;
    for (let i = 0; i < payload.length; i += size) {
      setJob({ label: 'Adicionando à estante', done: i, total: payload.length });
      try {
        const r = await rpc<{ imported: number; failed: unknown[] }>('import_books', { p_items: payload.slice(i, i + size) });
        imported += r.imported; failed += r.failed.length;
      } catch { failed += Math.min(size, payload.length - i); }
    }
    await qc.invalidateQueries();
    setJob(null);
    setResult({ imported, failed });
    toast(imported > 0 ? `${imported} ${imported === 1 ? 'livro adicionado' : 'livros adicionados'}` : 'Nenhum livro foi adicionado');
  }

  if (result) {
    return (
      <div className="empty">
        <h2>{result.imported} {result.imported === 1 ? 'livro adicionado' : 'livros adicionados'}</h2>
        {result.failed > 0 && <p className="error">{result.failed} {result.failed === 1 ? 'não pôde ser importado' : 'não puderam ser importados'}. Tente de novo mais tarde.</p>}
        <div className="chips">
          <Link to="/biblioteca" className="btn primary">Ver minha estante</Link>
          {onRestart && <button className="btn" onClick={onRestart}>Importar mais</button>}
        </div>
      </div>
    );
  }
  return (
    <div className="review">
      {note && <p className="muted small">{note}</p>}
      {needsMark && (
        <div className="markas">
          <span>Marcar como</span>
          <Select quiet label="Marcar os livros como" value={mark} onChange={setMark} disabled={busy} options={MARKS.map((m) => ({ value: m.value, label: m.label }))} />
        </div>
      )}
      {lib.isLoading ? <SkeletonRows count={Math.min(6, items.length)} /> : GROUPS.map((g) => {
        const idx = items.map((_, i) => i).filter((i) => groups[i] === g.key);
        if (idx.length === 0) return null;
        const usable = idx.filter((i) => items[i].found || items[i].fallback);
        const all = usable.length > 0 && usable.every((i) => items[i].include);
        return (
          <section key={g.key} className="reviewgroup">
            <div className="grouphead">
              <h3 className="section">{g.title} · {idx.length}</h3>
              {usable.length > 1 && <button type="button" className="link" disabled={busy}
                onClick={() => setItems((list) => list.map((x, j) => (usable.includes(j) ? { ...x, include: !all } : x)))}>{all ? 'Desmarcar todos' : 'Marcar todos'}</button>}
            </div>
            {g.hint && <p className="muted small">{g.hint}</p>}
            {idx.map((i) => {
              const c = items[i], b = c.found ?? c.fallback;
              const tags = [c.patch.status && STATUS_LABEL[c.patch.status], c.patch.owned && 'Tenho', !c.found && c.fallback && 'como digitado', !b && 'não reconhecido'].filter(Boolean);
              return (
                <div key={i} className={`row pickrow ${b ? '' : 'disabled'}`}>
                  <label>
                    <input type="checkbox" checked={c.include && !!b} disabled={!b || busy} onChange={(e) => setAt(i, { include: e.target.checked })} />
                    <Cover title={b ? displayTitle(b) : c.typed} authors={b?.authors} url={b ? displayCover(b) : null} size="sm" />
                    <span className="row-text">
                      <strong>{b ? displayTitle(b) : c.typed}</strong>
                      <small>{[b?.authors, ...tags].filter(Boolean).join(' · ')}</small>
                      {c.found && c.typed && g.key !== 'ok' && <small className="muted">Lido como: {c.typed}</small>}
                    </span>
                  </label>
                  <button type="button" className="link" disabled={busy} onClick={() => setFix(i)}>Corrigir</button>
                </div>
              );
            })}
          </section>
        );
      })}
      <div className="sticky-bottom reviewfoot">
        {job ? <Progress {...job} /> : (
          <button className="btn primary block" disabled={chosen.length === 0} onClick={run}>
            Importar {chosen.length} {chosen.length === 1 ? 'livro' : 'livros'}
          </button>
        )}
      </div>
      <FixSheet item={fix === null ? null : items[fix]} onClose={() => setFix(null)}
        onPick={(b) => { if (fix !== null) setAt(fix, { found: b, guess: false, include: true }); setFix(null); }} />
    </div>
  );
}

/** Transforma linhas (CSV ou lista) em candidatos, consultando as fontes com parcimônia. */
async function resolve(rows: ImportRow[], searchByTitle: boolean, onProgress: (job: Job) => void, ctl: Control): Promise<Candidate[]> {
  const stop = () => { if (ctl.cancelled) throw new Cancelled(); };
  const isbns = [...new Set(rows.map((r) => r.isbn).filter((x): x is string => !!x))];
  if (isbns.length) onProgress({ label: 'Reconhecendo ISBNs', done: 0, total: isbns.length });
  const byIsbn = isbns.length ? await lookupIsbns(isbns, (n) => onProgress({ label: 'Reconhecendo ISBNs', done: n, total: isbns.length })) : new Map<string, BookInput>();
  stop();
  // Sem ISBN: antes de ir à internet, vê se o catálogo já tem o mesmo título e autor.
  const loose = rows.filter((r) => !(r.isbn && byIsbn.get(r.isbn)) && r.title);
  const local = new Map<ImportRow, WorkCard>();
  if (loose.length) onProgress({ label: 'Conferindo o catálogo' });
  for (let i = 0; i < loose.length; i += 300) {
    const part = loose.slice(i, i + 300);
    const hits = await rpc<(WorkCard | null)[]>('match_titles', { p_items: part.map((r) => ({ title: r.title, authors: r.authors })) }).catch(() => []);
    hits.forEach((h, j) => h && local.set(part[j], h));
    stop();
  }
  const toSearch = searchByTitle ? Math.min(40, rows.filter((r) => !(r.isbn && byIsbn.get(r.isbn)) && !local.get(r) && !r.isbn && r.title).length) : 0;
  const out: Candidate[] = [];
  let searched = 0;
  for (const r of rows) {
    const known = local.get(r);
    let found: BookInput | null = (r.isbn && byIsbn.get(r.isbn)) || null;
    if (!found && known) found = { work_id: known.id, title: known.title, authors: known.authors, cover_url: known.cover_url };
    if (!found && !r.isbn && searchByTitle && r.title && searched < 40) {
      stop();
      onProgress({ label: 'Procurando os livros', done: searched, total: toSearch });
      searched++;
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
  stop();
  return out;
}

type Start = (rows: ImportRow[], note: string) => void;

function CsvImport({ onStart }: { onStart: Start }) {
  const [file, setFile] = useState<File | null>(null);
  const [table, setTable] = useState<string[][] | null>(null);
  const [map, setMap] = useState<Mapping | null>(null);
  const [error, setError] = useState('');

  async function load(f: File) {
    setError(''); setTable(null); setMap(null); setFile(f);
    try {
      const rows = parseCsv(await f.text());
      if (rows.length < 2) return setError('Não encontrei linhas nesse arquivo. Ele precisa ser um CSV com uma linha de cabeçalho.');
      setTable(rows); setMap(guessMapping(rows[0]));
    } catch { setError('Não foi possível ler esse arquivo.'); }
  }
  const clear = () => { setFile(null); setTable(null); setMap(null); setError(''); };
  if (!file) {
    return (
      <div className="importstep">
        <Dropzone accept=".csv,text/csv,text/plain" icon="file" title="Arraste o arquivo CSV para cá" hint="Exportação do Goodreads ou qualquer planilha salva como CSV." onFile={load} />
        <p className="fine">O Skoob não oferece exportação oficial. Se seus livros estão numa planilha, salve como CSV.</p>
      </div>
    );
  }
  const header = table?.[0] ?? [];
  const rows = table && map ? toRows(table.slice(1), map, header) : [];
  const total = table ? table.length - 1 : 0;
  const skipped = total - rows.length;
  const goodreads = table ? isGoodreads(header) : false;
  const unmapped = !!map && map.title < 0 && map.isbn < 0;
  return (
    <div className="importstep">
      <FileCard file={file} onClear={clear}>
        {table ? `${total} ${total === 1 ? 'registro' : 'registros'}${goodreads ? ' · Goodreads reconhecido' : ''}` : error ? 'Arquivo não lido' : 'Lendo…'}
      </FileCard>
      {error && <p className="error" role="alert">{error}</p>}
      {table && map && (
        <>
          {unmapped && <p className="error" role="alert">Indique ao menos a coluna do título ou do ISBN.</p>}
          {!unmapped && skipped > 0 && <p className="notice">{skipped} {skipped === 1 ? 'linha ficou' : 'linhas ficaram'} de fora por não ter título nem ISBN.</p>}
          <details className="columns" open={!goodreads || unmapped}>
            <summary>Colunas do arquivo<Icon name="down" /></summary>
            {(Object.keys(FIELD_LABEL) as Field[]).map((f) => (
              <div className="colmap" key={f}>
                <span>{FIELD_LABEL[f]}</span>
                <Select quiet align="end" label={FIELD_LABEL[f]} value={map[f]} onChange={(v) => setMap({ ...map, [f]: v })} search={header.length > 8 ? 'Buscar coluna' : undefined}
                  options={[{ value: -1, label: 'Não há' }, ...header.map((h, i) => ({ value: i, label: h || `Coluna ${i + 1}` }))]} />
              </div>
            ))}
          </details>
          <button className="btn primary block" disabled={rows.length === 0}
            onClick={() => onStart(rows, 'Os livros que não foram encontrados entram como estão no arquivo, sem capa.')}>
            Buscar {rows.length} {rows.length === 1 ? 'livro' : 'livros'}
          </button>
        </>
      )}
    </div>
  );
}

function ListImport({ onStart }: { onStart: Start }) {
  const [text, setText] = useState('');
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  const rows: ImportRow[] = lines.map((l) => {
    const isbn = cleanIsbn(l);
    const [title, ...rest] = l.split(/\s+[-–—]\s+|\s*;\s*|\t/);
    return { title: isbn ? '' : title.trim(), authors: isbn ? '' : rest.join(' ').trim(), isbn, status: null, finished_on: null, owned: false };
  });
  return (
    <div className="importstep">
      <label className="field">Um livro por linha: “Título - Autor” ou o ISBN
        <textarea className="biglist" rows={11} value={text} onChange={(e) => setText(e.target.value)} autoFocus
          placeholder={'Dom Casmurro - Machado de Assis\n9788535914849\nA hora da estrela - Clarice Lispector'} />
      </label>
      <p className="fine tally" aria-live="polite">
        {rows.length === 0 ? 'Nenhum título ainda' : `${rows.length} ${rows.length === 1 ? 'título identificado' : 'títulos identificados'}`}
        {lines.length > 40 && ' · até 40 são procurados por vez; os demais entram como digitados'}
      </p>
      <button className="btn primary block" disabled={rows.length === 0}
        onClick={() => onStart(rows, 'Confira se reconhecemos os livros certos. Desmarque ou corrija o que não for.')}>
        Buscar livros
      </button>
    </div>
  );
}

const METHODS: { key: 'scan' | 'list' | 'csv' | 'photo'; icon: IconName; title: string; hint: string }[] = [
  { key: 'scan', icon: 'barcode', title: 'Escanear meus livros', hint: 'Use a câmera para ler o código de barras de cada livro.' },
  { key: 'list', icon: 'list', title: 'Colar uma lista', hint: 'Copie os títulos dos seus livros de qualquer lugar.' },
  { key: 'csv', icon: 'file', title: 'Importar uma planilha', hint: 'Use um arquivo de outra plataforma, como o Goodreads, ou da sua lista pessoal.' },
  { key: 'photo', icon: 'camera', title: 'Fotografar minha estante', hint: 'Reconhecimento experimental dos livros nas prateleiras.' },
];
const TITLES = { menu: 'Como você prefere adicionar seus livros?', csv: 'Importar uma planilha', list: 'Colar uma lista' };

export default function ImportPage() {
  const navigate = useNavigate();
  const [mode, setMode] = useState<'menu' | 'csv' | 'list'>('menu');
  const [job, setJob] = useState<Job | null>(null);
  const [error, setError] = useState('');
  const [review, setReview] = useState<{ candidates: Candidate[]; note: string } | null>(null);
  const ctl = useRef<Control>({ cancelled: false });
  useEffect(() => () => { ctl.current.cancelled = true; }, []);

  const start: Start = async (rows, note) => {
    const mine = (ctl.current = { cancelled: false });
    setError(''); setJob({ label: 'Preparando' });
    try {
      const candidates = await resolve(rows, true, (j) => { if (!mine.cancelled) setJob(j); }, mine);
      setReview({ candidates, note });
    } catch (e) {
      if (!(e instanceof Cancelled)) { setError('Não foi possível procurar os livros agora. Verifique a conexão e tente de novo.'); toast('A busca não terminou'); }
    } finally {
      if (!mine.cancelled || ctl.current === mine) setJob(null);
    }
  };
  const cancel = () => { ctl.current.cancelled = true; setJob(null); };
  const restart = () => { cancel(); setReview(null); setError(''); setMode('menu'); };
  const back = () => (review || job || mode !== 'menu' ? restart() : navigate(-1));

  return (
    <>
      <Header back onBack={back} title={review ? 'Confira os livros' : TITLES[mode]} />
      {review ? <Review candidates={review.candidates} note={review.note} onRestart={restart} />
        : job ? <div className="importstep"><Progress {...job} onCancel={cancel} /><SkeletonRows count={4} /></div>
        : (
          <>
            {error && <p className="error" role="alert" style={{ maxWidth: 560, marginBottom: 12 }}>{error}</p>}
            {mode === 'csv' ? <CsvImport onStart={start} />
              : mode === 'list' ? <ListImport onStart={start} />
              : (
                <nav className="methods" aria-label="Formas de importar">
                  {METHODS.map((m) => {
                    const inner = <><Icon name={m.icon} /><span><strong>{m.title}</strong><small>{m.hint}</small></span><Icon name="next" className="go" /></>;
                    return m.key === 'scan' ? <Link key={m.key} to="/escanear">{inner}</Link>
                      : m.key === 'photo' ? <Link key={m.key} to="/estante">{inner}</Link>
                      : <button key={m.key} type="button" onClick={() => setMode(m.key as 'csv' | 'list')}>{inner}</button>;
                  })}
                </nav>
              )}
          </>
        )}
    </>
  );
}
