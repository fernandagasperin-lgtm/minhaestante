import { useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { rpc, STATUS_LABEL, type Patch, type Person, type Status, type WorkCard } from '../lib/api';

const PAPERS = ['#e9e1d3', '#dfe5dc', '#e6dcdc', '#dbe2e8', '#ece4c9', '#e3dde9'];

/** Capa do livro. Sem imagem, vira uma capa tipográfica — nunca um buraco vazio. */
export function Cover({ title, authors, url, size }: { title: string; authors?: string; url?: string | null; size?: 'sm' | 'lg' }) {
  const [broken, setBroken] = useState(false);
  const hash = [...title].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
  return (
    <div className={`cover ${size ?? ''}`} style={{ background: PAPERS[hash % PAPERS.length] }}>
      {url && !broken ? (
        <img src={url} alt={`Capa de ${title}`} loading="lazy" onError={() => setBroken(true)} />
      ) : (
        <div className="cover-type">
          <strong>{title}</strong>
          {authors && <span>{authors}</span>}
        </div>
      )}
    </div>
  );
}

export function Avatar({ person, size = 36 }: { person: Pick<Person, 'display_name' | 'avatar_url'>; size?: number }) {
  const initials = person.display_name.split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
  return (
    <span className="avatar" style={{ width: size, height: size, fontSize: size * 0.38 }} aria-hidden="true">
      {person.avatar_url ? <img src={person.avatar_url} alt="" /> : initials}
    </span>
  );
}

export function Header({ title, back, action }: { title?: string; back?: boolean; action?: ReactNode }) {
  const navigate = useNavigate();
  return (
    <header className="header">
      {back && (
        <button className="icon-btn" onClick={() => navigate(-1)} aria-label="Voltar">
          <svg viewBox="0 0 24 24"><path d="M15 5 8 12l7 7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
        </button>
      )}
      <h1>{title}</h1>
      <div className="header-action">{action}</div>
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

export const Loading = () => <p className="muted center pad">Carregando…</p>;
export const ErrorNote = ({ error }: { error: unknown }) =>
  error ? <p className="error" role="alert">{error instanceof Error ? error.message : 'Algo deu errado.'}</p> : null;

/** Grade de capas. */
export function BookGrid({ books }: { books: { work: WorkCard; badge?: string | null }[] }) {
  return (
    <div className="grid">
      {books.map(({ work, badge }) => (
        <Link key={work.id} to={`/obra/${work.id}`} className="grid-item">
          <Cover title={work.title} authors={work.authors} url={work.cover_url} />
          {badge && <span className="chip over">{badge}</span>}
          <span className="grid-title">{work.title}</span>
        </Link>
      ))}
    </div>
  );
}

export function PersonRow({ person, children, note }: { person: Person; children?: ReactNode; note?: string }) {
  return (
    <div className="row">
      <Link to={`/u/${person.username}`} className="row-main">
        <Avatar person={person} />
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
      {label}
    </button>
  );
}

const today = () => new Date().toLocaleDateString('sv-SE');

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
      <div className="seg" role="group" aria-label="Situação de leitura">
        {(['read', 'reading', 'want'] as Status[]).map((s) => (
          <button key={s} className={status === s ? 'on' : ''} disabled={busy} aria-pressed={status === s}
            onClick={() => save({ status: status === s ? null : s })}>
            {STATUS_LABEL[s]}
          </button>
        ))}
      </div>
      <label className="check">
        <input type="checkbox" checked={owned} disabled={busy} onChange={(e) => save({ owned: e.target.checked })} />
        Tenho este livro
      </label>
      {status === 'read' && (
        <div className="finished">
          <span>Terminei em</span>
          <input type="date" value={finishedOn ?? ''} max={today()} disabled={busy} aria-label="Data de conclusão"
            onChange={(e) => save({ finished_on: e.target.value || null })} />
          {!finishedOn && <button className="link" disabled={busy} onClick={() => save({ finished_on: today() })}>hoje</button>}
          <small className="muted">opcional</small>
        </div>
      )}
      {inLibrary && (
        <label className="check subtle">
          <input type="checkbox" checked={isPrivate} disabled={busy} onChange={(e) => save({ private: e.target.checked })} />
          Esconder este livro dos outros
        </label>
      )}
    </div>
  );
}

export const timeAgo = (iso: string) => {
  const min = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (min < 1) return 'agora';
  if (min < 60) return `há ${min} min`;
  if (min < 1440) return `há ${Math.round(min / 60)} h`;
  if (min < 43200) return `há ${Math.round(min / 1440)} d`;
  return new Date(iso).toLocaleDateString('pt-BR', { day: 'numeric', month: 'short', year: 'numeric' });
};

export const formatMonth = (iso: string) =>
  new Date(iso + 'T12:00:00').toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
