import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useMe } from '../lib/auth';
import { Icon, InviteButton, Seg } from '../components/ui';
import { ConnectionsBody } from './Connections';
import { ConversationsBody } from './Conversations';
import { ChallengesTab } from './Challenges';
import { ClubsTab } from './Clubs';

type Tab = 'pessoas' | 'conversas' | 'desafios' | 'clubes';
const TABS: Tab[] = ['pessoas', 'conversas', 'desafios', 'clubes'];

/** O lugar dos encontros: quem eu sigo, conversas sobre livros, desafios e clubes. */
export default function Friends() {
  const me = useMe();
  const [params, setParams] = useSearchParams();
  const raw = params.get('aba') as Tab | null;
  const tab: Tab = raw && TABS.includes(raw) ? raw : 'pessoas';
  const [creating, setCreating] = useState(false);
  const n = (count: number) => (count > 0 ? ` · ${count}` : '');
  return (
    <>
      <div className="head">
        <h1 className="h1">Entre amigos</h1>
        <div className="head-action">
          {tab === 'pessoas' && (
            <>
              <Link to="/buscar?aba=pessoas" className="btn"><Icon name="search" />Encontrar amigos</Link>
              <InviteButton className="btn primary" />
            </>
          )}
          {tab === 'desafios' && <button className="btn primary" onClick={() => setCreating(true)}><Icon name="plus" />Criar desafio</button>}
          {tab === 'clubes' && <button className="btn primary" onClick={() => setCreating(true)}><Icon name="plus" />Criar clube</button>}
        </div>
      </div>
      <div className="shelfbar">
        <Seg className="scrollx" label="Seções" value={tab}
          onChange={(v) => { setCreating(false); setParams(v === 'pessoas' ? {} : { aba: v }, { replace: true }); }}
          options={[
            { value: 'pessoas', label: `Pessoas${n(me.pending_requests)}` },
            { value: 'conversas', label: `Conversas${n(me.unread_messages)}` },
            { value: 'desafios', label: 'Desafios' },
            { value: 'clubes', label: 'Clubes' },
          ]} />
      </div>
      {tab === 'pessoas' && <ConnectionsBody />}
      {tab === 'conversas' && <ConversationsBody />}
      {tab === 'desafios' && <ChallengesTab creating={creating} onCreated={() => setCreating(false)} />}
      {tab === 'clubes' && <ClubsTab creating={creating} onCreated={() => setCreating(false)} />}
    </>
  );
}
