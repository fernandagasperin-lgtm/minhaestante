import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { rpc, type WorkCard } from '../lib/api';
import { Cover, Empty, ErrorNote, Header, Loading } from '../components/ui';

type Side = WorkCard & { readers: number };
type Suggestion = { id: string; a: Side; b: Side };

/** Fila de possíveis duplicatas. Unir nunca apaga a biblioteca de ninguém. */
export default function Admin() {
  const qc = useQueryClient();
  const list = useQuery({ queryKey: ['merges'], queryFn: () => rpc<Suggestion[]>('list_merges') });
  const act = useMutation({
    mutationFn: ({ fn, args }: { fn: string; args: Record<string, unknown> }) => rpc(fn, args),
    onSuccess: () => qc.invalidateQueries(),
  });
  const side = (w: Side) => (
    <div className="merge-side">
      <Cover title={w.title} authors={w.authors} url={w.cover_url} size="sm" />
      <strong>{w.title}</strong>
      <small>{w.authors}</small>
      <small className="muted">{w.readers} {w.readers === 1 ? 'pessoa' : 'pessoas'}</small>
    </div>
  );
  return (
    <>
      <Header back title="Duplicatas" />
      {list.isLoading && <Loading />}
      <ErrorNote error={list.error ?? act.error} />
      {list.data?.length === 0 && <Empty title="Nada para revisar" />}
      {list.data?.map((s) => {
        const [keep, drop] = s.a.readers >= s.b.readers ? [s.a, s.b] : [s.b, s.a];
        return (
          <div key={s.id} className="merge">
            <div className="merge-pair">{side(s.a)}{side(s.b)}</div>
            <div className="ask-actions">
              <button className="btn small" disabled={act.isPending} onClick={() => act.mutate({ fn: 'reject_merge', args: { p_id: s.id } })}>São livros diferentes</button>
              <button className="btn small primary" disabled={act.isPending}
                onClick={() => act.mutate({ fn: 'merge_works', args: { p_from: drop.id, p_into: keep.id } })}>É o mesmo livro: unir</button>
            </div>
          </div>
        );
      })}
    </>
  );
}
