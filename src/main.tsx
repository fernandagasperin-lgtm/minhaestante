import { StrictMode, useEffect, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Link, NavLink, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { QueryClientProvider, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AuthProvider, queryClient, useAuth, useMe } from './lib/auth';
import { rpc, supabase, type Challenge } from './lib/api';
import { Avatar, ErrorNote, Icon, Lettering, Sheet, Toaster, firstName, openLog, toast, type IconName, InviteButton } from './components/ui';
import { LogHost } from './components/Reading';
import './styles.css';
import Login, { InviteGate } from './pages/Login';
import Home from './pages/Home';
import Search from './pages/Search';
import Library from './pages/Library';
import ProfilePage from './pages/Profile';
import Work from './pages/Work';
import { ConversationList, ConversationPage } from './pages/Conversations';
import Settings from './pages/Settings';
import Connections from './pages/Connections';
import ImportPage from './pages/Import';
import Scan from './pages/Scan';
import Shelf from './pages/Shelf';
import Admin from './pages/Admin';
import Privacy from './pages/Privacy';
import Readings from './pages/Readings';
import { ChallengePage } from './pages/Challenges';
import { ClubPage } from './pages/Clubs';

// Link de desafio ou clube: guardamos o código para oferecer a entrada depois do login.
const JOIN_KEY = 'entrar';
(() => {
  const p = new URLSearchParams(window.location.search);
  const kind = p.get('desafio') ? 'desafio' : p.get('clube') ? 'clube' : null;
  if (!kind) return;
  try { localStorage.setItem(JOIN_KEY, JSON.stringify({ kind, code: p.get(kind) })); } catch { /* sem armazenamento */ }
})();

function JoinGate() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [pending, setPending] = useState<{ kind: 'desafio' | 'clube'; code: string } | null>(() => {
    try { return JSON.parse(localStorage.getItem(JOIN_KEY) ?? 'null'); } catch { return null; }
  });
  const forget = () => { try { localStorage.removeItem(JOIN_KEY); } catch { /* nada */ } setPending(null); };
  const challenge = pending?.kind === 'desafio';
  const peek = useQuery({
    queryKey: ['peek', pending?.kind, pending?.code], enabled: !!pending, retry: false,
    queryFn: () => rpc<(Pick<Challenge, 'id' | 'name' | 'owner' | 'member' | 'count'>) | null>('peek_invite', { p_kind: challenge ? 'challenge' : 'club', p_code: pending!.code }),
  });
  const go = (id: string) => { forget(); navigate(challenge ? `/desafio/${id}` : `/clube/${id}`); };
  const join = useMutation({
    mutationFn: () => rpc<string>(challenge ? 'join_challenge' : 'join_club', { p_code: pending!.code }),
    onSuccess: (id) => { toast(challenge ? 'Você entrou no desafio' : 'Você entrou no clube'); qc.invalidateQueries(); go(id); },
  });
  const info = peek.data;
  useEffect(() => {
    if (!pending || !peek.isFetched) return;
    if (!info) forget(); else if (info.member) go(info.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [peek.isFetched, info]);
  return (
    <Sheet open={!!pending && !!info && !info.member} onClose={forget} label="Convite">
      {info && (
        <>
          <span className="label">{challenge ? 'Convite para um desafio' : 'Convite para um clube de leitura'}</span>
          <h2 className="h2" style={{ marginTop: 8 }}>{info.name}</h2>
          <p className="muted small" style={{ marginTop: 6 }}>Criado por {firstName(info.owner)} · {info.count} {info.count === 1 ? 'pessoa' : 'pessoas'}</p>
          {challenge && <p className="muted small" style={{ marginTop: 10 }}>Quem participa vê o que você lê no período do desafio. Anotações e livros escondidos continuam só seus.</p>}
          <ErrorNote error={join.error} />
          <div className="foot">
            <button className="btn" onClick={forget}>Agora não</button>
            <button className="btn primary" disabled={join.isPending} onClick={() => join.mutate()}>Participar</button>
          </div>
        </>
      )}
    </Sheet>
  );
}

const TABS: { to: string; label: string; icon: IconName }[] = [
  { to: '/', label: 'Início', icon: 'home' },
  { to: '/buscar', label: 'Buscar', icon: 'search' },
  { to: '/leituras', label: 'Leituras', icon: 'book' },
  { to: '/biblioteca', label: 'Estante', icon: 'library' },
  { to: '/perfil', label: 'Perfil', icon: 'user' },
];

type Theme = 'light' | 'dark';
function useTheme(): [Theme, (t: Theme) => void] {
  const [theme, setTheme] = useState<Theme>(() => (document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light'));
  return [theme, (t) => {
    // Transição curta só durante a troca, para não animar o resto do uso.
    const root = document.documentElement;
    root.classList.add('theming');
    window.setTimeout(() => root.classList.remove('theming'), 220);
    root.dataset.theme = t;
    try { localStorage.setItem('tema', t); } catch { /* sem armazenamento: vale só nesta visita */ }
    setTheme(t);
  }];
}

function Shell({ children }: { children: ReactNode }) {
  const me = useMe();
  const location = useLocation();
  const [menu, setMenu] = useState(false);
  const [theme, setTheme] = useTheme();
  useEffect(() => { setMenu(false); }, [location.pathname]);
  useEffect(() => {
    if (!menu) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setMenu(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [menu]);

  return (
    <div className="shell">
      <header className="top">
        <Link className="brand" to="/" aria-label="coalé — Início"><Lettering /></Link>
        <Link className="iconbtn" to="/conversas" aria-label={me.unread_messages > 0 ? `Conversas, ${me.unread_messages} não lidas` : 'Conversas'}>
          <Icon name="chat" />{me.unread_messages > 0 && <i className="dot" />}
        </Link>
        <button className="iconbtn" onClick={() => setMenu(!menu)} aria-label="Menu" aria-expanded={menu}>
          <Avatar person={me} size={30} />{me.pending_requests > 0 && <i className="dot" />}
        </button>
      </header>
      {menu && <div className="scrim" onClick={() => setMenu(false)} />}
      <div className={`usermenu ${menu ? 'open' : ''}`} aria-hidden={!menu} inert={!menu}>
        <div className="who">
          <Link to="/perfil" className="me">
            <Avatar person={me} size={36} />
            <span><b>{me.display_name}</b><small>@{me.username}</small></span>
          </Link>
          <Link to="/biblioteca" className="shelf"><Icon name="library" />Estante</Link>
        </div>
        <hr />
        <Link to="/leituras?aba=metas"><Icon name="target" />Metas</Link>
        <Link to="/leituras?aba=desafios"><Icon name="flag" />Desafios</Link>
        <Link to="/leituras?aba=clubes"><Icon name="book" />Clubes de leitura</Link>
        <Link to="/importar"><Icon name="upload" />Importar livros</Link>
        <hr />
        <Link to="/conexoes"><Icon name="users" />Conexões{me.pending_requests > 0 && <b className="count">{me.pending_requests}</b>}</Link>
        <Link to="/conversas"><Icon name="chat" />Conversas{me.unread_messages > 0 && <b className="count">{me.unread_messages}</b>}</Link>
        <InviteButton className="" />
        <hr />
        <Link to="/ajustes"><Icon name="gear" />Perfil e privacidade</Link>
        {me.is_admin && <Link to="/admin"><Icon name="merge" />Revisar duplicatas</Link>}
        <hr />
        <div className="end">
          <button onClick={() => supabase.auth.signOut()}><Icon name="out" />Sair</button>
          <div className="themesw" role="group" aria-label="Tema">
            <button className={theme === 'light' ? 'on' : ''} aria-pressed={theme === 'light'} aria-label="Tema claro" title="Claro" onClick={() => setTheme('light')}><Icon name="sun" /></button>
            <button className={theme === 'dark' ? 'on' : ''} aria-pressed={theme === 'dark'} aria-label="Tema escuro" title="Escuro" onClick={() => setTheme('dark')}><Icon name="moon" /></button>
          </div>
        </div>
      </div>

      <main className="page" key={location.pathname}>{children}</main>

      <nav className="dock" aria-label="Navegação principal">
        <div className="items">
          {TABS.map((t) => (
            <NavLink key={t.to} to={t.to} end={t.to === '/'} className={({ isActive }) => `d ${isActive ? 'on' : ''}`}>
              <Icon name={t.icon} /><span>{t.label}</span>
            </NavLink>
          ))}
        </div>
        <button className="logbtn" onClick={() => openLog()} aria-label="Registrar leitura"><Icon name="plus" /><span>Registrar<em> leitura</em></span></button>
      </nav>
      <LogHost />
      <JoinGate />
      <Toaster />
    </div>
  );
}

function Routed() {
  const { session, me, recovering, needsInvite } = useAuth();
  const location = useLocation();
  useEffect(() => { window.scrollTo(0, 0); }, [location.pathname]);
  if (location.pathname === '/privacidade') return <Privacy />;
  if (needsInvite && !recovering) return <InviteGate />;
  if (!session || !me || recovering) return <Login recovering={recovering} />;
  return (
    <Shell>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/buscar" element={<Search />} />
        <Route path="/biblioteca" element={<Library />} />
        <Route path="/leituras" element={<Readings />} />
        <Route path="/desafio/:id" element={<ChallengePage />} />
        <Route path="/clube/:id" element={<ClubPage />} />
        <Route path="/perfil" element={<ProfilePage />} />
        <Route path="/u/:username" element={<ProfilePage />} />
        <Route path="/obra/:id" element={<Work />} />
        <Route path="/livro" element={<Work />} />
        <Route path="/conversas" element={<ConversationList />} />
        <Route path="/conversas/:id" element={<ConversationPage />} />
        <Route path="/ajustes" element={<Settings />} />
        <Route path="/conexoes" element={<Connections />} />
        <Route path="/importar" element={<ImportPage />} />
        <Route path="/escanear" element={<Scan />} />
        <Route path="/estante" element={<Shelf />} />
        <Route path="/admin" element={<Admin />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Shell>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter basename={import.meta.env.BASE_URL.replace(/\/$/, '')}>
        <AuthProvider>
          <Routed />
        </AuthProvider>
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => {}));
}
