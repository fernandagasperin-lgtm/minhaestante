import { Link, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { rpc, supabase, type Entry, type Profile } from '../lib/api';
import { useMe } from '../lib/auth';
import { Avatar, ErrorNote, FollowButton, Header, Loading } from '../components/ui';
import { Shelves } from './Library';

const VISIBILITY = { public: 'Perfil público', friends: 'Só para amigos aprovados', private: 'Perfil privado' };

export default function ProfilePage() {
  const me = useMe();
  const params = useParams();
  const username = params.username ?? me.username;
  const profile = useQuery({ queryKey: ['profile', username], queryFn: () => rpc<Profile>('get_profile', { p_username: username }) });
  const library = useQuery({
    queryKey: ['library', username], enabled: !!profile.data?.can_view,
    queryFn: () => rpc<Entry[] | null>('library', { p_username: username }),
  });
  const p = profile.data;

  return (
    <>
      <Header back={!!params.username} title="" />
      {profile.isLoading && <Loading />}
      <ErrorNote error={profile.error} />
      {p && (
        <>
          <div className="profile">
            <Avatar person={p} size={72} />
            <h1>{p.display_name}</h1>
            <p className="muted">@{p.username}</p>
            {p.bio && <p className="bio">{p.bio}</p>}
            <p className="stats">
              {p.counts && <><b>{p.counts.read}</b> lidos · </>}
              <b>{p.followers}</b> {p.followers === 1 ? 'seguidor' : 'seguidores'} · <b>{p.following}</b> seguindo
            </p>
            {p.is_me ? (
              <div className="stack">
                <p className="muted small">{VISIBILITY[p.visibility]}</p>
                <div className="menu">
                  <Link to="/conexoes">Conexões{me.pending_requests > 0 && <b className="count">{me.pending_requests}</b>}</Link>
                  <Link to="/conversas">Conversas{me.unread_messages > 0 && <b className="count">{me.unread_messages}</b>}</Link>
                  <Link to="/importar">Importar livros</Link>
                  <Link to="/ajustes">Perfil e privacidade</Link>
                  {me.is_admin && <Link to="/admin">Revisar duplicatas</Link>}
                  <button onClick={() => supabase.auth.signOut()}>Sair</button>
                </div>
              </div>
            ) : (
              <>
                <FollowButton person={p} />
                {p.follows_me === 'accepted' && <p className="muted small">Segue você</p>}
              </>
            )}
          </div>

          {!p.is_me && !p.can_view && (
            <p className="muted center pad">
              {p.visibility === 'private'
                ? 'Esta pessoa mantém a biblioteca privada.'
                : p.i_follow === 'pending'
                  ? 'Solicitação enviada. A biblioteca aparece quando ela for aceita.'
                  : 'A biblioteca é visível apenas para amigos aprovados. Peça para seguir.'}
            </p>
          )}
          {library.isLoading && <Loading />}
          {library.data && !p.is_me && <Shelves entries={library.data} withCommon />}
        </>
      )}
    </>
  );
}
