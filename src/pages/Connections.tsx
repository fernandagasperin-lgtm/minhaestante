import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { rpc, type Person } from '../lib/api';
import { ErrorNote, FollowButton, Header, InviteButton, Loading, PersonRow } from '../components/ui';

type Data = { following: Person[]; followers: Person[]; requests: Person[] };

export default function Connections() {
  const qc = useQueryClient();
  const data = useQuery({ queryKey: ['connections'], queryFn: () => rpc<Data>('connections') });
  const act = useMutation({
    mutationFn: ({ fn, args }: { fn: string; args: Record<string, unknown> }) => rpc(fn, args),
    onSuccess: () => qc.invalidateQueries(),
  });
  const d = data.data;
  return (
    <>
      <Header back title="Conexões" action={<Link to="/buscar?aba=pessoas" className="btn small primary">Encontrar</Link>} />
      <div className="invite">
        <p><b>Convide alguém que você gostaria de encontrar por aqui.</b><span>Quem abrir o seu link já chega com o convite aplicado.</span></p>
        <InviteButton className="btn small" label="Convidar" />
      </div>
      {data.isLoading && <Loading />}
      <ErrorNote error={data.error ?? act.error} />
      {d && (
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
