import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { rpc, type Challenge, type ChallengeKind, type Entry, type MuralItem, type Reaction } from '../lib/api';
import { Avatar, Bar, Cover, ErrorNote, Header, Icon, Loading, Sheet, WorkPicker, firstName, openLog, shareLink, shortDate, timeAgo, toast, todayIso, dayMonth } from '../components/ui';

const UNIT: Record<ChallengeKind, string> = { books: 'livros', pages: 'páginas', days: 'dias de leitura', work: '% do livro' };
const plus = (days: number) => { const d = new Date(); d.setDate(d.getDate() + days); return d.toISOString().slice(0, 10); };

type Draft = { id?: string; name: string; rules: string; kind: ChallengeKind; target: string; work_id: string; starts_on: string; ends_on: string; ranking: boolean };
const PRESETS: { label: string; make: () => Draft }[] = [
  { label: '10 livros no ano', make: () => { const y = new Date().getMonth() === 11 ? new Date().getFullYear() + 1 : new Date().getFullYear();
    return { name: `10 livros em ${y}`, rules: '', kind: 'books', target: '10', work_id: '', starts_on: new Date().getMonth() === 11 ? `${y}-01-01` : todayIso(), ends_on: `${y}-12-31`, ranking: true }; } },
  { label: 'Ler todos os dias por um mês', make: () => ({ name: 'Um mês lendo todo dia', rules: '', kind: 'days', target: '30', work_id: '', starts_on: todayIso(), ends_on: plus(29), ranking: false }) },
  { label: '1.000 páginas entre amigos', make: () => ({ name: '1.000 páginas', rules: '', kind: 'pages', target: '1000', work_id: '', starts_on: todayIso(), ends_on: plus(30), ranking: true }) },
  { label: 'Autores brasileiros', make: () => ({ name: 'Só autores brasileiros', rules: 'Valem apenas livros de autoras e autores brasileiros.', kind: 'books', target: '5', work_id: '', starts_on: todayIso(), ends_on: plus(180), ranking: false }) },
  { label: 'Cinco livros que já temos', make: () => ({ name: 'Cinco livros que já temos', rules: 'Valem apenas livros que já estavam na estante antes do desafio.', kind: 'books', target: '5', work_id: '', starts_on: todayIso(), ends_on: plus(180), ranking: false }) },
  { label: 'Um mesmo livro juntos', make: () => ({ name: '', rules: '', kind: 'work', target: '100', work_id: '', starts_on: todayIso(), ends_on: plus(30), ranking: false }) },
];

function ChallengeSheet({ open, edit, preset = 2, onClose }: { open: boolean; edit?: Challenge; preset?: number; onClose: () => void }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [d, setD] = useState<Draft>(PRESETS[2].make());
  useEffect(() => {
    if (!open) return;
    setD(edit ? { id: edit.id, name: edit.name, rules: edit.rules ?? '', kind: edit.kind, target: String(edit.target), work_id: edit.work?.id ?? '',
      starts_on: edit.starts_on, ends_on: edit.ends_on, ranking: edit.ranking } : PRESETS[preset].make());
  }, [open, edit, preset]);
  const lib = useQuery({ queryKey: ['library', 'me'], queryFn: () => rpc<Entry[]>('library'), enabled: open && d.kind === 'work' });
  const save = useMutation({
    mutationFn: () => rpc<string>('save_challenge', { p: { ...d, target: Number(d.target), work_id: d.work_id || null } }),
    onSuccess: (id) => { toast(d.id ? 'Desafio atualizado' : 'Desafio criado'); qc.invalidateQueries(); onClose(); if (!d.id) navigate(`/desafio/${id}`); },
  });
  const set = (patch: Partial<Draft>) => { save.reset(); setD({ ...d, ...patch }); };
  return (
    <Sheet open={open} onClose={onClose} label="Desafio">
      <h2 className="h2">{d.id ? 'Editar desafio' : 'Criar desafio'}</h2>
      <form onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        {!d.id && (
          <div className="chips">
            {PRESETS.map((p) => <button key={p.label} type="button" className="chip" onClick={() => { save.reset(); setD(p.make()); }}>{p.label}</button>)}
          </div>
        )}
        {d.kind === 'work' && !d.id && (
          <label className="field">Livro
            <WorkPicker entries={lib.data ?? []} value={d.work_id}
              onChange={(id) => set({ work_id: id, name: d.name || `Lendo juntos: ${lib.data?.find((b) => b.work.id === id)?.work.title ?? ''}` })} />
          </label>
        )}
        <label className="field">Nome<input value={d.name} maxLength={80} required onChange={(e) => set({ name: e.target.value })} /></label>
        {!d.id && (
          <label className="field">O que conta
            <select value={d.kind} onChange={(e) => set({ kind: e.target.value as ChallengeKind, target: e.target.value === 'work' ? '100' : d.target })}>
              <option value="books">Livros concluídos</option>
              <option value="pages">Páginas lidas</option>
              <option value="days">Dias com leitura</option>
              <option value="work">Um mesmo livro, juntos</option>
            </select>
          </label>
        )}
        {d.kind !== 'work' && (
          <label className="field">Meta por pessoa ({UNIT[d.kind]})
            <input type="number" inputMode="numeric" min={1} value={d.target} required onChange={(e) => set({ target: e.target.value })} />
          </label>
        )}
        <div className="two">
          <label className="field">De<input type="date" value={d.starts_on} required onChange={(e) => set({ starts_on: e.target.value })} /></label>
          <label className="field">Até<input type="date" value={d.ends_on} min={d.starts_on} required onChange={(e) => set({ ends_on: e.target.value })} /></label>
        </div>
        <label className="field">Regras <small className="muted">opcional</small>
          <textarea value={d.rules} maxLength={500} rows={2} onChange={(e) => set({ rules: e.target.value })} />
        </label>
        <label className="check">
          <input type="checkbox" checked={d.ranking} onChange={(e) => set({ ranking: e.target.checked })} />
          Mostrar ranking <small className="muted">sem ele, é só acompanhamento coletivo</small>
        </label>
        <ErrorNote error={save.error} />
        <div className="foot">
          <button type="button" className="btn" onClick={onClose}>Cancelar</button>
          <button className="btn primary" disabled={save.isPending || (d.kind === 'work' && !d.work_id && !d.id)}>{d.id ? 'Salvar' : 'Criar'}</button>
        </div>
      </form>
    </Sheet>
  );
}

const period = (c: Pick<Challenge, 'starts_on' | 'ends_on'>) => `${shortDate(c.starts_on)} a ${shortDate(c.ends_on)}`;

export function ChallengesTab() {
  const list = useQuery({ queryKey: ['challenges'], queryFn: () => rpc<Challenge[]>('challenges') });
  const [creating, setCreating] = useState<number | null>(null);
  const none = list.data?.length === 0;
  return (
    <>
      {!none && (
        <div className="tabhead">
          <button className="btn primary" onClick={() => setCreating(2)}><Icon name="plus" />Criar desafio</button>
        </div>
      )}
      {list.isLoading && <Loading />}
      <ErrorNote error={list.error} />
      {none && (
        <div className="suggest">
          <p>Escolha um ponto de partida e convide por link. Dá para ajustar tudo antes de criar.</p>
          {PRESETS.map((p, i) => <button key={p.label} onClick={() => setCreating(i)}>{p.label}<Icon name="next" /></button>)}
        </div>
      )}
      <div className="cards">
        {list.data?.map((c) => (
          <Link key={c.id} to={`/desafio/${c.id}`} className="card goal">
            <div className="cardhead"><b>{c.name}</b>{c.ends_on < todayIso() && <span className="muted small">encerrado</span>}</div>
            <p className="big"><b className="ed num">{c.mine.toLocaleString('pt-BR')}</b> de {c.target.toLocaleString('pt-BR')} {UNIT[c.kind]}</p>
            <Bar value={c.mine} total={c.target} />
            <small className="muted">{period(c)} · {c.count} {c.count === 1 ? 'pessoa' : 'pessoas'}</small>
          </Link>
        ))}
      </div>
      <ChallengeSheet open={creating != null} preset={creating ?? 2} onClose={() => setCreating(null)} />
    </>
  );
}

const REACTIONS: { key: Reaction; glyph: string; label: string }[] = [
  { key: 'clap', glyph: '👏', label: 'Aplaudir' }, { key: 'heart', glyph: '❤️', label: 'Amei' }, { key: 'fire', glyph: '🔥', label: 'Que ritmo' },
];

function did(i: Extract<MuralItem, { type: 'log' }>) {
  if (i.finished) return 'terminou';
  if (i.unit === 'percent') return `chegou a ${i.page}% de`;
  return i.pages > 0 ? `leu ${i.pages} ${i.pages === 1 ? 'página' : 'páginas'} de` : `está na página ${i.page} de`;
}

/** Mural do desafio: os registros de leitura de quem participa, recados, reações e comentários. */
function Mural({ id, isOwner }: { id: string; isOwner: boolean }) {
  const qc = useQueryClient();
  const feed = useQuery({ queryKey: ['challenge', id, 'mural'], queryFn: () => rpc<MuralItem[]>('challenge_feed', { p_id: id }), refetchInterval: 45000 });
  const [text, setText] = useState('');
  const [replyTo, setReplyTo] = useState<string | null>(null);
  const [reply, setReply] = useState('');
  const refresh = () => qc.invalidateQueries({ queryKey: ['challenge', id, 'mural'] });
  const post = useMutation({
    mutationFn: (v: { body: string; log?: string }) => rpc('challenge_post', { p_id: id, p_body: v.body, p_log: v.log ?? null }),
    onSuccess: (_, v) => { if (v.log) { setReply(''); setReplyTo(null); } else setText(''); refresh(); },
  });
  const react = useMutation({
    mutationFn: (v: { target: string; emoji: Reaction | null }) => rpc('challenge_react', { p_id: id, p_target: v.target, p_emoji: v.emoji }),
    onSuccess: refresh,
  });
  const remove = useMutation({ mutationFn: (p: string) => rpc('challenge_delete_post', { p_post: p }), onSuccess: refresh });
  const items = feed.data ?? [];
  return (
    <section className="sect">
      <div className="cardhead"><span className="label">Mural</span></div>
      <form className="composer2" onSubmit={(e) => { e.preventDefault(); if (text.trim()) post.mutate({ body: text }); }}>
        <textarea value={text} maxLength={1000} rows={1} placeholder="Escreva para o grupo" aria-label="Recado para o grupo" onChange={(e) => setText(e.target.value)} />
        <button className="btn primary small" disabled={post.isPending || !text.trim()}>Publicar</button>
      </form>
      <ErrorNote error={feed.error ?? post.error ?? react.error ?? remove.error} />
      {feed.isLoading && <Loading />}
      {feed.isSuccess && items.length === 0 && (
        <p className="muted small" style={{ padding: '14px 0 4px' }}>As leituras registradas dentro do período aparecem aqui.</p>
      )}
      <div className="mural">
        {items.map((i) => (
          <article key={i.id}>
            <Link to={`/u/${i.person.username}`}><Avatar person={i.person} size={34} /></Link>
            <div>
              {i.type === 'log' ? (
                <p className="what"><b>{firstName(i.person)}</b> {did(i)} {i.work ? <Link to={`/obra/${i.work.id}`}>{i.work.title}</Link> : 'um livro'}<time>{i.logged_on === i.at.slice(0, 10) || i.logged_on === todayIso() ? timeAgo(i.at) : dayMonth(i.logged_on)}</time></p>
              ) : (
                <>
                  <p className="what"><b>{firstName(i.person)}</b><time>{timeAgo(i.at)}</time>
                    {(i.mine || isOwner) && <button className="more" style={{ marginLeft: 8 }} onClick={() => remove.mutate(i.id)}>apagar</button>}</p>
                  <p className="body">{i.body}</p>
                </>
              )}
              <div className="reacts">
                {REACTIONS.map((r) => (
                  <button key={r.key} className={i.reacted === r.key ? 'on' : ''} aria-pressed={i.reacted === r.key} aria-label={r.label} title={r.label}
                    disabled={react.isPending} onClick={() => react.mutate({ target: i.id, emoji: i.reacted === r.key ? null : r.key })}>
                    <span aria-hidden="true">{r.glyph}</span>{i.counts[r.key] ? <b>{i.counts[r.key]}</b> : null}
                  </button>
                ))}
                {i.type === 'log' && <button className="say" onClick={() => { setReplyTo(replyTo === i.id ? null : i.id); setReply(''); }}>Comentar</button>}
              </div>
              {(i.comments.length > 0 || replyTo === i.id) && (
                <div className="cmts">
                  {i.comments.map((cm) => (
                    <p key={cm.id}><b>{firstName(cm.person)}</b>{cm.body}
                      {(cm.mine || isOwner) && <button onClick={() => remove.mutate(cm.id)}>apagar</button>}</p>
                  ))}
                  {replyTo === i.id && (
                    <form onSubmit={(e) => { e.preventDefault(); if (reply.trim()) post.mutate({ body: reply, log: i.id }); }}>
                      <input value={reply} maxLength={1000} autoFocus placeholder="Comentar" aria-label="Comentário" onChange={(e) => setReply(e.target.value)} />
                      <button className="btn small" disabled={post.isPending || !reply.trim()}>Enviar</button>
                    </form>
                  )}
                </div>
              )}
            </div>
            {i.type === 'log' && i.work && <Link to={`/obra/${i.work.id}`} className="cv"><Cover title={i.work.title} authors={i.work.authors} url={i.work.cover_url} /></Link>}
          </article>
        ))}
      </div>
    </section>
  );
}

export function ChallengePage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['challenge', id], queryFn: () => rpc<Challenge>('get_challenge', { p_id: id }) });
  const [editing, setEditing] = useState(false);
  const leave = useMutation({
    mutationFn: () => rpc('leave_challenge', { p_id: id }),
    onSuccess: () => { toast(q.data?.is_owner ? 'Desafio encerrado' : 'Você saiu do desafio'); qc.invalidateQueries(); navigate('/leituras?aba=desafios', { replace: true }); },
  });
  if (q.isLoading) return <><Header back title="Desafio" /><Loading /></>;
  const c = q.data;
  if (!c) return <><Header back title="Desafio" /><ErrorNote error={q.error} /></>;
  const members = c.members ?? [];
  const total = members.reduce((s, m) => s + m.value, 0);
  const over = c.ends_on < todayIso();
  return (
    <>
      <Header back title="Desafio" />
      <div className="detail">
        <span className="label">{period(c)}{over ? ' · encerrado' : ''}</span>
        <h1 className="h1" style={{ marginTop: 10 }}>{c.name}</h1>
        <p className="muted" style={{ marginTop: 8 }}>
          {c.kind === 'work' ? 'Ler o mesmo livro, juntos' : `${c.target.toLocaleString('pt-BR')} ${UNIT[c.kind]} por pessoa`} · criado por {firstName(c.owner)}
        </p>
        {c.rules && <p className="rules">{c.rules}</p>}
        {c.work && (
          <Link to={`/obra/${c.work.id}`} className="ctx" style={{ marginTop: 16 }}>
            <Cover title={c.work.title} authors={c.work.authors} url={c.work.cover_url} /><p>{c.work.title}<span>{c.work.authors}</span></p>
          </Link>
        )}
        <div className="chips" style={{ marginTop: 20 }}>
          {!over && <button className="btn primary" onClick={() => openLog(c.work?.id)}><Icon name="book" />Registrar leitura</button>}
          {c.code && (
            <button className="btn" onClick={() => shareLink('desafio', c.code!, c.name, `Entra comigo no desafio “${c.name}” na coalé:`)}>
              <Icon name="share" />Convidar por link
            </button>
          )}
          {c.is_owner && <button className="btn line" onClick={() => setEditing(true)}>Editar</button>}
        </div>

        <section className="sect">
          <div className="cardhead">
            <span className="label">{c.ranking ? 'Ranking' : 'Acompanhamento coletivo'}</span>
            {!c.ranking && c.kind !== 'work' && <span className="muted small num">{total.toLocaleString('pt-BR')} {UNIT[c.kind]} no grupo</span>}
          </div>
          {members.map((m, i) => (
            <Link key={m.id} to={`/u/${m.username}`} className="rank">
              {c.ranking && <span className="pos num">{i + 1}</span>}
              <Avatar person={m} size={34} />
              <span className="who">
                <b>{m.display_name}</b>
                <Bar value={m.value} total={c.target} />
              </span>
              <em className="num">{m.value.toLocaleString('pt-BR')}{c.kind === 'work' ? '%' : ''}</em>
            </Link>
          ))}
        </section>
        {c.member && <Mural id={c.id} isOwner={c.is_owner} />}
        <p className="muted small" style={{ marginTop: 28, maxWidth: '52ch' }}>
          O grupo vê o que cada pessoa lê no período. Anotações e livros escondidos ficam de fora.
        </p>
        <button className="btn line danger" style={{ marginTop: 22 }} disabled={leave.isPending}
          onClick={() => { if (window.confirm(c.is_owner ? 'Encerrar o desafio para todo mundo?' : 'Sair deste desafio?')) leave.mutate(); }}>
          {c.is_owner ? 'Encerrar desafio' : 'Sair do desafio'}
        </button>
        <ErrorNote error={leave.error} />
      </div>
      <ChallengeSheet open={editing} edit={c} onClose={() => setEditing(false)} />
    </>
  );
}
