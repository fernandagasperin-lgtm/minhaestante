import { Link, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { rpc, type Entry, type Goal, type Overview, type Profile, type ProfileExtras } from '../lib/api';
import { useMe } from '../lib/auth';
import { Avatar, Cover, ErrorNote, FollowButton, Header, Icon, Loading, Slots } from '../components/ui';
import { GoalCard } from './Readings';
import { Shelves } from './Library';

const VISIBILITY = { public: 'perfil público', friends: 'só amigos aprovados', private: 'perfil privado' };

/** O ritmo em uma linha; o calendário inteiro mora no Diário. */
function Rhythm({ username, mine, hidden }: { username: string; mine: boolean; hidden: boolean }) {
  const now = new Date();
  const year = now.getFullYear();
  const over = useQuery({
    queryKey: ['overview', mine ? 'me' : username, year],
    queryFn: () => rpc<Overview | null>('reading_overview', { p_username: mine ? null : username, p_year: year }),
  });
  const o = over.data;
  if (!o || (o.days.length === 0 && o.finished.length === 0)) return null;
  const month = `${year}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const days = o.days.filter((d) => d.d.startsWith(month));
  const pages = days.reduce((sum, d) => sum + d.pages, 0);
  return (
    <section className="rhythm">
      <span className="label">Ritmo de leitura{hidden && <> · <Icon name="lock" /> só você vê</>}</span>
      <p>
        <span><b className="num">{days.length}</b> {days.length === 1 ? 'dia' : 'dias'} de leitura em {now.toLocaleDateString('pt-BR', { month: 'long' })}</span>
        {pages > 0 && <span><b className="num">{pages.toLocaleString('pt-BR')}</b> {pages === 1 ? 'página' : 'páginas'}</span>}
        <span><b className="num">{o.finished.length}</b> {o.finished.length === 1 ? 'livro lido' : 'livros lidos'} em {year}</span>
      </p>
      {mine && <Link to="/leituras" className="more">Diário<Icon name="next" /></Link>}
    </section>
  );
}

export default function ProfilePage() {
  const me = useMe();
  const params = useParams();
  const username = params.username ?? me.username;
  const profile = useQuery({ queryKey: ['profile', username], queryFn: () => rpc<Profile>('get_profile', { p_username: username }) });
  const p = profile.data;
  const library = useQuery({
    queryKey: ['library', p?.is_me ? 'me' : username], enabled: !!p?.can_view,
    queryFn: () => (p!.is_me ? rpc<Entry[]>('library') : rpc<Entry[] | null>('library', { p_username: username })),
  });
  const extras = useQuery({ queryKey: ['extras', username], enabled: !!p?.can_view, queryFn: () => rpc<ProfileExtras | null>('profile_extras', { p_username: username }) });
  // As minhas metas ficam no Diário; no perfil de outra pessoa aparecem as que ela deixa ver.
  const goals = useQuery({ queryKey: ['goals', username], enabled: !!p?.can_view && !p.is_me, queryFn: () => rpc<Goal[]>('goals', { p_username: username }) });
  const x = extras.data;

  return (
    <>
      {params.username && <Header back title="" />}
      {profile.isLoading && <Loading />}
      <ErrorNote error={profile.error} />
      {p && (
        <>
          <section className="prof">
            <Avatar person={p} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <h1 className="h1">{p.display_name}</h1>
              <div className="handle">
                @{p.username}
                {p.is_me && <> · <Icon name="lock" /> {VISIBILITY[p.visibility]}</>}
                {!p.is_me && p.follows_me === 'accepted' && ' · segue você'}
              </div>
              {p.bio && <p className="bio">{p.bio}</p>}
              <p className="stats">
                {p.counts && <span><b>{p.counts.read}</b> {p.counts.read === 1 ? 'lido' : 'lidos'}</span>}
                <span><b>{p.following}</b> seguindo</span>
                <span><b>{p.followers}</b> {p.followers === 1 ? 'seguidor' : 'seguidores'}</span>
              </p>
              <div className="acts">
                {p.is_me ? (
                  <>
                    <Link to="/ajustes" className="btn small">Editar perfil</Link>
                    <Link to="/amigos" className="btn small line">
                      <Icon name="users" />Amigos{me.pending_requests > 0 && <b className="count">{me.pending_requests}</b>}
                    </Link>
                  </>
                ) : <FollowButton person={p} />}
              </div>
            </div>
          </section>

          {!p.is_me && !p.can_view && (
            <p className="muted pad" style={{ maxWidth: '46ch' }}>
              {p.visibility === 'private'
                ? 'Esta pessoa mantém a estante privada.'
                : p.i_follow === 'pending'
                  ? 'Solicitação enviada. A estante aparece quando ela for aceita.'
                  : 'A estante é visível apenas para amigos aprovados. Peça para seguir.'}
            </p>
          )}
          {x && x.favorites.length > 0 && (
            <section className="favs">
              <span className="label"><Icon name="star" />Favoritos</span>
              <div className="covers big">
                {x.favorites.map((w) => <Link key={w.id} to={`/obra/${w.id}`} title={w.title}><Cover title={w.title} authors={w.authors} url={w.cover_url} /></Link>)}
              </div>
            </section>
          )}
          {x && (p.is_me || x.share_reading) && <Rhythm username={p.username} mine={p.is_me} hidden={p.is_me && (!x.share_reading || p.visibility === 'private')} />}
          {x && (x.clubs.length > 0 || x.challenges.length > 0) && (
            <div className="chips" style={{ marginBottom: 22 }}>
              {x.clubs.map((c) => c.member
                ? <Link key={c.id} to={`/clube/${c.id}`} className="chip"><Icon name="users" />{c.name}</Link>
                : <span key={c.id} className="chip"><Icon name="users" />{c.name}</span>)}
              {x.challenges.map((c) => <Link key={c.id} to={`/desafio/${c.id}`} className="chip"><Icon name="flag" />{c.name}</Link>)}
            </div>
          )}
          {(goals.data?.length ?? 0) > 0 && <div className="cards profgoals">{goals.data!.map((g) => <GoalCard key={g.id} goal={g} />)}</div>}
          {library.isLoading && <Loading />}
          <ErrorNote error={library.error} />
          {library.data && library.data.length === 0 && (p.is_me ? <Slots /> : <p className="muted pad">Nenhum livro na estante ainda.</p>)}
          {library.data && library.data.length > 0 && <Shelves entries={library.data} owner={p.is_me ? undefined : p} />}
        </>
      )}
    </>
  );
}
