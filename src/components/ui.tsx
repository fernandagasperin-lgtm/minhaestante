import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Link, useNavigate } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Select } from './pickers';
import { rpc, type Entry, type Patch, type Person, type Status, type WorkCard } from '../lib/api';

/* Ícones de traço único, no estilo Lucide (licença ISC). */
export const ICONS = {
  home: 'M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z',
  search: 'M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM21 21l-4.3-4.3',
  library: 'M5 4v16M10 4v16M15 5l4 15',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0',
  chat: 'M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.9A8 8 0 1 1 21 12z',
  plus: 'M12 5v14M5 12h14',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  x: 'M6 6l12 12M18 6 6 18',
  back: 'M15 5l-7 7 7 7',
  up: 'M12 19V5M6 11l6-6 6 6',
  open: 'M12 7c-2-1.4-4.6-2-8-2v13c3.4 0 6 .6 8 2 2-1.4 4.6-2 8-2V5c-3.4 0-6 .6-8 2zM12 7v13',
  mark: 'M6 4h12v17l-6-4.5L6 21z',
  box: 'M4 8l8-4 8 4v8l-8 4-8-4zM4 8l8 4 8-4M12 12v8',
  sun: 'M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4',
  moon: 'M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z',
  gear: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19 12l2-1.5-2-3.4-2.3.9-1.7-1L14.6 4h-4l-.4 2.5-1.7 1-2.3-.9-2 3.4L6 12l-1.8 1.5 2 3.4 2.3-.9 1.7 1 .4 2.5h4l.4-2.5 1.7-1 2.3.9 2-3.4z',
  share: 'M12 15V3.5M7.5 7.5 12 3l4.5 4.5M5 12.5V19a1.5 1.5 0 0 0 1.5 1.5h11A1.5 1.5 0 0 0 19 19v-6.5',
  users: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20a6.5 6.5 0 0 1 13 0M16 4.3a3.5 3.5 0 0 1 0 6.4M18 14.2a6.5 6.5 0 0 1 3.5 5.8',
  out: 'M9 4H5v16h4M16 8l4 4-4 4M20 12H9',
  grid: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
  dense: 'M4 4h4v4H4zM10 4h4v4h-4zM16 4h4v4h-4zM4 10h4v4H4zM10 10h4v4h-4zM16 10h4v4h-4zM4 16h4v4H4zM10 16h4v4h-4zM16 16h4v4h-4z',
  lock: 'M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3',
  upload: 'M12 16V5M7 10l5-5 5 5M5 19h14',
  barcode: 'M4 6v12M8 6v12M11 6v12M15 6v12M18 6v12M20.5 6v12',
  eye: 'M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  eyeoff: 'M3 3l18 18M10.6 5.1A10.6 10.6 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-3 3.9M6.5 6.6A16.6 16.6 0 0 0 2 12s3.6 7 10 7a10 10 0 0 0 4.6-1.1M9.9 9.9a3 3 0 0 0 4.2 4.2',
  merge: 'M6 4v6a6 6 0 0 0 6 6h6M14 12l4 4-4 4M6 4v16',
  book: 'M12 7v14 M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z',
  calendar: 'M8 2v4 M16 2v4 M3 10h18 M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z',
  target: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20z M12 6a6 6 0 1 0 0 12 6 6 0 0 0 0-12z M12 10a2 2 0 1 0 0 4 2 2 0 0 0 0-4z',
  flag: 'M4 22V4 M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1',
  star: 'M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z',
  trash: 'M3 6h18 M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6 M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2',
  next: 'M9 18l6-6-6-6',
  down: 'M6 9l6 6 6-6',
  copy: 'M9 9h10a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1V10a1 1 0 0 1 1-1z M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1',
  camera: 'M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z M12 16.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z',
  file: 'M14 3H7a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1V7z M14 3v4h4 M9 13h6 M9 17h6',
  list: 'M8 6h12 M8 12h12 M8 18h12 M4 6h.01 M4 12h.01 M4 18h.01',
  image: 'M4 5h16a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z M3 16l5-5 4 4 3-3 6 6 M8.5 9.5h.01',
  smile: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM8.5 14.5a4.5 4.5 0 0 0 7 0M9 9.5v.5M15 9.5v.5',
  bookplus: 'M12 7v14 M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z',
} as const;
export type IconName = keyof typeof ICONS;

export function Icon({ name, className }: { name: IconName; className?: string }) {
  return <svg className={`ico ${className ?? ''}`} viewBox="0 0 24 24" aria-hidden="true"><path d={ICONS[name]} /></svg>;
}

/**
 * Lettering da coalé. Traço único de 6 unidades; as curvas ultrapassam levemente
 * a linha de base e a altura-x em relação às hastes (compensação óptica), as
 * terminações do "c" e do "e" abrem no mesmo ângulo e o acento alinha com o topo do "l".
 */
export function Lettering({ className }: { className?: string }) {
  return (
    <svg className={`lettering ${className ?? ''}`} viewBox="0 0 173 58" role="img" aria-label="coalé" xmlns="http://www.w3.org/2000/svg">
      <g fill="none" stroke="currentColor" strokeWidth="6" strokeLinecap="butt">
        <path d="M32.61 26.15A16 16 0 1 0 32.61 45.85" />
        <circle cx="57" cy="36" r="16" />
        <circle cx="98.2" cy="36" r="16" />
        <path d="M114.2 17.6V54.4M126.6 4V54.4" />
        <path d="M165.61 45.85A16 16 0 1 1 169 36H137" />
      </g>
      <path fill="currentColor" stroke="currentColor" strokeWidth="1" strokeLinejoin="round" d="M149 11.5H156L163 4.5H156Z" />
    </svg>
  );
}

export function useMedia(query: string) {
  const [match, setMatch] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const m = window.matchMedia(query);
    const on = () => setMatch(m.matches);
    on(); m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, [query]);
  return match;
}

const hashOf = (s: string) => [...s].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);

/** Capa na proporção real da imagem. Sem imagem (ou enquanto ela não chega), uma capa tipográfica com título e autor. */
export function Cover({ title, authors, url, size }: { title: string; authors?: string; url?: string | null; size?: 'sm' | 'lg' }) {
  const [loaded, setLoaded] = useState<string | null>(null);
  const [broken, setBroken] = useState<string | null>(null);
  const none = !url || broken === url;
  return (
    <span className={`cover ${size ?? ''} nc${hashOf(title) % 4} ${none ? 'none' : loaded === url ? 'has' : 'none wait'}`}>
      {(none || loaded !== url) && <span className="fb"><b>{title}</b>{authors && <em>{authors}</em>}</span>}
      {!none && (
        <img src={url!} alt={`Capa de ${title}`} loading="lazy" onError={() => setBroken(url!)}
          onLoad={(e) => (e.currentTarget.naturalWidth < 10 ? setBroken(url!) : setLoaded(url!))} />
      )}
    </span>
  );
}

export function Avatar({ person, size }: { person: Pick<Person, 'display_name' | 'avatar_url'>; size?: number }) {
  const initials = person.display_name.split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
  const style = (size ? { '--s': `${size}px` } : {}) as React.CSSProperties;
  return (
    <span className={`av nc${hashOf(person.display_name) % 4}`} style={style} aria-hidden="true">
      {person.avatar_url ? <img src={person.avatar_url} alt="" /> : initials}
    </span>
  );
}

export function Avatars({ people, size = 24, max = 3 }: { people: Pick<Person, 'id' | 'display_name' | 'avatar_url'>[]; size?: number; max?: number }) {
  return (
    <span className="avs" style={{ '--s': `${size}px` } as React.CSSProperties}>
      {people.slice(0, max).map((p) => <Avatar key={p.id} person={p} size={size} />)}
      {people.length > max && <span className="av more">+{people.length - max}</span>}
    </span>
  );
}

export const firstName = (p: Pick<Person, 'display_name'>) => p.display_name.split(/\s+/)[0];
export const namesOf = (people: Pick<Person, 'display_name'>[]) =>
  people.length === 1 ? firstName(people[0])
    : people.length === 2 ? `${firstName(people[0])} e ${firstName(people[1])}`
    : `${firstName(people[0])}, ${firstName(people[1])} e mais ${people.length - 2}`;

const MARK_ICON: Record<Status | 'own', IconName> = { read: 'check', reading: 'open', want: 'mark', own: 'box' };
/** Sinal do estado de leitura. Sempre acompanha texto; nunca é a única informação. */
export function Mark({ state }: { state: Status | 'own' }) {
  return <span className={`mark ${state}`}><Icon name={MARK_ICON[state]} /></span>;
}
export const SHORT_LABEL: Record<Status, string> = { read: 'Lido', reading: 'Lendo', want: 'Quero ler' };
export const statusIcon = (s: Status | null): IconName => (s ? MARK_ICON[s] : 'plus');

/** Seletor segmentado com o marcador que desliza até a opção escolhida. */
export function Seg<T extends string>({ options, value, onChange, className, label, disabled }: {
  options: { value: T; label: ReactNode; count?: number; title?: string }[]; value: T | null; onChange: (v: T) => void;
  className?: string; label?: string; disabled?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [thumb, setThumb] = useState<{ x: number; w: number } | null>(null);
  const key = options.map((o) => `${o.value}${o.count ?? ''}`).join();
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const on = el.querySelector<HTMLElement>('button.on');
      setThumb(on ? { x: on.offsetLeft, w: on.offsetWidth } : null);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [value, key]);
  return (
    <div ref={ref} className={`seg ${className ?? ''}`} role="group" aria-label={label}>
      <span className="thumb" style={thumb ? { width: thumb.w, transform: `translateX(${thumb.x}px)` } : { opacity: 0 }} />
      {options.map((o) => (
        <button key={o.value} type="button" className={value === o.value ? 'on' : ''} aria-pressed={value === o.value}
          aria-label={o.title} disabled={disabled} onClick={() => onChange(o.value)}>
          {o.label}{o.count != null && <small className="num">{o.count}</small>}
        </button>
      ))}
    </div>
  );
}

/** Diálogo no computador, folha inferior no celular. */
export function Sheet({ open, onClose, children, label }: { open: boolean; onClose: () => void; children: ReactNode; label: string }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  return createPortal(
    <>
      <div className={`veil ${open ? 'open' : ''}`} onClick={onClose} />
      <div className={`sheet ${open ? 'open' : ''}`} role="dialog" aria-modal="true" aria-label={label} aria-hidden={!open}>
        <div className="grab" />
        {open && <button type="button" className="iconbtn close" onClick={onClose} aria-label="Fechar"><Icon name="x" /></button>}
        {open && children}
      </div>
    </>,
    document.body,
  );
}

/** Confirmação compacta, logo acima da navegação. */
export const toast = (message: string) => window.dispatchEvent(new CustomEvent('coale:toast', { detail: message }));
export function Toaster() {
  const [msg, setMsg] = useState('');
  const [show, setShow] = useState(false);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const on = (e: Event) => {
      setMsg((e as CustomEvent<string>).detail); setShow(true);
      clearTimeout(timer); timer = setTimeout(() => setShow(false), 2000);
    };
    window.addEventListener('coale:toast', on);
    return () => { window.removeEventListener('coale:toast', on); clearTimeout(timer); };
  }, []);
  return <div className={`toast ${show ? 'show' : ''}`} role="status"><i><Icon name="check" /></i><span>{msg}</span></div>;
}

/** Cabeçalho de página interna: voltar, título e ação. */
export function Header({ title, back, action, onBack }: { title?: string; back?: boolean; action?: ReactNode; onBack?: () => void }) {
  const navigate = useNavigate();
  return (
    <header className="head sub">
      {back && <button className="iconbtn" onClick={() => (onBack ? onBack() : navigate(-1))} aria-label="Voltar"><Icon name="back" /></button>}
      {title ? <h1 className="h2">{title}</h1> : <span className="grow" />}
      <div className="head-action">{action}</div>
    </header>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <h2>{title}</h2>
      {children}
    </div>
  );
}

/** Lugares vazios na estante; o primeiro convida a adicionar. */
export function Slots({ count = 6, to = '/buscar' }: { count?: number; to?: string }) {
  return (
    <div className="slots">
      <Link className="slot add" to={to} aria-label="Adicionar um livro"><Icon name="plus" /></Link>
      {Array.from({ length: count - 1 }, (_, i) => <div key={i} className="slot" />)}
    </div>
  );
}

export const Loading = () => <div className="loading" role="status" aria-label="Carregando"><i /><i /><i /></div>;
export const ErrorNote = ({ error }: { error: unknown }) =>
  error ? <p className="error" role="alert">{error instanceof Error ? error.message : 'Algo deu errado.'}</p> : null;

export const SLOGAN = 'Estantes que se encontram.';
/** Abre a janela de convite (InviteHost, em Invite.tsx). */
export const openInvite = () => window.dispatchEvent(new CustomEvent('coale:invite'));
export function InviteButton({ className = 'btn', label = 'Convidar alguém' }: { className?: string; label?: string }) {
  return <button type="button" className={className} onClick={openInvite}><Icon name="share" />{label}</button>;
}

/** Grade de capas simples. */
export function BookGrid({ books, start }: { books: { work: WorkCard; note?: string | null; tag?: ReactNode }[]; start?: boolean }) {
  return (
    <div className={`grid ${start ? 'start' : ''}`}>
      {books.map(({ work, note, tag }) => (
        <Link key={work.id} to={`/obra/${work.id}`} className="it">
          <span className="wrap">
            <Cover title={work.title} authors={work.authors} url={work.cover_url} />
            {tag}
          </span>
          <span className="meta"><b>{work.title}</b><span>{note ?? work.authors}</span></span>
        </Link>
      ))}
    </div>
  );
}

export function PersonRow({ person, children, note }: { person: Person; children?: ReactNode; note?: string }) {
  return (
    <div className="row">
      <Link to={`/u/${person.username}`} className="row-main">
        <Avatar person={person} size={40} />
        <span>
          <strong>{person.display_name}</strong>
          <small>{note ?? `@${person.username}`}</small>
        </span>
      </Link>
      {children}
    </div>
  );
}

export function FollowButton({ person }: { person: Person }) {
  const qc = useQueryClient();
  const follow = useMutation({
    mutationFn: () => (person.i_follow ? rpc('unfollow', { p_user: person.id }) : rpc('follow', { p_user: person.id })),
    onSuccess: () => qc.invalidateQueries(),
  });
  const label = person.i_follow === 'accepted' ? 'Seguindo' : person.i_follow === 'pending' ? 'Solicitado' : 'Seguir';
  return (
    <button className={`btn small ${person.i_follow ? '' : 'primary'}`} disabled={follow.isPending} onClick={() => follow.mutate()}
      title={person.i_follow ? 'Toque para deixar de seguir' : undefined}>
      {person.i_follow === 'accepted' && <Icon name="check" />}{label}
    </button>
  );
}


const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const pad = (n: number) => String(n).padStart(2, '0');

/**
 * Quando terminei: basta o ano; mês e dia são opcionais. O banco guarda uma data inteira,
 * então "só o ano" vira 1º de janeiro e "ano e mês" vira o dia 1º — e é assim que lemos de volta.
 */
export function finishedParts(iso: string | null) {
  if (!iso) return { y: 0, m: 0, d: 0 };
  const [y, m, d] = iso.split('-').map(Number);
  if (m === 1 && d === 1) return { y, m: 0, d: 0 };
  return { y, m, d: d === 1 ? 0 : d };
}
export function formatFinished(iso: string) {
  const { y, m } = finishedParts(iso);
  return m ? `${MONTHS[m - 1]} de ${y}` : String(y);
}

export function FinishedDate({ value, busy, save, bare }: { value: string | null; busy: boolean; save: (v: string | null) => void; bare?: boolean }) {
  const { y, m, d } = finishedParts(value);
  const now = new Date();
  const thisYear = now.getFullYear();
  const maxMonth = y === thisYear ? now.getMonth() + 1 : 12;
  const maxDay = m ? Math.min(new Date(y, m, 0).getDate(), y === thisYear && m === now.getMonth() + 1 ? now.getDate() : 31) : 0;
  const set = (ny: number, nm: number, nd: number) => save(ny ? `${ny}-${pad(nm || 1)}-${pad(nm ? nd || 1 : 1)}` : null);
  return (
    <div className="finished">
      {!bare && <span>Concluí em</span>}
      <Select quiet label="Ano em que terminei" placeholder="ano" search="Digite o ano" disabled={busy} value={y || null} width={150}
        options={[...(y ? [{ value: 0, label: 'Sem data' }] : []), ...Array.from({ length: thisYear - 1939 }, (_, i) => ({ value: thisYear - i, label: String(thisYear - i) }))]}
        onChange={(ny) => set(ny, ny === thisYear && m > now.getMonth() + 1 ? 0 : m, 0)} />
      {y > 0 && (
        <Select quiet label="Mês (opcional)" placeholder="mês" disabled={busy} value={m || null} width={170}
          options={[...(m ? [{ value: 0, label: 'Só o ano' }] : []), ...MONTHS.slice(0, maxMonth).map((name, i) => ({ value: i + 1, label: name }))]}
          onChange={(nm) => set(y, nm, 0)} />
      )}
      {m > 0 && (
        <Select quiet label="Dia (opcional)" placeholder="dia" disabled={busy} value={d || null} width={130}
          options={[...(d ? [{ value: 0, label: 'Só o mês' }] : []), ...Array.from({ length: maxDay - 1 }, (_, i) => ({ value: i + 2, label: String(i + 2) }))]}
          onChange={(nd) => set(y, m, nd)} />
      )}
      {!y && !bare && <small>opcional</small>}
    </div>
  );
}

/**
 * O gesto central do app: dizer em um toque que li, estou lendo ou quero ler,
 * e (à parte) que tenho o livro. `save` recebe só o que mudou.
 */
export function BookActions({ status, owned, finishedOn, isPrivate, save, busy }: {
  status: Status | null; owned: boolean; finishedOn: string | null; isPrivate: boolean;
  save: (patch: Patch) => void; busy: boolean;
}) {
  const inLibrary = !!status || owned;
  return (
    <div className="actions">
      <div className="main">
        <Seg label="Situação de leitura" value={status} disabled={busy}
          options={(['read', 'reading', 'want'] as Status[]).map((s) => ({ value: s, label: SHORT_LABEL[s] }))}
          onChange={(s) => save({ status: status === s ? null : s })} />
        <label className={`toggle ${owned ? 'on' : ''}`}>
          <input type="checkbox" checked={owned} disabled={busy} onChange={(e) => save({ owned: e.target.checked })} />
          <span className="box"><Icon name="check" /></span>Tenho
        </label>
      </div>
      {status === 'read' && <FinishedDate value={finishedOn} busy={busy} save={(v) => save({ finished_on: v })} />}
      {inLibrary && (
        <label className={`toggle quiet ${isPrivate ? 'on' : ''}`}>
          <input type="checkbox" checked={isPrivate} disabled={busy} onChange={(e) => save({ private: e.target.checked })} />
          <span className="box"><Icon name="check" /></span>Esconder este livro dos outros
        </label>
      )}
    </div>
  );
}

/** Mensagem curta para a confirmação depois de salvar. */
export function savedMessage(patch: Patch) {
  if ('status' in patch) return patch.status ? { read: 'Marcado como Lido', reading: 'Marcado como Lendo', want: 'Marcado como Quero ler' }[patch.status] : 'Estado removido';
  if ('owned' in patch) return patch.owned ? 'Você tem este livro' : 'Tirado dos seus livros';
  if ('private' in patch) return patch.private ? 'Livro escondido dos outros' : 'Livro visível de novo';
  return 'Salvo';
}

export const timeAgo = (iso: string) => {
  const min = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (min < 1) return 'agora';
  if (min < 60) return `há ${min} min`;
  if (min < 1440) return `há ${Math.round(min / 60)} h`;
  if (min < 43200) return `há ${Math.round(min / 1440)} d`;
  return new Date(iso).toLocaleDateString('pt-BR', { day: 'numeric', month: 'short', year: 'numeric' });
};

/* ---------- progresso de leitura ---------- */
export const todayIso = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
export const shortDate = (iso: string) => { const [y, m, d] = iso.split('-').map(Number); return `${pad(d)}/${pad(m)}/${y}`; };
export const dayMonth = (iso: string) => { const [, m, d] = iso.split('-').map(Number); return `${d} de ${MONTHS[m - 1]}`; };
export const MONTH_NAMES = MONTHS;
/** Quanto do livro já foi lido, de 0 a 100; nulo quando ainda não sabemos o total de páginas. */
/**
 * A mesma conta em todo o app (e no banco, em app.pct): arredonda para o inteiro mais próximo,
 * só chega a 100 com o livro concluído e nunca volta a 0 depois da primeira página.
 */
export function percent(page: number, total: number | null | undefined, unit: 'page' | 'percent' = 'page', read = false) {
  if (read) return 100;
  if (unit === 'percent') return Math.max(0, Math.min(100, Math.round(page)));
  if (!total || total <= 0) return null;
  if (page >= total) return 100;
  if (page <= 0) return 0;
  return Math.max(1, Math.min(99, Math.round((page * 100) / total)));
}
export function percentOf(e: Pick<Entry, 'page_now' | 'pages_total' | 'unit' | 'status'>) {
  return percent(e.page_now, e.pages_total, e.unit, e.status === 'read');
}
export function progressLabel(e: Pick<Entry, 'page_now' | 'pages_total' | 'unit' | 'status'>) {
  const p = percentOf(e);
  if (e.unit === 'percent') return `${p}% lido`;
  if (e.pages_total) return `Página ${e.page_now} de ${e.pages_total} · ${p}%`;
  return e.page_now > 0 ? `Página ${e.page_now}` : 'Ainda sem registro';
}
/** Barra de progresso; com `steps`, vira uma barra segmentada (uma casa por livro, por dia…). */
export function Bar({ value, total, steps, label }: { value: number; total: number; steps?: boolean; label?: string }) {
  const done = Math.max(0, Math.min(value, total));
  if (steps && total <= 31) {
    return (
      <div className="bar steps" role="img" aria-label={label ?? `${value} de ${total}`}>
        {Array.from({ length: total }, (_, i) => <i key={i} className={i < done ? 'on' : ''} />)}
      </div>
    );
  }
  return <div className="bar" role="img" aria-label={label ?? `${value} de ${total}`}><i style={{ width: `${total ? (done * 100) / total : 0}%` }} /></div>;
}

/** Abre "Registrar leitura" de qualquer lugar do app; com `workId`, já no livro certo. */
export const openLog = (workId?: string) => window.dispatchEvent(new CustomEvent('coale:log', { detail: workId ?? null }));

/** Copia um texto; sem permissão para a área de transferência, cai na cópia por seleção. */
export async function copyText(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; } catch {
    const area = document.createElement('textarea');
    area.value = text; area.setAttribute('readonly', ''); area.style.cssText = 'position:fixed;opacity:0';
    document.body.appendChild(area); area.select();
    const ok = document.execCommand('copy');
    area.remove();
    return ok;
  }
}

/** Monta um link para compartilhar (desafio, clube) que também serve de convite para quem ainda não tem conta. */
export async function shareLink(param: 'desafio' | 'clube', code: string, title: string, text: string) {
  try {
    const invite = await rpc<string | null>('invite_code').catch(() => null);
    const url = `${window.location.origin}${import.meta.env.BASE_URL}?${invite ? `convite=${encodeURIComponent(invite)}&` : ''}${param}=${encodeURIComponent(code)}`;
    if (navigator.share && window.matchMedia('(pointer: coarse)').matches) {
      try { await navigator.share({ title, text, url }); return; } catch (e) {
        if (e instanceof DOMException && e.name === 'AbortError') return;
      }
    }
    toast((await copyText(url)) ? 'Link copiado' : 'Não foi possível copiar o link');
  } catch {
    toast('Não foi possível gerar o link agora');
  }
}

/** Escolher um livro da minha estante (para metas, desafios e clubes). */
export function WorkPicker({ entries, value, onChange }: { entries: Entry[]; value: string; onChange: (id: string) => void }) {
  return (
    <Select className="block" label="Livro" placeholder="Escolha um livro da sua estante" search={entries.length > 7 ? 'Buscar na estante' : undefined}
      value={value || null} onChange={onChange} options={entries.map((e) => ({ value: e.work.id, label: e.work.title, hint: e.work.authors }))} />
  );
}
