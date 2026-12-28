import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { rpc, type ConversationRow, type Thread } from '../lib/api';
import { Avatar, Cover, Empty, ErrorNote, Header, Loading, timeAgo } from '../components/ui';

export function ConversationList() {
  const list = useQuery({ queryKey: ['conversations'], queryFn: () => rpc<ConversationRow[]>('list_conversations') });
  return (
    <>
      <Header back title="Conversas" />
      {list.isLoading && <Loading />}
      <ErrorNote error={list.error} />
      {list.data?.length === 0 && (
        <Empty title="Nenhuma conversa ainda">
          <p>Abra um livro que um amigo já leu e toque em “Perguntar”.</p>
        </Empty>
      )}
      {list.data?.map((c) => (
        <Link key={c.id} to={`/conversas/${c.id}`} className="row conv">
          <Cover title={c.work.title} authors={c.work.authors} url={c.work.cover_url} size="sm" />
          <span className="row-text">
            <strong>{c.person.display_name}</strong>
            <small>{c.work.title}</small>
            <span className={c.unread ? 'preview unread' : 'preview'}>{c.last_body}</span>
          </span>
          <small className="muted">{timeAgo(c.last_at)}</small>
        </Link>
      ))}
    </>
  );
}

export function ConversationPage() {
  const { id } = useParams();
  const qc = useQueryClient();
  const [body, setBody] = useState('');
  const end = useRef<HTMLDivElement>(null);
  const thread = useQuery({
    queryKey: ['conversation', id], refetchInterval: 15_000,
    queryFn: () => rpc<Thread>('open_conversation', { p_id: id }),
  });
  const send = useMutation({
    mutationFn: () => rpc('send_message', { p_conversation: id, p_body: body }),
    onSuccess: () => { setBody(''); qc.invalidateQueries({ queryKey: ['conversation', id] }); },
  });
  const count = thread.data?.messages.length;
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [count]);
  useEffect(() => { if (thread.isSuccess) qc.invalidateQueries({ queryKey: ['me'] }); }, [thread.isSuccess, qc]);

  if (thread.isLoading) return <><Header back /><Loading /></>;
  if (!thread.data) return <><Header back /><ErrorNote error={thread.error} /></>;
  const t = thread.data;
  return (
    <div className="thread">
      <Header back title={t.person.display_name} action={<Link to={`/u/${t.person.username}`}><Avatar person={t.person} size={32} /></Link>} />
      <Link to={`/obra/${t.work.id}`} className="thread-book">
        <Cover title={t.work.title} authors={t.work.authors} url={t.work.cover_url} size="sm" />
        <span><small className="muted">Sobre</small><strong>{t.work.title}</strong><small>{t.work.authors}</small></span>
      </Link>
      <div className="bubbles">
        {t.messages.map((m) => (
          <div key={m.id} className={m.mine ? 'bubble mine' : 'bubble'}>
            <p>{m.body}</p>
            <small>{timeAgo(m.at)}</small>
          </div>
        ))}
        <div ref={end} />
      </div>
      <form className="composer" onSubmit={(e) => { e.preventDefault(); if (body.trim()) send.mutate(); }}>
        <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={1} maxLength={2000} placeholder="Escreva uma mensagem" aria-label="Mensagem" />
        <button className="btn primary" disabled={send.isPending || !body.trim()}>Enviar</button>
      </form>
      <ErrorNote error={send.error} />
    </div>
  );
}
