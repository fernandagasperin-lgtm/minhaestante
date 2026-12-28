import { Link, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { rpc, type Entry, type Goal, type Profile, type ProfileExtras } from '../lib/api';
import { useMe } from '../lib/auth';
import { Avatar, Cover, ErrorNote, FollowButton, Header, Icon, Loading, Slots, firstName } from '../components/ui';
import { ReadingCalendar } from '../components/Reading';
import { GoalCard } from './Readings';
import { Shelves } from './Library';

const VISIBILITY = { public: 'perfil público', friends: 'só amigos aprovados', private: 'perfil privado' };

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
  const goals = useQuery({ queryKey: ['goals', p?.is_me ? 'me' : username], enabled: !!p?.can_view, queryFn: () => rpc<Goal[]>('goals', { p_username: username }) });
  const x = extras.data;
  const shownGoals = (goals.data ?? []).filter((g) => !p?.is_me || g.visibility !== 'private');
  const year = new Date().getFullYear();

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
                {p.counts && <span><b>{p.counts.read}</b> lidos</span>}
                {x && x.read_year > 0 && <span><b>{x.read_year}</b> em {year}</span>}
                <span><b>{p.following}</b> seguindo</span>
                <span><b>{p.followers}</b> {p.followers === 1 ? 'seguidor' : 'seguidores'}</span>
              </p>
              <div className="acts">
                {p.is_me ? (
                  <>
                    <Link to="/ajustes" className="btn small">Editar perfil</Link>
                    <Link to="/conexoes" className="btn small line">
                      <Icon name="users" />Conexões{me.pending_requests > 0 && <b className="count">{me.pending_requests}</b>}
                    </Link>
                  </>
                ) : <FollowButton person={p} />}
              </div>
            </div>
          </section>

          {!p.is_me && !p.can_view && (
            <p className="muted pad" style={{ maxWidth: '46ch' }}>
              {p.visibility === 'private'
                ? 'Esta pessoa mantém a biblioteca privada.'
                : p.i_follow === 'pending'
                  ? 'Solicitação enviada. A biblioteca aparece quando ela for aceita.'
                  : 'A biblioteca é visível apenas para amigos aprovados. Peça para seguir.'}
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
          {x && (x.clubs.length > 0 || x.challenges.length > 0) && (
            <div className="chips" style={{ marginBottom: 22 }}>
              {x.clubs.map((c) => c.member
                ? <Link key={c.id} to={`/clube/${c.id}`} className="chip"><Icon name="users" />{c.name}</Link>
                : <span key={c.id} className="chip"><Icon name="users" />{c.name}</span>)}
              {x.challenges.map((c) => c.member
                ? <Link key={c.id} to={`/desafio/${c.id}`} className="chip"><Icon name="flag" />{c.name}</Link>
                : <span key={c.id} className="chip"><Icon name="flag" />{c.name}</span>)}
            </div>
          )}
          {x && (p.is_me ? x.share_reading : true) && (shownGoals.length > 0 || p.can_view) && (
            <div className="profgrid">
              {(p.is_me || x.share_reading) && <ReadingCalendar username={p.is_me ? undefined : p.username} name={firstName(p)} />}
              {shownGoals.length > 0 && <div className="cards one">{shownGoals.map((g) => <GoalCard key={g.id} goal={g} />)}</div>}
            </div>
          )}
          {library.isLoading && <Loading />}
          <ErrorNote error={library.error} />
          {library.data && library.data.length === 0 && (p.is_me ? <Slots /> : <p className="muted pad">Nenhum livro na estante ainda.</p>)}
          {library.data && library.data.length > 0 && <Shelves entries={library.data} owner={p.is_me ? undefined : p} />}
        </>
      )}
    </>
  );
}
