import { useEffect, useRef, useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { rpc, type ConversationRow, type Thread } from '../lib/api';
import { Avatar, Cover, Empty, ErrorNote, Header, Icon, Loading, timeAgo } from '../components/ui';

/** Endereço antigo: as conversas agora vivem em Amigos. */
export function ConversationList() { return <Navigate to="/amigos?aba=conversas" replace />; }

export function ConversationsBody() {
  const list = useQuery({ queryKey: ['conversations'], queryFn: () => rpc<ConversationRow[]>('list_conversations') });
  return (
    <>
      {list.isLoading && <Loading />}
      <ErrorNote error={list.error} />
      {list.data?.length === 0 && (
        <Empty title="Pergunte o que um amigo achou">
          <p>Na página de um livro que alguém que você segue já leu, toque em “Perguntar”. A conversa fica só entre vocês.</p>
          <Link to="/" className="btn"><Icon name="users" />Ver o que os amigos leram</Link>
        </Empty>
      )}
      <div className="list">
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
      </div>
    </>
  );
}

export function ConversationPage() {
  const { id } = useParams();
  const navigate = useNavigate();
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
      <div className="ctx">
        <button className="iconbtn" onClick={() => navigate(-1)} aria-label="Voltar"><Icon name="back" /></button>
        <Link to={`/obra/${t.work.id}`}><Cover title={t.work.title} url={t.work.cover_url} /></Link>
        <p><Link to={`/obra/${t.work.id}`}>{t.work.title}</Link><span>com {t.person.display_name}</span></p>
        <Link to={`/u/${t.person.username}`} aria-label={`Perfil de ${t.person.display_name}`}><Avatar person={t.person} size={40} /></Link>
      </div>
      <div className="msgs">
        {t.messages.map((m) => (
          <div key={m.id} className={m.mine ? 'msg me' : 'msg'}>
            {m.body}
            <small>{timeAgo(m.at)}</small>
          </div>
        ))}
        <div ref={end} style={{ height: 90 }} />
      </div>
      <ErrorNote error={send.error} />
      <form className="composer" onSubmit={(e) => { e.preventDefault(); if (body.trim()) send.mutate(); }}>
        <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={1} maxLength={2000} placeholder="Escreva uma mensagem" aria-label="Mensagem" />
        <button className="send" disabled={send.isPending || !body.trim()} aria-label="Enviar"><Icon name="up" /></button>
      </form>
    </div>
  );
}
