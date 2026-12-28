import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { rpc, type Entry, type Overview } from '../lib/api';
import { DateField, MonthButton } from './pickers';
import { Cover, ErrorNote, Icon, Loading, MONTH_NAMES, Seg, Sheet, percent, percentOf, progressLabel, toast, todayIso } from './ui';

const pad = (n: number) => String(n).padStart(2, '0');
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

/* =========================================================
   Registrar leitura
   ========================================================= */
function LogForm({ entry, onClose }: { entry: Entry; onClose: () => void }) {
  const qc = useQueryClient();
  const [unit, setUnit] = useState<'page' | 'percent'>(entry.unit);
  const [page, setPage] = useState('');
  const [total, setTotal] = useState(entry.unit === 'page' && entry.pages_total ? String(entry.pages_total) : '');
  const [date, setDate] = useState(todayIso());
  const [note, setNote] = useState('');
  // A folha ainda está entrando em cena quando o campo nasce: o foco vem um instante depois.
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => { const t = setTimeout(() => field.current?.focus(), 120); return () => clearTimeout(t); }, []);
  const sameUnit = unit === entry.unit;
  const before = sameUnit ? entry.page_now : 0;
  const n = Number(page);
  const max = unit === 'percent' ? 100 : Number(total) || 0;
  const delta = page && unit === 'page' ? Math.max(0, Math.min(n, max || n) - before) : 0;
  const pct = page && max ? percent(Math.min(n, max), max, unit) : null;

  const save = useMutation({
    mutationFn: () => rpc<{ finished: boolean; pages: number }>('log_reading', {
      p_work: entry.work.id, p_page: Math.round(n), p_date: date, p_note: note || null,
      p_total: unit === 'page' && Number(total) > 0 ? Math.round(Number(total)) : null, p_unit: unit,
    }),
    onSuccess: (r) => {
      toast(r.finished ? 'Livro concluído' : r.pages > 0 ? `+${r.pages} páginas registradas` : 'Leitura registrada');
      qc.invalidateQueries();
      onClose();
    },
  });

  return (
    <form onSubmit={(e) => { e.preventDefault(); if (page !== '' && n >= 0) save.mutate(); }}>
      <Seg className="wide" label="Como você acompanha este livro" value={unit} onChange={(v) => { setUnit(v); setPage(''); }}
        options={[{ value: 'page', label: 'Por página' }, { value: 'percent', label: 'Por porcentagem' }]} />
      <div className="two">
        <label className="field">{unit === 'page' ? 'Cheguei à página' : 'Cheguei a (%)'}
          <input ref={field} type="number" inputMode="numeric" min={0} max={max || undefined} value={page} required
            placeholder={before ? String(before) : '0'} onChange={(e) => setPage(e.target.value)} />
        </label>
        {unit === 'page' && (
          <label className="field">Total de páginas
            <input type="number" inputMode="numeric" min={1} max={20000} value={total} placeholder="da sua edição"
              onChange={(e) => setTotal(e.target.value)} />
          </label>
        )}
      </div>
      {page !== '' && (
        <p className="gain">
          {unit === 'page' && <b>+{delta} {delta === 1 ? 'página lida' : 'páginas lidas'}</b>}
          {pct != null && <span>{pct}% do livro</span>}
          {pct === 100 && <span>· conclui o livro</span>}
        </p>
      )}
      <div className="field">Dia
        <DateField label="Dia da leitura" value={date} max={todayIso()} onChange={setDate} />
      </div>
      <label className="field"><span>Anotação <small className="muted">opcional</small></span>
        <textarea value={note} maxLength={500} rows={2} onChange={(e) => setNote(e.target.value)} />
      </label>
      <ErrorNote error={save.error} />
      <div className="foot">
        <button type="button" className="btn" onClick={onClose}>Cancelar</button>
        <button className="btn primary" disabled={save.isPending || page === ''}>Registrar</button>
      </div>
    </form>
  );
}

/** Fica montado no app inteiro e abre quando alguém chama `openLog()`. */
export function LogHost() {
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  useEffect(() => {
    const on = (e: Event) => { setPicked((e as CustomEvent<string | null>).detail); setOpen(true); };
    window.addEventListener('coale:log', on);
    return () => window.removeEventListener('coale:log', on);
  }, []);
  const lib = useQuery({ queryKey: ['library', 'me'], queryFn: () => rpc<Entry[]>('library'), enabled: open });
  const options = (lib.data ?? []).filter((e) => e.status === 'reading' || e.work.id === picked);
  const entry = options.find((e) => e.work.id === picked) ?? options[0];
  const close = () => setOpen(false);
  return (
    <Sheet open={open} onClose={close} label="Registrar leitura">
      <h2 className="h2">Registrar leitura</h2>
      {lib.isLoading && <Loading />}
      {lib.data && !entry && (
        <>
          <p className="muted" style={{ margin: '12px 0 18px' }}>Marque um livro como “Lendo” para registrar seu avanço.</p>
          <div className="foot">
            <Link className="btn" to="/biblioteca" onClick={close}>Minha estante</Link>
            <Link className="btn primary" to="/buscar" onClick={close}>Buscar um livro</Link>
          </div>
        </>
      )}
      {entry && (
        <>
          <div className="pick">
            {options.map((e) => (
              <button key={e.work.id} type="button" className={e.work.id === entry.work.id ? 'on' : ''} onClick={() => setPicked(e.work.id)}
                aria-pressed={e.work.id === entry.work.id} aria-label={e.work.title}>
                <Cover title={e.work.title} url={e.work.cover_url} />
              </button>
            ))}
          </div>
          <div className="ctx" style={{ marginTop: 14 }}>
            <p>{entry.work.title}<span>{progressLabel(entry)}</span></p>
          </div>
          <LogForm key={entry.work.id} entry={entry} onClose={close} />
        </>
      )}
    </Sheet>
  );
}

/* =========================================================
   Calendário de leitura
   ========================================================= */
const WEEK = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'];
const level = (pages: number | undefined) => (pages == null ? 0 : pages >= 50 ? 3 : pages >= 20 ? 2 : 1);

export function MonthGrid({ year, month, days, small }: { year: number; month: number; days: Map<string, number>; small?: boolean }) {
  const first = new Date(year, month, 1).getDay();
  const count = new Date(year, month + 1, 0).getDate();
  const today = todayIso();
  return (
    <div className={`cal ${small ? 'small' : ''}`}>
      {!small && WEEK.map((w, i) => <span key={i} className="wd">{w}</span>)}
      {Array.from({ length: first }, (_, i) => <span key={`e${i}`} />)}
      {Array.from({ length: count }, (_, i) => {
        const iso = `${year}-${pad(month + 1)}-${pad(i + 1)}`;
        const pages = days.get(iso);
        return (
          <span key={iso} className={`day l${level(pages)} ${iso === today ? 'today' : ''}`}
            title={pages != null ? `${i + 1}: ${pages > 0 ? `${pages} páginas` : 'leitura registrada'}` : undefined}>
            {!small && i + 1}
          </span>
        );
      })}
    </div>
  );
}

function statsFor(data: Overview, year: number, month: number | null) {
  const prefix = month == null ? `${year}-` : `${year}-${pad(month + 1)}-`;
  const days = data.days.filter((d) => d.d.startsWith(prefix));
  // "Só o ano" é guardado como 1º de janeiro: conta no ano, não em janeiro.
  const finished = data.finished.filter((e) => e.finished_on?.startsWith(prefix) && (month == null || !e.finished_on.endsWith('-01-01')));
  return { days: days.length, pages: days.reduce((s, d) => s + d.pages, 0), finished };
}

/** Calendário de leitura, meu ou de outra pessoa (quando ela compartilha). */
export function ReadingCalendar({ username, name }: { username?: string; name?: string }) {
  const now = new Date();
  const [ym, setYm] = useState({ y: now.getFullYear(), m: now.getMonth() });
  const [view, setView] = useState<'month' | 'year'>('month');
  const [retro, setRetro] = useState(false);
  const q = useQuery({
    queryKey: ['overview', username ?? 'me', ym.y],
    queryFn: () => rpc<Overview | null>('reading_overview', { p_username: username ?? null, p_year: ym.y }),
    placeholderData: (prev) => prev,
  });
  if (q.isLoading) return <Loading />;
  if (!q.data) return null;
  const days = new Map(q.data.days.map((d) => [d.d, d.pages]));
  const s = statsFor(q.data, ym.y, view === 'month' ? ym.m : null);
  const move = (by: number) => {
    if (view === 'year') return setYm({ y: ym.y + by, m: ym.m });
    const d = new Date(ym.y, ym.m + by, 1);
    setYm({ y: d.getFullYear(), m: d.getMonth() });
  };
  const atEnd = view === 'year' ? ym.y >= now.getFullYear() : ym.y > now.getFullYear() || (ym.y === now.getFullYear() && ym.m >= now.getMonth());
  const title = view === 'month' ? `${cap(MONTH_NAMES[ym.m])} de ${ym.y}` : String(ym.y);

  return (
    <section className="card calcard">
      <div className="calhead">
        <button className="iconbtn" onClick={() => move(-1)} aria-label="Anterior"><Icon name="back" /></button>
        {view === 'month'
          ? <MonthButton className="h2" year={ym.y} month={ym.m} max={{ y: now.getFullYear(), m: now.getMonth() }} onChange={(y, m) => setYm({ y, m })}>{title}</MonthButton>
          : <h2 className="h2">{title}</h2>}
        <button className="iconbtn" onClick={() => move(1)} disabled={atEnd} aria-label="Próximo"><Icon name="next" /></button>
        <Seg label="Período" value={view} onChange={setView} options={[{ value: 'month', label: 'Mês' }, { value: 'year', label: 'Ano' }]} />
      </div>
      {view === 'month' ? <MonthGrid year={ym.y} month={ym.m} days={days} /> : (
        <div className="yeargrid">
          {MONTH_NAMES.map((mn, i) => (
            <button key={mn} onClick={() => { setYm({ y: ym.y, m: i }); setView('month'); }} aria-label={`${mn} de ${ym.y}`}>
              <span className="label">{mn.slice(0, 3)}</span>
              <MonthGrid year={ym.y} month={i} days={days} small />
            </button>
          ))}
        </div>
      )}
      <div className="stats3">
        <p><b className="ed num">{s.days}</b><span>{s.days === 1 ? 'dia de leitura' : 'dias de leitura'}</span></p>
        <p><b className="ed num">{s.pages.toLocaleString('pt-BR')}</b><span>páginas</span></p>
        <p><b className="ed num">{s.finished.length}</b><span>{s.finished.length === 1 ? 'livro concluído' : 'livros concluídos'}</span></p>
      </div>
      {s.finished.length > 0 && (
        <div className="covers">
          {s.finished.map((e) => <Link key={e.work.id} to={`/obra/${e.work.id}`}><Cover title={e.work.title} url={e.work.cover_url} /></Link>)}
        </div>
      )}
      {!username && (
        <button className="btn small" style={{ marginTop: 16 }} onClick={() => setRetro(true)}><Icon name="share" />Retrospectiva {view === 'month' ? 'do mês' : 'do ano'}</button>
      )}
      <Sheet open={retro} onClose={() => setRetro(false)} label="Retrospectiva">
        <Retro title={title} who={name} days={s.days} pages={s.pages} finished={s.finished} onClose={() => setRetro(false)} />
      </Sheet>
    </section>
  );
}

/* =========================================================
   Retrospectiva: uma imagem para compartilhar
   ========================================================= */
const loadImage = (url: string) => new Promise<HTMLImageElement | null>((resolve) => {
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.onload = () => resolve(img.naturalWidth > 1 ? img : null);
  img.onerror = () => resolve(null);
  img.src = url;
  setTimeout(() => resolve(null), 6000);
});

function wrapText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, width: number, line: number, maxLines: number) {
  const words = text.split(/\s+/);
  let row = '';
  let n = 0;
  for (const w of words) {
    if (ctx.measureText(`${row} ${w}`.trim()).width > width && row) {
      ctx.fillText(row, x, y + n * line);
      row = w; n += 1;
      if (n >= maxLines) return;
    } else row = `${row} ${w}`.trim();
  }
  if (n < maxLines) ctx.fillText(row, x, y + n * line);
}

async function drawRetro(canvas: HTMLCanvasElement, p: { title: string; who?: string; days: number; pages: number; finished: Entry[] }) {
  const W = 1080, H = 1350;
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  await document.fonts?.ready;
  ctx.fillStyle = '#F5F3EF'; ctx.fillRect(0, 0, W, H);
  // marca-página
  ctx.fillStyle = '#D62839';
  ctx.beginPath(); ctx.moveTo(950, 0); ctx.lineTo(1000, 0); ctx.lineTo(1000, 190); ctx.lineTo(975, 168); ctx.lineTo(950, 190); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#567451'; ctx.font = '500 26px "Geist Mono", monospace';
  ctx.fillText((p.who ? `${p.who} · ` : '') + 'RETROSPECTIVA DE LEITURA', 80, 120);
  ctx.fillStyle = '#161916'; ctx.font = '500 84px "Newsreader", Georgia, serif';
  ctx.fillText(p.title, 80, 230);
  const stats: [string, string][] = [
    [String(p.days), p.days === 1 ? 'dia de leitura' : 'dias de leitura'],
    [p.pages.toLocaleString('pt-BR'), 'páginas'],
    [String(p.finished.length), p.finished.length === 1 ? 'livro concluído' : 'livros concluídos'],
  ];
  stats.forEach(([n, l], i) => {
    const x = 80 + i * 320;
    ctx.fillStyle = '#161916'; ctx.font = '500 84px "Newsreader", Georgia, serif'; ctx.fillText(n, x, 380);
    ctx.fillStyle = '#4D554C'; ctx.font = '400 28px "Geist", sans-serif'; ctx.fillText(l, x, 424);
  });
  ctx.fillStyle = '#DFE2DB'; ctx.fillRect(80, 470, W - 160, 2);
  const books = p.finished.slice(0, 10);
  const cols = 5, cw = 164, ch = 246, gap = 25;
  const images = await Promise.all(books.map((e) => (e.work.cover_url ? loadImage(e.work.cover_url) : Promise.resolve(null))));
  books.forEach((e, i) => {
    const x = 80 + (i % cols) * (cw + gap), y = 520 + Math.floor(i / cols) * (ch + 34);
    const img = images[i];
    if (img) ctx.drawImage(img, x, y, cw, ch);
    else {
      ctx.fillStyle = ['#C7D3AD', '#DFE2DB', '#567451', '#D6D2C6'][i % 4]; ctx.fillRect(x, y, cw, ch);
      ctx.fillStyle = i % 4 === 2 ? '#F5F3EF' : '#161916'; ctx.font = '600 20px "Geist", sans-serif';
      wrapText(ctx, e.work.title, x + 14, y + 40, cw - 28, 25, 7);
    }
  });
  if (books.length === 0) {
    ctx.fillStyle = '#4D554C'; ctx.font = '400 34px "Geist", sans-serif';
    ctx.fillText('Cada página conta.', 80, 600);
  }
  if (p.finished.length > books.length) {
    ctx.fillStyle = '#4D554C'; ctx.font = '400 26px "Geist", sans-serif';
    ctx.fillText(`e mais ${p.finished.length - books.length}`, 80, 1110);
  }
  ctx.fillStyle = '#161916'; ctx.font = 'italic 500 46px "Newsreader", Georgia, serif';
  ctx.fillText('Estantes que se encontram.', 80, 1230);
  ctx.fillStyle = '#567451'; ctx.font = '500 26px "Geist Mono", monospace';
  ctx.fillText('coale.com.br', 80, 1280);
}

function Retro(p: { title: string; who?: string; days: number; pages: number; finished: Entry[]; onClose: () => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let alive = true;
    if (ref.current) drawRetro(ref.current, p).then(() => { if (alive) setReady(true); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.title]);
  const blob = () => new Promise<Blob | null>((resolve) => {
    try { ref.current!.toBlob(resolve, 'image/png'); } catch { resolve(null); }
  });
  async function share() {
    const b = await blob();
    if (!b) return toast('Não foi possível gerar a imagem');
    const file = new File([b], `coale-${p.title.toLowerCase().replace(/\s+/g, '-')}.png`, { type: 'image/png' });
    if (navigator.canShare?.({ files: [file] })) {
      try { await navigator.share({ files: [file], title: `Minha leitura em ${p.title}` }); return; } catch (e) {
        if (e instanceof DOMException && e.name === 'AbortError') return;
      }
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(b); a.download = file.name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    toast('Imagem salva');
  }
  return (
    <>
      <h2 className="h2">Retrospectiva · {p.title}</h2>
      <canvas ref={ref} className="retro" aria-label={`Retrospectiva de ${p.title}`} />
      <div className="foot">
        <button className="btn" onClick={p.onClose}>Fechar</button>
        <button className="btn primary" disabled={!ready} onClick={share}><Icon name="share" />Compartilhar imagem</button>
      </div>
    </>
  );
}

/** Linha "continuar lendo": capa, progresso e o botão de registrar. */
export function ReadingRow({ entry, onLog }: { entry: Entry; onLog?: () => void }) {
  const p = percentOf(entry);
  return (
    <div className="readrow">
      <Link to={`/obra/${entry.work.id}`}><Cover title={entry.work.title} authors={entry.work.authors} url={entry.work.cover_url} /></Link>
      <div>
        <Link to={`/obra/${entry.work.id}`} className="t"><b>{entry.work.title}</b><span>{entry.work.authors}</span></Link>
        <div className="bar"><i style={{ width: `${p ?? 0}%` }} /></div>
        <small className="muted">{progressLabel(entry)}</small>
      </div>
      {onLog && <button className="btn small" onClick={onLog}>Registrar</button>}
    </div>
  );
}
