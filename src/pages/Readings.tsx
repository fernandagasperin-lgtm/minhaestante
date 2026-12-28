import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { rpc, type Entry, type Goal, type GoalHistory, type GoalKind, type Overview, type ReadingLog, type Visibility } from '../lib/api';
import { useMe } from '../lib/auth';
import { Bar, Cover, ErrorNote, Icon, Loading, Seg, Sheet, WorkPicker, dayMonth, firstName, openLog, shortDate, toast, todayIso } from '../components/ui';
import { ReadingCalendar, ReadingRow } from '../components/Reading';
import { ChallengesTab } from './Challenges';
import { ClubsTab } from './Clubs';

export const VISIBILITY_LABEL: Record<Visibility, string> = { private: 'Só eu', friends: 'Amigos', public: 'Todos' };
const KINDS: { value: GoalKind; label: string; hint: string }[] = [
  { value: 'books', label: 'Livros concluídos', hint: 'Ler 12 livros no ano' },
  { value: 'pages', label: 'Total de páginas', hint: 'Ler 1.000 páginas até março' },
  { value: 'days_week', label: 'Frequência', hint: 'Ler quatro dias por semana' },
  { value: 'pages_day', label: 'Páginas por dia', hint: 'Ler 20 páginas por dia' },
  { value: 'work', label: 'Livro específico', hint: 'Terminar um livro até uma data' },
];
export const goalUnit = (g: Pick<Goal, 'kind' | 'target'>) => ({
  books: g.target === 1 ? 'livro' : 'livros', pages: 'páginas', days_week: 'dias nesta semana', pages_day: 'páginas hoje', work: '% do livro',
}[g.kind]);

type Draft = { id?: string; kind: GoalKind; name: string; target: string; work_id: string; starts_on: string; ends_on: string; visibility: Visibility };
function defaults(kind: GoalKind): Draft {
  const now = new Date();
  // Em dezembro, a meta anual já nasce para o ano seguinte.
  const y = now.getMonth() === 11 ? now.getFullYear() + 1 : now.getFullYear();
  const base = { kind, work_id: '', starts_on: todayIso(), ends_on: '', visibility: 'private' as Visibility };
  if (kind === 'books') return { ...base, name: `Ler 12 livros em ${y}`, target: '12', starts_on: now.getMonth() === 11 ? `${y}-01-01` : todayIso(), ends_on: `${y}-12-31` };
  if (kind === 'pages') return { ...base, name: 'Ler 1.000 páginas', target: '1000' };
  if (kind === 'days_week') return { ...base, name: 'Ler quatro dias por semana', target: '4' };
  if (kind === 'pages_day') return { ...base, name: 'Ler 20 páginas por dia', target: '20' };
  return { ...base, name: '', target: '100' };
}

function GoalSheet({ goal, onClose }: { goal: Goal | GoalKind | null; onClose: () => void }) {
  const qc = useQueryClient();
  const [d, setD] = useState<Draft>(defaults('books'));
  useEffect(() => {
    if (typeof goal === 'string') setD(defaults(goal));
    else if (goal) setD({ id: goal.id, kind: goal.kind, name: goal.name, target: String(goal.target), work_id: goal.work?.id ?? '',
      starts_on: goal.starts_on, ends_on: goal.ends_on ?? '', visibility: goal.visibility });
  }, [goal]);
  const lib = useQuery({ queryKey: ['library', 'me'], queryFn: () => rpc<Entry[]>('library'), enabled: !!goal && d.kind === 'work' });
  const books = (lib.data ?? []).filter((e) => e.status !== 'read');
  const save = useMutation({
    mutationFn: () => rpc<Goal>('save_goal', { p_goal: { ...d, target: Number(d.target), work_id: d.work_id || null } }),
    onSuccess: () => { toast(d.id ? 'Meta atualizada' : 'Meta criada'); qc.invalidateQueries(); onClose(); },
  });
  const remove = useMutation({
    mutationFn: () => rpc('delete_goal', { p_id: d.id }),
    onSuccess: () => { toast('Meta apagada'); qc.invalidateQueries(); onClose(); },
  });
  const set = (patch: Partial<Draft>) => { save.reset(); setD({ ...d, ...patch }); };
  return (
    <Sheet open={!!goal} onClose={onClose} label="Meta">
      <h2 className="h2">{d.id ? 'Editar meta' : 'Nova meta'}</h2>
      <form onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        {!d.id && (
          <label className="field">Tipo
            <select value={d.kind} onChange={(e) => setD(defaults(e.target.value as GoalKind))}>
              {KINDS.map((k) => <option key={k.value} value={k.value}>{k.label} — {k.hint}</option>)}
            </select>
          </label>
        )}
        {d.kind === 'work' && !d.id && (
          <label className="field">Livro
            <WorkPicker entries={books} value={d.work_id}
              onChange={(id) => set({ work_id: id, name: d.name || `Terminar ${books.find((b) => b.work.id === id)?.work.title ?? ''}`.trim() })} />
          </label>
        )}
        <label className="field">Nome
          <input value={d.name} maxLength={80} required onChange={(e) => set({ name: e.target.value })} />
        </label>
        {d.kind !== 'work' && (
          <label className="field">Quantidade ({goalUnit({ kind: d.kind, target: 2 }).replace(' nesta semana', ' por semana').replace(' hoje', ' por dia')})
            <input type="number" inputMode="numeric" min={1} max={d.kind === 'days_week' ? 7 : 1000000} value={d.target} required onChange={(e) => set({ target: e.target.value })} />
          </label>
        )}
        <div className="two">
          <label className="field">Começa em
            <input type="date" value={d.starts_on} required onChange={(e) => set({ starts_on: e.target.value })} />
          </label>
          <label className="field">Prazo <small className="muted">opcional</small>
            <input type="date" value={d.ends_on} min={d.starts_on} onChange={(e) => set({ ends_on: e.target.value })} />
          </label>
        </div>
        <label className="field">Quem vê
          <select value={d.visibility} onChange={(e) => set({ visibility: e.target.value as Visibility })}>
            <option value="private">Só eu</option>
            <option value="friends">Amigos</option>
            <option value="public">Todos</option>
          </select>
        </label>
        <ErrorNote error={save.error} />
        <div className="foot">
          {d.id
            ? <button type="button" className="btn danger" disabled={remove.isPending} onClick={() => remove.mutate()}><Icon name="trash" />Apagar</button>
            : <button type="button" className="btn" onClick={onClose}>Cancelar</button>}
          <button className="btn primary" disabled={save.isPending || (d.kind === 'work' && !d.work_id && !d.id)}>Salvar</button>
        </div>
      </form>
    </Sheet>
  );
}

const dayMs = 86400000;
const daysLeft = (iso: string) => Math.round((Date.parse(iso) - Date.parse(todayIso())) / dayMs);

const nf = (n: number, digits = 0) => n.toLocaleString('pt-BR', { maximumFractionDigits: digits });
const plural = (n: number, one: string, many: string) => `${nf(n, 1)} ${n === 1 ? one : many}`;

/**
 * Ritmo necessário até o prazo, sempre "tanto por dia" ou "tanto por semana".
 * Páginas: por dia (ou por semana, quando dá menos de uma por dia).
 * Livros: por semana (ou um a cada N semanas, quando dá menos de um por semana).
 */
export function rhythm(unit: 'pages' | 'books' | 'days' | 'percent', left: number, startsOn: string, endsOn: string | null): string | null {
  if (left <= 0 || !endsOn || endsOn < todayIso()) return null;
  const from = startsOn > todayIso() ? startsOn : todayIso();
  const days = Math.round((Date.parse(endsOn) - Date.parse(from)) / dayMs) + 1;
  const weeks = days / 7;
  if (unit === 'pages') {
    const perDay = left / days;
    return perDay >= 1 ? `${plural(Math.ceil(perDay), 'página', 'páginas')} por dia` : `${plural(Math.ceil(left / weeks), 'página', 'páginas')} por semana`;
  }
  if (unit === 'percent') return `${Math.ceil(left / days)}% do livro por dia`;
  if (unit === 'days') return left >= days ? 'ler todos os dias' : `ler ${plural(Math.min(7, Math.ceil(left / weeks)), 'dia', 'dias')} por semana`;
  // livros
  if (days < 7) return `${plural(left, 'livro', 'livros')} em ${plural(days, 'dia', 'dias')}`;
  const perWeek = left / weeks;
  if (perWeek >= 1) return `${plural(Math.ceil(perWeek * 10) / 10, 'livro', 'livros')} por semana`;
  return `1 livro a cada ${plural(Math.floor(weeks / left), 'semana', 'semanas')}`;
}

/** O ritmo que falta para cumprir a meta, em uma frase. */
export function pace(g: Goal): string | null {
  const left = g.target - g.value;
  if (left <= 0) return null;
  if (g.kind === 'days_week') return `${left === 1 ? 'Falta 1 dia' : `Faltam ${left} dias`} nesta semana`;
  if (g.kind === 'pages_day') return `${left === 1 ? 'Falta 1 página' : `Faltam ${left} páginas`} hoje`;
  return rhythm(g.kind === 'pages' ? 'pages' : g.kind === 'work' ? 'percent' : 'books', left, g.starts_on, g.ends_on);
}

function deadline(g: Goal) {
  if (g.starts_on > todayIso()) return `começa em ${shortDate(g.starts_on)}`;
  if (!g.ends_on) return 'sem prazo';
  const n = daysLeft(g.ends_on);
  if (n < 0) return `encerrou em ${shortDate(g.ends_on)}`;
  return n === 0 ? 'termina hoje' : `até ${shortDate(g.ends_on)} · ${n === 1 ? 'falta 1 dia' : `faltam ${n} dias`}`;
}

export function GoalCard({ goal, onOpen }: { goal: Goal; onOpen?: () => void }) {
  const done = goal.value >= goal.target;
  const rhythm = pace(goal);
  const inner = (
    <>
      <div className="cardhead"><b>{goal.name}</b>{done && <span className="muted small">cumprida</span>}</div>
      <p className="big"><b className="ed num">{goal.value.toLocaleString('pt-BR')}</b> de {goal.target.toLocaleString('pt-BR')} {goalUnit(goal)}</p>
      <Bar value={goal.value} total={goal.target} steps={goal.kind === 'books' || goal.kind === 'days_week'} />
      <small className="muted">{rhythm && <span className="pace">{rhythm}</span>}{deadline(goal)}</small>
    </>
  );
  return onOpen
    ? <button className={`card goal ${done ? 'done' : ''}`} onClick={onOpen}>{inner}</button>
    : <article className={`card goal ${done ? 'done' : ''}`}>{inner}</article>;
}

/** Uma meta por dentro: progresso, prazo, ritmo e o que já contou. */
function GoalDetail({ goal, onClose, onEdit }: { goal: Goal | null; onClose: () => void; onEdit: (g: Goal) => void }) {
  const hist = useQuery({ queryKey: ['goal', goal?.id, 'history'], queryFn: () => rpc<GoalHistory>('goal_history', { p_id: goal!.id }), enabled: !!goal });
  const g = hist.data?.goal ?? goal;
  const days = hist.data?.days ?? [];
  const books = hist.data?.books ?? [];
  return (
    <Sheet open={!!goal} onClose={onClose} label="Meta">
      {g && (
        <>
          <h2 className="h2">{g.name}</h2>
          <p className="big" style={{ marginTop: 14 }}><b className="ed num">{g.value.toLocaleString('pt-BR')}</b> de {g.target.toLocaleString('pt-BR')} {goalUnit(g)}</p>
          <Bar value={g.value} total={g.target} steps={g.kind === 'books' || g.kind === 'days_week'} />
          <div className="facts">
            <p><span>Prazo</span>{deadline(g)}</p>
            <p><span>Ritmo necessário</span>{g.value >= g.target ? 'Meta cumprida' : pace(g) ?? 'Livre, sem prazo'}</p>
            <p><span>Desde</span>{shortDate(g.starts_on)}</p>
            <p><span>Quem vê</span>{VISIBILITY_LABEL[g.visibility]}</p>
          </div>
          <div className="hist">
            <span className="label">Histórico</span>
            {hist.isLoading && <Loading />}
            <ErrorNote error={hist.error} />
            {hist.isSuccess && days.length === 0 && books.length === 0 && <p className="muted small" style={{ padding: '10px 0' }}>Nada contou ainda para esta meta.</p>}
            {days.map((d) => <div key={d.d}><b>{dayMonth(d.d)}</b><span className="num">{d.pages > 0 ? `${d.pages.toLocaleString('pt-BR')} ${d.pages === 1 ? 'página' : 'páginas'}` : 'leitura registrada'}</span></div>)}
            {books.map((b) => (
              <div key={b.work.id}>
                <Link to={`/obra/${b.work.id}`} className="ctx" onClick={onClose}><Cover title={b.work.title} authors={b.work.authors} url={b.work.cover_url} /><p>{b.work.title}<span>{b.work.authors}</span></p></Link>
                <span className="num">{shortDate(b.finished_on)}</span>
              </div>
            ))}
          </div>
          <div className="foot">
            <button className="btn" onClick={() => onEdit(g)}>Editar</button>
            <button className="btn primary" onClick={() => { onClose(); openLog(g.work?.id); }}><Icon name="book" />Registrar leitura</button>
          </div>
        </>
      )}
    </Sheet>
  );
}

function Goals({ startNew }: { startNew: boolean }) {
  const goals = useQuery({ queryKey: ['goals', 'me'], queryFn: () => rpc<Goal[]>('goals') });
  const [editing, setEditing] = useState<Goal | GoalKind | null>(startNew ? 'books' : null);
  const [open, setOpen] = useState<Goal | null>(null);
  const none = goals.data?.length === 0;
  return (
    <>
      {!none && (
        <div className="tabhead">
          <button className="btn primary" onClick={() => setEditing('books')}><Icon name="plus" />Nova meta</button>
        </div>
      )}
      {goals.isLoading && <Loading />}
      <ErrorNote error={goals.error} />
      {none && (
        <div className="suggest">
          <p>Comece por uma destas.</p>
          {KINDS.map((k) => <button key={k.value} onClick={() => setEditing(k.value)}><span>{k.hint}<small>{k.label}</small></span><Icon name="next" /></button>)}
        </div>
      )}
      <div className="cards">
        {goals.data?.map((g) => <GoalCard key={g.id} goal={g} onOpen={() => setOpen(g)} />)}
      </div>
      <GoalDetail goal={open} onClose={() => setOpen(null)} onEdit={(g) => { setOpen(null); setEditing(g); }} />
      <GoalSheet goal={editing} onClose={() => setEditing(null)} />
    </>
  );
}

function LogEdit({ log, percent, onClose }: { log: ReadingLog | null; percent?: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const [date, setDate] = useState('');
  const [pages, setPages] = useState('');
  const [note, setNote] = useState('');
  useEffect(() => { if (log) { setDate(log.logged_on); setPages(String(log.pages)); setNote(log.note ?? ''); } }, [log]);
  const done = (msg: string) => { toast(msg); qc.invalidateQueries(); onClose(); };
  const save = useMutation({
    mutationFn: () => rpc('update_log', { p_id: log!.id, p_patch: { logged_on: date, pages: Number(pages) || 0, note } }),
    onSuccess: () => done('Registro corrigido'),
  });
  const remove = useMutation({ mutationFn: () => rpc('delete_log', { p_id: log!.id }), onSuccess: () => done('Registro apagado') });
  return (
    <Sheet open={!!log} onClose={onClose} label="Corrigir registro">
      <h2 className="h2">Corrigir registro</h2>
      {log && <p className="muted small" style={{ marginTop: 4 }}>{log.work?.title} · {percent ? `até ${log.page}%` : `até a página ${log.page}`}</p>}
      <form onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <div className="two">
          <label className="field">Dia<input type="date" value={date} max={todayIso()} required onChange={(e) => setDate(e.target.value)} /></label>
          <label className="field">Páginas lidas<input type="number" inputMode="numeric" min={0} value={pages} onChange={(e) => setPages(e.target.value)} /></label>
        </div>
        <label className="field">Anotação<textarea value={note} maxLength={500} rows={2} onChange={(e) => setNote(e.target.value)} /></label>
        <ErrorNote error={save.error ?? remove.error} />
        <div className="foot">
          <button type="button" className="btn danger" disabled={remove.isPending} onClick={() => remove.mutate()}><Icon name="trash" />Apagar</button>
          <button className="btn primary" disabled={save.isPending}>Salvar</button>
        </div>
      </form>
    </Sheet>
  );
}

function Overview_() {
  const me = useMe();
  const year = new Date().getFullYear();
  const over = useQuery({ queryKey: ['overview', 'me', year], queryFn: () => rpc<Overview | null>('reading_overview', { p_username: null, p_year: year }) });
  const [fix, setFix] = useState<ReadingLog | null>(null);
  const reading = over.data?.reading ?? [];
  const logs = over.data?.logs ?? [];
  const pct = new Set([...(over.data?.reading ?? []), ...(over.data?.finished ?? [])].filter((e) => e.unit === 'percent').map((e) => e.work.id));
  return (
    <div className="readgrid">
      <div>
        <section className="card">
          <div className="cardhead"><span className="label">Lendo agora</span><Link to="/biblioteca" className="more">Minha estante</Link></div>
          {over.isLoading && <Loading />}
          {over.isSuccess && reading.length === 0 && (
            <p className="muted small" style={{ padding: '8px 0' }}>Nenhum livro em andamento. <Link to="/buscar" className="link">Buscar um livro</Link></p>
          )}
          {reading.map((e) => <ReadingRow key={e.work.id} entry={e} onLog={() => openLog(e.work.id)} />)}
        </section>
        <section className="card" style={{ marginTop: 40 }}>
          <div className="cardhead"><span className="label">Registros recentes</span></div>
          {logs.length === 0 && <p className="muted small" style={{ padding: '8px 0' }}>Nenhum registro ainda. <button className="link" onClick={() => openLog()}>Registrar leitura</button></p>}
          {logs.map((l) => (
            <button key={l.id} className="logrow" onClick={() => setFix(l)}>
              <time className="num">{dayMonth(l.logged_on)}</time>
              <span><b>{l.work?.title ?? 'Livro'}</b>{l.note && <small>{l.note}</small>}</span>
              <em className="num">{l.pages > 0 ? `+${l.pages} pág.` : `até ${l.page}${pct.has(l.work?.id ?? '') ? '%' : ''}`}</em>
            </button>
          ))}
        </section>
      </div>
      <ReadingCalendar name={firstName(me)} />
      <LogEdit log={fix} percent={pct.has(fix?.work?.id ?? '')} onClose={() => setFix(null)} />
    </div>
  );
}

type Tab = 'geral' | 'metas' | 'desafios' | 'clubes';
export default function Readings() {
  const [params, setParams] = useSearchParams();
  const raw = params.get('aba');
  const tab: Tab = raw === 'metas' || raw === 'desafios' || raw === 'clubes' ? raw : 'geral';
  return (
    <>
      <div className="head">
        <h1 className="h1">Leituras</h1>
      </div>
      <div className="shelfbar">
        <Seg className="scrollx" label="Seções" value={tab} onChange={(v) => setParams(v === 'geral' ? {} : { aba: v }, { replace: true })}
          options={[{ value: 'geral', label: 'Calendário' }, { value: 'metas', label: 'Metas' }, { value: 'desafios', label: 'Desafios' }, { value: 'clubes', label: 'Clubes' }]} />
      </div>
      {tab === 'geral' && <Overview_ />}
      {tab === 'metas' && <Goals startNew={params.get('nova') === '1'} />}
      {tab === 'desafios' && <ChallengesTab />}
      {tab === 'clubes' && <ClubsTab />}
    </>
  );
}
