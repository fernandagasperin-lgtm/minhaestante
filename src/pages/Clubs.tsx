import { useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { rpc, type Club, type ClubRow, type Entry } from '../lib/api';
import { DateField } from '../components/pickers';
import {
  Avatar, Bar, Cover, ErrorNote, Seg, Header, Icon, Loading, Sheet, WorkPicker, firstName, openLog, percentOf, progressLabel, shareLink, shortDate, timeAgo, toast,
} from '../components/ui';

function ClubForm({ open, edit, onClose }: { open: boolean; edit?: Club; onClose: () => void }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [name, setName] = useState(edit?.name ?? '');
  const [description, setDescription] = useState(edit?.description ?? '');
  const [visibility, setVisibility] = useState<'private' | 'public'>(edit?.visibility ?? 'private');
  const save = useMutation({
    mutationFn: () => rpc<string>('save_club', { p: { ...(edit ? { id: edit.id } : {}), name, description, visibility } }),
    onSuccess: (id) => { toast(edit ? 'Clube atualizado' : 'Clube criado'); qc.invalidateQueries(); onClose(); if (!edit) navigate(`/clube/${id}`); },
  });
  return (
    <Sheet open={open} onClose={onClose} label="Clube">
      <h2 className="h2">{edit ? 'Editar clube' : 'Criar clube'}</h2>
      <form onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <label className="field">Nome<input value={name} maxLength={80} required autoFocus onChange={(e) => setName(e.target.value)} /></label>
        <label className="field"><span>Descrição <small className="muted">opcional</small></span>
          <textarea value={description} maxLength={500} rows={3} onChange={(e) => setDescription(e.target.value)} />
        </label>
        <div className="field">Quem pode entrar
          <Seg className="wide" label="Quem pode entrar" value={visibility} onChange={setVisibility}
            options={[{ value: 'private', label: 'Só por convite' }, { value: 'public', label: 'Aberto a todos' }]} />
          {visibility === 'public' && <small>Aparece em “Clubes abertos” para qualquer pessoa da coalé.</small>}
        </div>
        <ErrorNote error={save.error} />
        <div className="foot">
          <button type="button" className="btn" onClick={onClose}>Cancelar</button>
          <button className="btn primary" disabled={save.isPending}>{edit ? 'Salvar' : 'Criar'}</button>
        </div>
      </form>
    </Sheet>
  );
}

/** Monograma do clube: enquanto não há imagem, as iniciais sobre a cor da marca. */
const Mono = ({ name }: { name: string }) => <span className="mono" aria-hidden="true">{name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase()}</span>;

export function ClubsTab() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const list = useQuery({ queryKey: ['clubs'], queryFn: () => rpc<ClubRow[]>('clubs') });
  const open = useQuery({ queryKey: ['clubs', 'open'], queryFn: () => rpc<ClubRow[]>('discover_clubs') });
  const [creating, setCreating] = useState(false);
  const join = useMutation({
    mutationFn: (id: string) => rpc<string>('join_public_club', { p_id: id }),
    onSuccess: (id) => { toast('Você entrou no clube'); qc.invalidateQueries(); navigate(`/clube/${id}`); },
  });
  const none = list.data?.length === 0;
  return (
    <>
      {!none && (
        <div className="tabhead">
          <button className="btn primary" onClick={() => setCreating(true)}><Icon name="plus" />Criar clube</button>
        </div>
      )}
      {list.isLoading && <Loading />}
      <ErrorNote error={list.error ?? join.error} />
      {none && (
        <div className="suggest">
          <p>Um grupo, um livro por vez.</p>
          <button onClick={() => setCreating(true)}><span>Criar um clube e convidar por link</span><Icon name="next" /></button>
          {(open.data?.length ?? 0) > 0 && <a href="#abertos"><span>Entrar em um clube aberto<small>{open.data!.length} {open.data!.length === 1 ? 'disponível' : 'disponíveis'}</small></span><Icon name="next" /></a>}
        </div>
      )}
      <div className="cards">
        {list.data?.map((c) => (
          <Link key={c.id} to={`/clube/${c.id}`} className="card club">
            {c.current ? <Cover title={c.current.title} authors={c.current.authors} url={c.current.cover_url} /> : <Mono name={c.name} />}
            <div>
              <b>{c.name}</b>
              <small className="muted">{c.current ? `Lendo ${c.current.title}` : 'Sem leitura no momento'}</small>
              <small className="muted">{c.count} {c.count === 1 ? 'pessoa' : 'pessoas'}</small>
            </div>
          </Link>
        ))}
      </div>
      {(open.data?.length ?? 0) > 0 && (
        <section className="sect" id="abertos">
          <div className="cardhead"><span className="label">Clubes abertos</span></div>
          {open.data!.map((c) => (
            <div key={c.id} className="line2">
              <div className="ctx">
                {c.current ? <Cover title={c.current.title} authors={c.current.authors} url={c.current.cover_url} /> : <Mono name={c.name} />}
                <p>{c.name}<span>{c.count} {c.count === 1 ? 'pessoa' : 'pessoas'}{c.current ? ` · lendo ${c.current.title}` : ''}{c.description ? ` · ${c.description}` : ''}</span></p>
              </div>
              <button className="btn small" disabled={join.isPending} onClick={() => join.mutate(c.id)}>Entrar</button>
            </div>
          ))}
        </section>
      )}
      {creating && <ClubForm open onClose={() => setCreating(false)} />}
    </>
  );
}

function Block({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="sect">
      <div className="cardhead"><span className="label">{title}</span>{action}</div>
      {children}
    </section>
  );
}

export function ClubPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['club', id], queryFn: () => rpc<Club>('get_club', { p_id: id }) });
  const [sheet, setSheet] = useState<'edit' | 'propose' | 'milestone' | 'meeting' | 'members' | null>(null);
  const [body, setBody] = useState('');
  const [spoiler, setSpoiler] = useState('');
  const [shown, setShown] = useState<Record<string, string>>({});
  const reveal = useMutation({
    mutationFn: (post: string) => rpc<string>('club_read_post', { p_post: post }),
    onSuccess: (text, post) => setShown((s) => ({ ...s, [post]: text })),
  });
  const [pick, setPick] = useState('');
  const [ms, setMs] = useState({ label: '', until_page: '', due_on: '' });
  const [meet, setMeet] = useState({ title: '', starts_at: '', place: '' });
  const lib = useQuery({ queryKey: ['library', 'me'], queryFn: () => rpc<Entry[]>('library'), enabled: sheet === 'propose' });

  const act = useMutation({
    mutationFn: ({ fn, args }: { fn: string; args: Record<string, unknown>; done?: string; then?: () => void }) => rpc(fn, args),
    onSuccess: (_, v) => { if (v.done) toast(v.done); qc.invalidateQueries(); v.then?.(); },
  });
  const run = (fn: string, args: Record<string, unknown>, done?: string, then?: () => void) => act.mutate({ fn, args, done, then });

  if (q.isLoading) return <><Header back /><Loading /></>;
  const c = q.data;
  if (!c) return <><Header back /><ErrorNote error={q.error} /></>;
  const admin = c.role === 'admin';
  const cur = c.current;
  const close = () => setSheet(null);

  return (
    <>
      <Header back />
      <div className="detail split">
        <div className="dhead">
          <span className="label">Clube de leitura · {c.visibility === 'public' ? 'aberto' : 'por convite'}</span>
          <h1 className="h1">{c.name}</h1>
          {c.description && <p className="muted lede">{c.description}</p>}
          <div className="people">
            {c.members.slice(0, 8).map((m) => (
              <Link key={m.id} to={`/u/${m.username}`} title={m.display_name}>
                <Avatar person={m} size={40} />
                <span>{firstName(m)}</span>
                {m.progress != null && <small className="num">{m.progress}%</small>}
              </Link>
            ))}
            <button className="more" onClick={() => setSheet('members')}>{c.members.length > 8 ? `+${c.members.length - 8}` : 'Ver todos'}</button>
          </div>
          <div className="chips acts">
            <button className="btn" onClick={() => shareLink('clube', c.code, c.name, `Entra no clube de leitura “${c.name}” na coalé:`)}><Icon name="share" />Convidar</button>
            {admin && <button className="btn line" onClick={() => setSheet('edit')}>Editar</button>}
          </div>
          <ErrorNote error={act.error ?? reveal.error} />

          <Block title="Leitura atual" action={admin && cur ? (
            <button className="more" onClick={() => { if (window.confirm('Encerrar esta leitura e guardá-la no histórico do clube?')) run('club_set_current', { p_club: c.id, p_read: null }, 'Leitura encerrada'); }}>Encerrar</button>
          ) : undefined}>
            {!cur && <p className="muted small" style={{ padding: '6px 0' }}>Nenhum livro em andamento. <button className="link" onClick={() => setSheet('propose')}>Indicar um livro</button></p>}
            {cur && (
              <>
                <div className="continue">
                  <Link to={`/obra/${cur.work.id}`} className="cv"><Cover title={cur.work.title} authors={cur.work.authors} url={cur.work.cover_url} /></Link>
                  <div>
                    <Link to={`/obra/${cur.work.id}`}><h2 className="h2">{cur.work.title}</h2></Link>
                    <p className="muted small">{cur.work.authors}</p>
                    {cur.mine && cur.mine.status ? (
                      <>
                        <Bar value={percentOf(cur.mine) ?? 0} total={100} />
                        <p className="small num">{cur.mine.status === 'read' ? 'Você terminou' : progressLabel(cur.mine)}</p>
                      </>
                    ) : <p className="small muted" style={{ margin: '10px 0' }}>Você ainda não começou.</p>}
                    {cur.mine?.status !== 'read' && <button className="btn primary" onClick={() => openLog(cur.work.id)}><Icon name="book" />Registrar leitura</button>}
                  </div>
                </div>
                {(cur.milestones.length > 0 || admin) && <div className="sub"><span className="label">Cronograma</span>{admin && <button className="more" onClick={() => setSheet('milestone')}>Adicionar etapa</button>}</div>}
                {cur.milestones.map((m) => {
                  const reached = !!cur.mine && (cur.mine.status === 'read' || (m.until_page != null && cur.mine.unit === 'page' && cur.mine.page_now >= m.until_page));
                  return (
                    <div key={m.id} className={`line2 step ${reached ? 'done' : ''}`}>
                      <i className="tick" aria-hidden="true">{reached && <Icon name="check" />}</i>
                      <b>{m.label}{reached && <span className="sr"> (você já passou)</span>}</b>
                      <span className="muted num">{[m.until_page != null && `até a página ${m.until_page}`, m.due_on && shortDate(m.due_on)].filter(Boolean).join(' · ')}</span>
                      {admin && <button className="iconbtn" aria-label="Apagar etapa" onClick={() => run('club_milestone', { p_club: c.id, p_delete: m.id })}><Icon name="x" /></button>}
                    </div>
                  );
                })}
              </>
            )}
          </Block>
        </div>

        <aside className="dside">
          <Block title="Próxima leitura" action={<button className="more" onClick={() => setSheet('propose')}>Indicar</button>}>
            {c.candidates.length === 0 && <p className="muted small" style={{ padding: '6px 0' }}>Nenhuma indicação ainda.</p>}
            {c.candidates.map((k) => (
              <div key={k.read_id} className="line2 cand">
                <Link to={`/obra/${k.work.id}`} className="ctx"><Cover title={k.work.title} authors={k.work.authors} url={k.work.cover_url} /><p>{k.work.title}<span>{k.work.authors}{k.by ? ` · por ${firstName(k.by)}` : ''}</span></p></Link>
                <button className={`chip ${k.voted ? 'on' : ''}`} aria-pressed={k.voted} onClick={() => run('club_vote', { p_read: k.read_id, p_on: !k.voted })}>
                  <Icon name="check" />{k.votes} {k.votes === 1 ? 'voto' : 'votos'}
                </button>
                {admin && <button className="more" onClick={() => run('club_set_current', { p_club: c.id, p_read: k.read_id }, 'Leitura do clube definida')}>Ler este</button>}
              </div>
            ))}
          </Block>

          <Block title="Encontros" action={admin ? <button className="more" onClick={() => setSheet('meeting')}>Marcar</button> : undefined}>
            {c.meetings.length === 0 && <p className="muted small" style={{ padding: '6px 0' }}>Nenhum encontro marcado.</p>}
            {c.meetings.map((m) => (
              <div key={m.id} className="line2">
                <b>{m.title}</b>
                <span className="muted">
                  {new Date(m.starts_at).toLocaleString('pt-BR', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
                  {m.place && <> · {/^https?:\/\//.test(m.place) ? <a className="link" href={m.place} target="_blank" rel="noreferrer">abrir link</a> : m.place}</>}
                </span>
                {admin && <button className="iconbtn" aria-label="Apagar encontro" onClick={() => run('club_meeting', { p_club: c.id, p_delete: m.id })}><Icon name="x" /></button>}
              </div>
            ))}
          </Block>

          {c.history.length > 0 && (
            <Block title="Já lemos">
              <div className="covers">
                {c.history.map((h) => <Link key={h.work.id} to={`/obra/${h.work.id}`} title={h.work.title}><Cover title={h.work.title} authors={h.work.authors} url={h.work.cover_url} /></Link>)}
              </div>
            </Block>
          )}

        </aside>

        <div className="dmain">
          <Block title="Conversa">
            <form className="postform" onSubmit={(e) => { e.preventDefault(); if (body.trim()) run('club_post', { p_club: c.id, p_body: body, p_spoiler_page: spoiler ? Number(spoiler) : null }, undefined, () => { setBody(''); setSpoiler(''); }); }}>
              <textarea value={body} maxLength={2000} rows={2} placeholder="Escreva para o clube" aria-label="Mensagem" onChange={(e) => setBody(e.target.value)} />
              <div>
                {cur && (
                  <label className="spoil">Spoiler até a página
                    <input type="number" inputMode="numeric" min={0} value={spoiler} placeholder="—" onChange={(e) => setSpoiler(e.target.value)} />
                  </label>
                )}
                <button className="btn primary small" disabled={act.isPending || !body.trim()}>Publicar</button>
              </div>
            </form>
            <div className="mural">
              {c.posts.map((p) => {
                const hidden = p.hidden && shown[p.id] == null;
                return (
                  <article key={p.id}>
                    <Link to={`/u/${p.person.username}`}><Avatar person={p.person} size={36} /></Link>
                    <div>
                      <p className="what"><b>{firstName(p.person)}</b>{p.spoiler_page != null && <span className="spoiltag">spoiler · pág. {p.spoiler_page}</span>}</p>
                      {hidden ? (
                        <button className="veiled" disabled={reveal.isPending} onClick={() => reveal.mutate(p.id)}>
                          <Icon name="eyeoff" /><span>Você ainda não chegou à página {p.spoiler_page}.</span><b>Ler mesmo assim</b>
                        </button>
                      ) : <p className="body">{p.body ?? shown[p.id]}</p>}
                      <div className="reacts">
                        <time>{timeAgo(p.at)}</time>
                        {(p.mine || admin) && <button className="act quiet" onClick={() => run('club_delete_post', { p_id: p.id })}>Apagar</button>}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          </Block>
        </div>
        <div className="dfoot">
          <button className="btn line danger"
            onClick={() => { if (window.confirm('Sair deste clube?')) run('leave_club', { p_id: c.id }, 'Você saiu do clube', () => navigate('/leituras?aba=clubes', { replace: true })); }}>
            Sair do clube
          </button>
        </div>
      </div>

      {sheet === 'edit' && <ClubForm open edit={c} onClose={close} />}
      <Sheet open={sheet === 'members'} onClose={close} label="Participantes">
        <h2 className="h2">Participantes</h2>
        <div style={{ marginTop: 10 }}>
          {c.members.map((m) => (
            <div key={m.id} className="row">
              <Link to={`/u/${m.username}`} className="row-main" onClick={close}>
                <Avatar person={m} />
                <span><strong>{m.display_name}</strong><small>{m.role === 'admin' ? 'administra' : 'participa'}{m.progress != null ? ` · ${m.progress}% da leitura atual` : ''}</small></span>
              </Link>
              {admin && m.role === 'member' && <button className="btn small" onClick={() => run('club_set_role', { p_club: c.id, p_user: m.id, p_role: 'admin' }, 'Agora administra o clube')}>Tornar admin</button>}
            </div>
          ))}
        </div>
      </Sheet>
      <Sheet open={sheet === 'propose'} onClose={close} label="Indicar um livro">
        <h2 className="h2">Indicar um livro</h2>
        <form onSubmit={(e) => { e.preventDefault(); if (pick) run('club_propose', { p_club: c.id, p_work: pick }, 'Livro indicado', () => { setPick(''); close(); }); }}>
          {lib.isLoading ? <Loading /> : <WorkPicker entries={lib.data ?? []} value={pick} onChange={setPick} />}
          <p className="muted small">Não está na sua estante? <Link className="link" to="/buscar" onClick={close}>Busque e adicione</Link> primeiro.</p>
          <div className="foot">
            <button type="button" className="btn" onClick={close}>Cancelar</button>
            <button className="btn primary" disabled={!pick || act.isPending}>Indicar</button>
          </div>
        </form>
      </Sheet>
      <Sheet open={sheet === 'milestone'} onClose={close} label="Etapa do cronograma">
        <h2 className="h2">Etapa do cronograma</h2>
        <form onSubmit={(e) => { e.preventDefault(); run('club_milestone', { p_club: c.id, p: ms }, 'Etapa adicionada', () => { setMs({ label: '', until_page: '', due_on: '' }); close(); }); }}>
          <label className="field">O que ler <small className="muted">capítulos ou páginas</small><input value={ms.label} maxLength={120} required placeholder="Capítulos 1 a 5" onChange={(e) => setMs({ ...ms, label: e.target.value })} /></label>
          <div className="two">
            <label className="field">Até a página<input type="number" inputMode="numeric" min={0} value={ms.until_page} onChange={(e) => setMs({ ...ms, until_page: e.target.value })} /></label>
            <div className="field">Até o dia<DateField label="Até o dia" value={ms.due_on} onChange={(v) => setMs({ ...ms, due_on: v })} clearLabel="Sem data" align="end" /></div>
          </div>
          <div className="foot">
            <button type="button" className="btn" onClick={close}>Cancelar</button>
            <button className="btn primary" disabled={act.isPending}>Adicionar</button>
          </div>
        </form>
      </Sheet>
      <Sheet open={sheet === 'meeting'} onClose={close} label="Marcar encontro">
        <h2 className="h2">Marcar encontro</h2>
        <form onSubmit={(e) => { e.preventDefault(); run('club_meeting', { p_club: c.id, p: { ...meet, starts_at: new Date(meet.starts_at).toISOString() } }, 'Encontro marcado', () => { setMeet({ title: '', starts_at: '', place: '' }); close(); }); }}>
          <label className="field">Título<input value={meet.title} maxLength={120} required placeholder="Conversa sobre a parte 1" onChange={(e) => setMeet({ ...meet, title: e.target.value })} /></label>
          <div className="field">Quando
            <div className="when">
              <DateField label="Dia do encontro" value={meet.starts_at.slice(0, 10)} onChange={(v) => setMeet({ ...meet, starts_at: v ? `${v}T${meet.starts_at.slice(11, 16) || '19:00'}` : '' })} />
              <input type="time" aria-label="Hora" required value={meet.starts_at.slice(11, 16)} disabled={!meet.starts_at}
                onChange={(e) => setMeet({ ...meet, starts_at: `${meet.starts_at.slice(0, 10)}T${e.target.value}` })} />
            </div>
          </div>
          <label className="field">Onde <small className="muted">endereço ou link da chamada</small>
            <input value={meet.place} maxLength={300} onChange={(e) => setMeet({ ...meet, place: e.target.value })} />
          </label>
          <div className="foot">
            <button type="button" className="btn" onClick={close}>Cancelar</button>
            <button className="btn primary" disabled={act.isPending}>Marcar</button>
          </div>
        </form>
      </Sheet>
    </>
  );
}
