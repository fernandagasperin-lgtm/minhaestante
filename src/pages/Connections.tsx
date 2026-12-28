import { Navigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { rpc, type Person } from '../lib/api';
import { ErrorNote, FollowButton, Loading, PersonRow } from '../components/ui';

type Data = { following: Person[]; followers: Person[]; requests: Person[] };

/** Endereço antigo: as conexões agora vivem em Amigos. */
export default function Connections() { return <Navigate to="/amigos" replace />; }

export function ConnectionsBody() {
  const qc = useQueryClient();
  const data = useQuery({ queryKey: ['connections'], queryFn: () => rpc<Data>('connections') });
  const act = useMutation({
    mutationFn: ({ fn, args }: { fn: string; args: Record<string, unknown> }) => rpc(fn, args),
    onSuccess: () => qc.invalidateQueries(),
  });
  const d = data.data;
  return (
    <>
      {data.isLoading && <Loading />}
      <ErrorNote error={data.error ?? act.error} />
      {d && d.following.length === 0 && d.followers.length === 0 && d.requests.length === 0 && (
        <section className="card friendsempty">
          <div>
            <h3 className="h2">Quem você gostaria de encontrar aqui?</h3>
            <p className="muted">Siga alguém para ver a estante dela, descobrir livros em comum e pedir uma opinião. Procure quem já está aqui ou convide alguém.</p>
          </div>
        </section>
      )}
      {d && (d.following.length > 0 || d.followers.length > 0 || d.requests.length > 0) && (
        <>
          {d.requests.length > 0 && (
            <section className="block">
              <h3 className="section">Querem seguir você</h3>
              {d.requests.map((p) => (
                <PersonRow key={p.id} person={p}>
                  <button className="btn small" disabled={act.isPending}
                    onClick={() => act.mutate({ fn: 'respond_follow', args: { p_follower: p.id, p_accept: false } })}>Recusar</button>
                  <button className="btn small primary" disabled={act.isPending}
                    onClick={() => act.mutate({ fn: 'respond_follow', args: { p_follower: p.id, p_accept: true } })}>Aceitar</button>
                </PersonRow>
              ))}
            </section>
          )}
          <section className="block">
            <h3 className="section">Você segue</h3>
            {d.following.length === 0 && <p className="muted pad">Você ainda não segue ninguém.</p>}
            {d.following.map((p) => (
              <PersonRow key={p.id} person={p} note={p.i_follow === 'pending' ? 'Aguardando aprovação' : undefined}>
                <FollowButton person={p} />
              </PersonRow>
            ))}
          </section>
          <section className="block">
            <h3 className="section">Seguem você</h3>
            {d.followers.length === 0 && <p className="muted pad">Ninguém segue você ainda.</p>}
            {d.followers.map((p) => (
              <PersonRow key={p.id} person={p}>
                <button className="btn small" disabled={act.isPending}
                  onClick={() => act.mutate({ fn: 'remove_follower', args: { p_user: p.id } })}>Remover</button>
              </PersonRow>
            ))}
          </section>
        </>
      )}
    </>
  );
}
