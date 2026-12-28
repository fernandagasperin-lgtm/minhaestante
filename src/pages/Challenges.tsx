import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { rpc, type Challenge, type ChallengeKind, type Entry } from '../lib/api';
import { Avatar, Bar, Cover, ErrorNote, Header, Icon, Loading, Sheet, WorkPicker, firstName, openLog, shareLink, shortDate, toast, todayIso } from '../components/ui';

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

function ChallengeSheet({ open, edit, onClose }: { open: boolean; edit?: Challenge; onClose: () => void }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [d, setD] = useState<Draft>(PRESETS[2].make());
  useEffect(() => {
    if (!open) return;
    setD(edit ? { id: edit.id, name: edit.name, rules: edit.rules ?? '', kind: edit.kind, target: String(edit.target), work_id: edit.work?.id ?? '',
      starts_on: edit.starts_on, ends_on: edit.ends_on, ranking: edit.ranking } : PRESETS[2].make());
  }, [open, edit]);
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
  const [creating, setCreating] = useState(false);
  return (
    <>
      <div className="tabhead">
        <p className="muted">Grupos temporários entre amigos: quem cria define as regras, o período e se há ranking. O convite é um link.</p>
        <button className="btn primary" onClick={() => setCreating(true)}><Icon name="plus" />Criar desafio</button>
      </div>
      {list.isLoading && <Loading />}
      <ErrorNote error={list.error} />
      <div className="cards">
        {list.data?.map((c) => (
          <Link key={c.id} to={`/desafio/${c.id}`} className="card goal">
            <div className="cardhead"><b>{c.name}</b>{c.ends_on < todayIso() && <span className="chip">encerrado</span>}</div>
            <p className="big"><b className="ed num">{c.mine.toLocaleString('pt-BR')}</b> de {c.target.toLocaleString('pt-BR')} {UNIT[c.kind]}</p>
            <Bar value={c.mine} total={c.target} />
            <small className="muted">{period(c)} · {c.count} {c.count === 1 ? 'pessoa' : 'pessoas'}</small>
          </Link>
        ))}
      </div>
      {list.data?.length === 0 && <p className="muted pad">Você ainda não participa de nenhum desafio.</p>}
      <ChallengeSheet open={creating} onClose={() => setCreating(false)} />
    </>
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
            <Cover title={c.work.title} url={c.work.cover_url} /><p>{c.work.title}<span>{c.work.authors}</span></p>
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

        <section className="card" style={{ marginTop: 28 }}>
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
        <p className="muted small" style={{ marginTop: 14, maxWidth: '52ch' }}>
          O progresso vem dos registros de leitura de cada pessoa. Livros marcados como escondidos não entram na conta.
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
