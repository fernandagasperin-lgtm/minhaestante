import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Icon, type IconName } from './ui';

/*
 * Os controles que abrem algo: popover, seletor de valor, datas.
 * Todos fecham ao clicar fora ou com Escape e abrem do mesmo jeito (ver .pop no CSS).
 */

const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const WEEK = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'];
const pad = (n: number) => String(n).padStart(2, '0');
const iso = (y: number, m: number, d: number) => `${y}-${pad(m + 1)}-${pad(d)}`;
const today = () => { const d = new Date(); return iso(d.getFullYear(), d.getMonth(), d.getDate()); };
/** "28 dez 2026" */
export const dateLabel = (v: string) => { const [y, m, d] = v.split('-').map(Number); return `${d} ${MONTHS[m - 1].slice(0, 3)} ${y}`; };

const isPhone = () => window.matchMedia('(max-width: 640px)').matches;

/**
 * Painel ancorado a um elemento. No celular vira folha inferior (a menos que `sheet` seja falso).
 */
export function Popover({ anchor, open, onClose, children, label, align = 'start', width, sheet = true, className }: {
  anchor: HTMLElement | null; open: boolean; onClose: () => void; children: ReactNode; label: string;
  align?: 'start' | 'end'; width?: number; sheet?: boolean; className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number; up: boolean } | null>(null);
  const asSheet = sheet && open && isPhone();

  useLayoutEffect(() => {
    if (!open || !anchor || asSheet) { setPos(null); return; }
    const place = () => {
      const r = anchor.getBoundingClientRect();
      const el = ref.current;
      const w = el?.offsetWidth ?? width ?? 240;
      const h = el?.offsetHeight ?? 0;
      const below = window.innerHeight - r.bottom;
      const up = h + 14 > below && r.top > below;
      const left = Math.max(8, Math.min(window.innerWidth - w - 8, align === 'end' ? r.right - w : r.left));
      setPos({ left, top: up ? Math.max(8, r.top - h - 6) : r.bottom + 6, up });
    };
    place();
    // O painel só tem tamanho depois de desenhado: mede de novo.
    const raf = requestAnimationFrame(place);
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => { cancelAnimationFrame(raf); window.removeEventListener('resize', place); window.removeEventListener('scroll', place, true); };
  }, [open, anchor, align, width, asSheet]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation(); // fecha só o que está por cima, não o diálogo de baixo
      onClose();
      anchor?.focus();
    };
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (ref.current?.contains(t) || anchor?.contains(t)) return;
      onClose();
    };
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('pointerdown', onDown, true);
    return () => { window.removeEventListener('keydown', onKey, true); window.removeEventListener('pointerdown', onDown, true); };
  }, [open, onClose, anchor]);

  if (!open) return null;
  return createPortal(
    <>
      {asSheet && <div className="popveil" />}
      <div ref={ref} role="dialog" aria-label={label}
        className={`pop ${asSheet ? 'assheet' : ''} ${pos?.up ? 'up' : ''} ${className ?? ''}`}
        style={asSheet ? undefined : { left: pos?.left ?? -9999, top: pos?.top ?? 0, width }}>
        {asSheet && <div className="grab" />}
        {children}
      </div>
    </>,
    document.body,
  );
}

/** Estado de um popover preso ao próprio botão. */
function useAnchored() {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [open, setOpen] = useState(false);
  return { anchor, setAnchor, open, setOpen, close: () => setOpen(false) };
}

/** Move o foco entre as opções com as setas. */
function arrowNav(e: React.KeyboardEvent<HTMLElement>) {
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
  const items = [...e.currentTarget.querySelectorAll<HTMLElement>('[role="option"]:not(:disabled)')];
  if (!items.length) return;
  e.preventDefault();
  const i = items.indexOf(document.activeElement as HTMLElement);
  items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus();
}

export type Option<T> = { value: T; label: string; hint?: string };

/**
 * Seletor de um valor: botão compacto que abre a lista, com um check na opção escolhida.
 * `search` acrescenta um campo para filtrar (anos, livros).
 */
export function Select<T extends string | number>({ value, options, onChange, label, placeholder = 'Escolher', search, disabled, align, className, icon, quiet, width }: {
  value: T | null; options: Option<T>[]; onChange: (v: T) => void; label: string; placeholder?: string;
  search?: string; disabled?: boolean; align?: 'start' | 'end'; className?: string; icon?: IconName; quiet?: boolean; width?: number;
}) {
  const p = useAnchored();
  const [q, setQ] = useState('');
  const listRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const current = options.find((o) => o.value === value);
  const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const shown = q ? options.filter((o) => norm(o.label).includes(norm(q))) : options;
  useEffect(() => {
    if (!p.open) { setQ(''); return; }
    const el = listRef.current;
    const on = el?.querySelector<HTMLElement>('[aria-selected="true"]');
    on?.scrollIntoView({ block: 'center' });
    // O painel nasce invisível até ser posicionado; o foco só pega no quadro seguinte.
    const t = window.setTimeout(() => {
      if (search) searchRef.current?.focus();
      else (on ?? el?.querySelector<HTMLElement>('[role="option"]'))?.focus();
    }, 40);
    return () => window.clearTimeout(t);
  }, [p.open, search]);
  const pick = (v: T) => { onChange(v); p.close(); p.anchor?.focus(); };
  return (
    <>
      <button ref={p.setAnchor} type="button" className={`selectbtn ${quiet ? 'quiet' : ''} ${current ? '' : 'empty'} ${className ?? ''}`} disabled={disabled}
        aria-haspopup="listbox" aria-expanded={p.open} aria-label={`${label}: ${current?.label ?? placeholder}`} onClick={() => p.setOpen(!p.open)}>
        {icon && <Icon name={icon} />}<span>{current?.label ?? placeholder}</span><Icon name="down" className="chev" />
      </button>
      <Popover anchor={p.anchor} open={p.open} onClose={p.close} label={label} align={align} width={width} className="listpop">
        {search && (
          <input ref={searchRef} className="popsearch" value={q} placeholder={search} aria-label={search} inputMode={typeof value === 'number' || options.every((o) => typeof o.value === 'number') ? 'numeric' : undefined}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') { e.preventDefault(); if (shown[0]) pick(shown[0].value); }
              if (e.key === 'ArrowDown') { e.preventDefault(); listRef.current?.querySelector<HTMLElement>('[role="option"]')?.focus(); }
            }} />
        )}
        <div ref={listRef} className="poplist" role="listbox" aria-label={label} onKeyDown={arrowNav}>
          {shown.map((o) => (
            <button key={String(o.value)} type="button" role="option" aria-selected={o.value === value} onClick={() => pick(o.value)}>
              <span>{o.label}{o.hint && <small>{o.hint}</small>}</span>
              {o.value === value && <Icon name="check" />}
            </button>
          ))}
          {shown.length === 0 && <p className="popempty">Nada encontrado</p>}
        </div>
      </Popover>
    </>
  );
}

/** Ano no alto, doze meses embaixo. */
function MonthGrid({ year, month, onPick, max, onYear }: {
  year: number; month: number | null; onPick: (m: number) => void; max?: { y: number; m: number }; onYear: (y: number) => void;
}) {
  return (
    <div className="monthpick">
      <div className="calnav">
        <button type="button" className="iconbtn" onClick={() => onYear(year - 1)} aria-label="Ano anterior"><Icon name="back" /></button>
        <b className="num">{year}</b>
        <button type="button" className="iconbtn" onClick={() => onYear(year + 1)} disabled={!!max && year >= max.y} aria-label="Próximo ano"><Icon name="next" /></button>
      </div>
      <div className="months">
        {MONTHS.map((n, i) => (
          <button key={n} type="button" className={month === i ? 'on' : ''} aria-pressed={month === i}
            disabled={!!max && (year > max.y || (year === max.y && i > max.m))} onClick={() => onPick(i)}>{n.slice(0, 3)}</button>
        ))}
      </div>
    </div>
  );
}

/** Título de mês que abre o seletor de mês e ano (as setas ao lado continuam valendo). */
export function MonthButton({ year, month, onChange, max, children, className }: {
  year: number; month: number; onChange: (y: number, m: number) => void; max?: { y: number; m: number }; children: ReactNode; className?: string;
}) {
  const p = useAnchored();
  const [y, setY] = useState(year);
  useEffect(() => { if (p.open) setY(year); }, [p.open, year]);
  return (
    <>
      <button ref={p.setAnchor} type="button" className={`monthbtn ${className ?? ''}`} aria-haspopup="dialog" aria-expanded={p.open} onClick={() => p.setOpen(!p.open)}>
        {children}<Icon name="down" className="chev" />
      </button>
      <Popover anchor={p.anchor} open={p.open} onClose={p.close} label="Escolher mês e ano" width={264} className="calpop">
        <MonthGrid year={y} month={y === year ? month : null} max={max} onYear={setY} onPick={(m) => { onChange(y, m); p.close(); }} />
      </Popover>
    </>
  );
}

function Days({ view, setView, isOn, inRange, onPick, min, max }: {
  view: { y: number; m: number }; setView: (v: { y: number; m: number }) => void;
  isOn: (d: string) => boolean; inRange?: (d: string) => boolean; onPick: (d: string) => void; min?: string; max?: string;
}) {
  const [months, setMonths] = useState(false);
  const first = new Date(view.y, view.m, 1).getDay();
  const count = new Date(view.y, view.m + 1, 0).getDate();
  const now = today();
  const move = (by: number) => { const d = new Date(view.y, view.m + by, 1); setView({ y: d.getFullYear(), m: d.getMonth() }); };
  if (months) return <MonthGrid year={view.y} month={view.m} onYear={(y) => setView({ y, m: view.m })} onPick={(m) => { setView({ y: view.y, m }); setMonths(false); }} />;
  return (
    <div className="daypick">
      <div className="calnav">
        <button type="button" className="iconbtn" onClick={() => move(-1)} aria-label="Mês anterior"><Icon name="back" /></button>
        <button type="button" className="monthbtn" onClick={() => setMonths(true)}>{MONTHS[view.m]} {view.y}</button>
        <button type="button" className="iconbtn" onClick={() => move(1)} aria-label="Próximo mês"><Icon name="next" /></button>
      </div>
      <div className="days" role="grid">
        {WEEK.map((w, i) => <i key={i} aria-hidden="true">{w}</i>)}
        {Array.from({ length: first }, (_, i) => <span key={`b${i}`} />)}
        {Array.from({ length: count }, (_, i) => {
          const d = iso(view.y, view.m, i + 1);
          return (
            <button key={d} type="button" disabled={(!!min && d < min) || (!!max && d > max)} aria-pressed={isOn(d)}
              className={`${isOn(d) ? 'on' : ''} ${inRange?.(d) ? 'in' : ''} ${d === now ? 'today' : ''}`} onClick={() => onPick(d)}>{i + 1}</button>
          );
        })}
      </div>
    </div>
  );
}

const viewOf = (v: string | null | undefined) => { const [y, m] = (v || today()).split('-').map(Number); return { y, m: m - 1 }; };

/** Uma data. `clearLabel` oferece deixar vazio (ex.: "Sem prazo"). */
export function DateField({ value, onChange, min, max, label, clearLabel, placeholder = 'Escolher data', disabled, align }: {
  value: string; onChange: (v: string) => void; min?: string; max?: string; label: string;
  clearLabel?: string; placeholder?: string; disabled?: boolean; align?: 'start' | 'end';
}) {
  const p = useAnchored();
  const [view, setView] = useState(viewOf(value));
  useEffect(() => { if (p.open) setView(viewOf(value || (min && min > today() ? min : null))); }, [p.open, value, min]);
  const now = today();
  const canToday = (!min || now >= min) && (!max || now <= max);
  return (
    <>
      <button ref={p.setAnchor} type="button" className={`selectbtn datebtn ${value ? '' : 'empty'}`} disabled={disabled}
        aria-haspopup="dialog" aria-expanded={p.open} aria-label={`${label}: ${value ? dateLabel(value) : placeholder}`} onClick={() => p.setOpen(!p.open)}>
        <Icon name="calendar" /><span>{value ? dateLabel(value) : placeholder}</span>
      </button>
      <Popover anchor={p.anchor} open={p.open} onClose={p.close} label={label} width={264} align={align} className="calpop">
        <Days view={view} setView={setView} min={min} max={max} isOn={(d) => d === value} onPick={(d) => { onChange(d); p.close(); }} />
        {(canToday || clearLabel) && (
          <div className="popfoot">
            {canToday ? <button type="button" onClick={() => { onChange(now); p.close(); }}>Hoje</button> : <span />}
            {clearLabel && value && <button type="button" onClick={() => { onChange(''); p.close(); }}>{clearLabel}</button>}
          </div>
        )}
      </Popover>
    </>
  );
}

/** Um intervalo: primeiro toque marca o início, o segundo marca o fim. */
export function DateRangeField({ start, end, onChange, min, label }: {
  start: string; end: string; onChange: (start: string, end: string) => void; min?: string; label: string;
}) {
  const p = useAnchored();
  const [view, setView] = useState(viewOf(start));
  const [from, setFrom] = useState<string | null>(null); // início já escolhido, aguardando o fim
  useEffect(() => { if (p.open) { setView(viewOf(start)); setFrom(null); } }, [p.open, start]);
  const a = from ?? start;
  const b = from ? '' : end;
  const pick = (d: string) => {
    if (!from) { setFrom(d); return; }
    const [s, e] = d < from ? [d, from] : [from, d];
    onChange(s, e);
    p.close();
  };
  return (
    <>
      <button ref={p.setAnchor} type="button" className={`selectbtn datebtn wide ${start && end ? '' : 'empty'}`}
        aria-haspopup="dialog" aria-expanded={p.open} aria-label={`${label}: ${start && end ? `${dateLabel(start)} a ${dateLabel(end)}` : 'escolher'}`} onClick={() => p.setOpen(!p.open)}>
        <Icon name="calendar" /><span>{start && end ? `${dateLabel(start)} – ${dateLabel(end)}` : 'Escolher período'}</span>
      </button>
      <Popover anchor={p.anchor} open={p.open} onClose={p.close} label={label} width={264} className="calpop">
        <Days view={view} setView={setView} min={min} isOn={(d) => d === a || d === b} inRange={(d) => !!a && !!b && d > a && d < b} onPick={pick} />
        <p className="pophint">{from ? `Início em ${dateLabel(from)}. Agora o último dia.` : 'Toque no primeiro dia.'}</p>
      </Popover>
    </>
  );
}
