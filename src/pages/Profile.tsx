import { Link, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { rpc, type Entry, type Profile } from '../lib/api';
import { useMe } from '../lib/auth';
import { Avatar, ErrorNote, FollowButton, Header, Icon, Loading, Slots } from '../components/ui';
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
          {library.isLoading && <Loading />}
          <ErrorNote error={library.error} />
          {library.data && library.data.length === 0 && (p.is_me ? <Slots /> : <p className="muted pad">Nenhum livro na estante ainda.</p>)}
          {library.data && library.data.length > 0 && <Shelves entries={library.data} owner={p.is_me ? undefined : p} />}
        </>
      )}
    </>
  );
}
