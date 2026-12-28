import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { rpc, STATUS_VERB, type Challenge, type ClubRow, type Entry, type FeedItem, type Goal, type Overview } from '../lib/api';
import { useMe } from '../lib/auth';
import { Avatar, Avatars, Bar, Cover, ErrorNote, firstName, Icon, InviteButton, Loading, Mark, namesOf, openLog, progressLabel, percentOf, timeAgo, todayIso } from '../components/ui';
import { ReadingRow } from '../components/Reading';
import { goalUnit, pace } from './Readings';
import { UNIT as CHALLENGE_UNIT } from './Challenges';

const MINE = { read: 'Você também leu', reading: 'Você está lendo', want: 'Está na sua lista' };

export default function Home() {
  const me = useMe();
  const feed = useQuery({ queryKey: ['feed'], queryFn: () => rpc<FeedItem[]>('feed') });
  const items = feed.data ?? [];
  const year = new Date().getFullYear();
  const over = useQuery({ queryKey: ['overview', 'me', year], queryFn: () => rpc<Overview | null>('reading_overview', { p_username: null, p_year: year }) });
  const goals = useQuery({ queryKey: ['goals', 'me'], queryFn: () => rpc<Goal[]>('goals') });
  const challenges = useQuery({ queryKey: ['challenges'], queryFn: () => rpc<Challenge[]>('challenges') });
  const clubs = useQuery({ queryKey: ['clubs'], queryFn: () => rpc<ClubRow[]>('clubs') });
  const lib = useQuery({ queryKey: ['library', 'me'], queryFn: () => rpc<Entry[]>('library') });
  // Quem acabou de chegar não recebe metas e semanas zeradas: recebe o primeiro passo.
  const fresh = lib.data?.length === 0;
  const reading = over.data?.reading ?? [];
  const main = reading[0];
  const goal = goals.data?.find((g) => g.kind === 'books') ?? goals.data?.[0];
  const today = todayIso();
  const activeChallenges = (challenges.data ?? []).filter((c) => c.ends_on >= today);
  // A semana corrente, de domingo a sábado (a mesma da meta de frequência); os dias que ainda não chegaram ficam apagados.
  const read = new Set(over.data?.days.map((d) => d.d));
  const week = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(); d.setDate(d.getDate() - d.getDay() + i);
    const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    return { iso, letter: 'DSTQQSS'[i], on: read.has(iso), today: iso === today, future: iso > today };
  });
  const weekDays = week.filter((d) => d.on).length;

  // Quem está lendo agora: uma pessoa, um livro.
  const now = items.filter((i) => i.status === 'reading').filter((i, n, all) => all.findIndex((x) => x.person.id === i.person.id) === n);
  // Um cartão por livro: quem registrou por último abre o cartão, os demais aparecem logo abaixo da capa.
  const posts: { first: FeedItem; others: FeedItem[] }[] = [];
  for (const item of items) {
    const post = posts.find((p) => p.first.work.id === item.work.id);
    if (!post) posts.push({ first: item, others: [] });
    else if (item.person.id !== post.first.person.id && !post.others.some((o) => o.person.id === item.person.id)) post.others.push(item);
  }

  return (
    <>
      {me.pending_requests > 0 && (
        <Link to="/amigos" className="banner">
          {me.pending_requests === 1 ? '1 pessoa quer' : `${me.pending_requests} pessoas querem`} seguir você
          <span>Ver</span>
        </Link>
      )}
      <div className="head">
        <h1 className="h1">Olá, {firstName(me)}.</h1>
      </div>

      {fresh && (
        <section className="arrive">
          <h2>Sua estante começa aqui.</h2>
          <p className="muted">Adicione um livro que você está lendo, já leu ou quer ler.</p>
          <Link to="/buscar" className="btn primary"><Icon name="plus" />Adicionar meu primeiro livro</Link>
          <p className="small muted">Já tem uma lista de livros? <Link to="/importar" className="link">Importe sua estante.</Link></p>
        </section>
      )}
      {!fresh && <div className="homegrid">
        <div className="maincol">
        <section className="card">
          <div className="cardhead"><span className="label">Continuar lendo</span><Link to="/biblioteca" className="more">Minha estante</Link></div>
          {over.isLoading && <Loading />}
          {over.isSuccess && !main && (
            <div className="startread">
              <p className="muted">Nenhum livro em andamento.</p>
              <div className="chips">
                <Link to="/biblioteca" className="btn primary"><Icon name="library" />Escolher na minha estante</Link>
                <Link to="/buscar" className="btn"><Icon name="search" />Buscar um livro</Link>
              </div>
            </div>
          )}
          {main && (
            <div className="continue">
              <Link to={`/obra/${main.work.id}`} className="cv"><Cover title={main.work.title} authors={main.work.authors} url={main.work.cover_url} /><i className="ribbon" aria-hidden="true" /></Link>
              <div>
                <Link to={`/obra/${main.work.id}`}><h2 className="h2">{main.work.title}</h2></Link>
                <p className="muted small">{main.work.authors}</p>
                <Bar value={percentOf(main) ?? 0} total={100} label={progressLabel(main)} />
                <p className="small num">{progressLabel(main)}</p>
                <button className="btn primary" onClick={() => openLog(main.work.id)}><Icon name="book" />Registrar leitura</button>
              </div>
            </div>
          )}
          {reading.slice(1, 4).map((e) => <ReadingRow key={e.work.id} entry={e} onLog={() => openLog(e.work.id)} />)}
        </section>
          {(clubs.data?.length ?? 0) > 0 && (
            <div className="clubreads">
            {clubs.data?.map((c) => (
              <Link key={c.id} to={`/clube/${c.id}`} className={`card mini ${c.current ? 'withcover' : ''}`}>
                <span className="label">Clube · {c.name}</span>
                {c.current ? (
                  <>
                    <Cover title={c.current.title} authors={c.current.authors} url={c.current.cover_url} />
                    <b>{c.current.title}</b>
                    <small className="muted">{c.current.authors}</small>
                  </>
                ) : (
                  <>
                    <b>Sem leitura no momento</b>
                    <small className="muted">{c.count} {c.count === 1 ? 'pessoa' : 'pessoas'}</small>
                  </>
                )}
              </Link>
            ))}
            </div>
          )}
        </div>

        <div className="side">
          <section className="card">
            <div className="cardhead"><span className="label">{goal ? goal.name : 'Minha meta'}</span><Link to="/leituras?aba=metas" className="more">Metas</Link></div>
            {goal ? (
              <>
                <p className="big"><b className="ed num">{goal.value.toLocaleString('pt-BR')}</b> de {goal.target.toLocaleString('pt-BR')} {goalUnit(goal)}</p>
                <Bar value={goal.value} total={goal.target} steps={goal.kind === 'books' || goal.kind === 'days_week'} />
                {pace(goal) && <p className="small muted" style={{ marginTop: 8 }}>{pace(goal)}</p>}
              </>
            ) : (
              <>
                <Link to="/leituras?aba=metas&nova=1" className="btn small"><Icon name="target" />Definir uma meta</Link>
              </>
            )}
          </section>
          <section className="card">
            <div className="cardhead"><span className="label">Esta semana</span><Link to="/leituras" className="more">Diário</Link></div>
            <div className="week" role="img" aria-label={`${weekDays} ${weekDays === 1 ? 'dia' : 'dias'} com leitura nesta semana, de domingo a sábado`}>
              {week.map((d) => <span key={d.iso} className={`${d.on ? 'on' : ''} ${d.today ? 'today' : ''} ${d.future ? 'future' : ''}`}><i />{d.letter}</span>)}
            </div>
          </section>
          {activeChallenges.map((c) => {
            const value = c.collective ? c.total : c.mine;
            return (
              <Link key={c.id} to={`/desafio/${c.id}`} className="card mini">
                <span className="label">Desafio · {c.collective ? 'meta do grupo' : 'meta individual'}</span>
                <b>{c.name}</b>
                <Bar value={value} total={c.target} />
                <small className="muted num">{value.toLocaleString('pt-BR')} de {c.target.toLocaleString('pt-BR')} {CHALLENGE_UNIT[c.kind]} · {c.count} {c.count === 1 ? 'pessoa' : 'pessoas'}</small>
              </Link>
            );
          })}
        </div>
      </div>}

      <div className="head friends"><h2 className="h1 sm">Entre amigos</h2>{items.length > 0 && <Link to="/amigos" className="more">Pessoas, conversas e clubes<Icon name="next" /></Link>}</div>
      {feed.isLoading && <Loading />}
      <ErrorNote error={feed.error} />
      {feed.isSuccess && items.length === 0 && (
        <section className="card friendsempty">
          <div>
            <h3 className="h2">Quem você gostaria de encontrar aqui?</h3>
            <p className="muted">Siga alguém para ver o que essa pessoa está lendo, achar livros em comum e pedir uma opinião.</p>
          </div>
          <div className="chips">
            <Link to="/buscar?aba=pessoas" className="btn primary"><Icon name="users" />Encontrar amigos</Link>
            <InviteButton className="btn" />
          </div>
        </section>
      )}

      {now.length > 0 && (
        <>
          <div style={{ padding: '4px 0 10px' }}><span className="label">Lendo agora</span></div>
          <div className="now">
            {now.map((i) => (
              <Link key={i.person.id} className="duo" to={`/obra/${i.work.id}`}>
                <span className="who">
                  <Avatar person={i.person} />
                  <Cover title={i.work.title} authors={i.work.authors} url={i.work.cover_url} />
                </span>
                <p>{firstName(i.person)}<span>{i.work.title}</span></p>
              </Link>
            ))}
          </div>
        </>
      )}

      {posts.length > 0 && (
        <>
          <div className="wall">
            {posts.map(({ first, others }) => {
              const read = others.filter((o) => o.status === 'read').map((o) => o.person);
              const rest = others.filter((o) => o.status !== 'read').map((o) => o.person);
              return (
                <article key={first.work.id} className="post">
                  <Link className="by" to={`/u/${first.person.username}`}>
                    <Avatar person={first.person} />
                    <span>
                      <b>{firstName(first.person)}</b>{' '}
                      <span className={`verb ${first.status ?? ''}`}>{first.status ? STATUS_VERB[first.status] : 'tem'}</span>
                    </span>
                    {first.status === 'read' && <Mark state="read" />}
                    <time>{timeAgo(first.at)}</time>
                  </Link>
                  <Link to={`/obra/${first.work.id}`}>
                    <Cover title={first.work.title} authors={first.work.authors} url={first.work.cover_url} />
                    <span className="t">{first.work.title}<span>{first.work.authors}</span></span>
                  </Link>
                  {read.length > 0 && (
                    <div className="also"><Avatars people={read} size={20} /><span>{namesOf(read)} também {read.length > 1 ? 'leram' : 'leu'}</span></div>
                  )}
                  {read.length === 0 && rest.length > 0 && (
                    <div className="also"><Avatars people={rest} size={20} /><span>{namesOf(rest)} também {rest.length > 1 ? 'têm' : 'tem'} na estante</span></div>
                  )}
                  {first.my_status && <p className="mine">{MINE[first.my_status]}</p>}
                </article>
              );
            })}
          </div>
        </>
      )}
    </>
  );
}
