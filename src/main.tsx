import { StrictMode, useEffect, useRef, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Link, NavLink, Navigate, Route, Routes, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider, queryClient, useAuth, useMe } from './lib/auth';
import { supabase } from './lib/api';
import { Avatar, Icon, Lettering, Toaster, useMedia, type IconName, InviteButton } from './components/ui';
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

const TABS: { to: string; label: string; icon: IconName }[] = [
  { to: '/', label: 'Início', icon: 'home' },
  { to: '/buscar', label: 'Buscar', icon: 'search' },
  { to: '/biblioteca', label: 'Estante', icon: 'library' },
  { to: '/perfil', label: 'Perfil', icon: 'user' },
];

type Theme = 'light' | 'dark';
function useTheme(): [Theme, (t: Theme) => void] {
  const [theme, setTheme] = useState<Theme>(() => (document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light'));
  return [theme, (t) => {
    document.documentElement.dataset.theme = t;
    try { localStorage.setItem('tema', t); } catch { /* sem armazenamento: vale só nesta visita */ }
    setTheme(t);
  }];
}

function Shell({ children }: { children: ReactNode }) {
  const me = useMe();
  const location = useLocation();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [menu, setMenu] = useState(false);
  const [theme, setTheme] = useTheme();
  const wide = useMedia('(min-width: 721px)');
  const field = useRef<HTMLInputElement>(null);
  // No computador, o dock vira o campo de busca. No celular o campo fica no topo da página, longe do teclado.
  const searching = wide && location.pathname === '/buscar';
  const q = params.get('q') ?? '';
  const setQ = (value: string) => {
    const p = new URLSearchParams(params);
    if (value) p.set('q', value); else p.delete('q');
    setParams(p, { replace: true });
  };
  useEffect(() => { setMenu(false); }, [location.pathname]);
  useEffect(() => { if (searching) field.current?.focus(); }, [searching]);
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
      <div className={`usermenu ${menu ? 'open' : ''}`} aria-hidden={!menu}>
        <div className="theme">
          <button className={theme === 'light' ? 'on' : ''} onClick={() => setTheme('light')}><Icon name="sun" />Claro</button>
          <button className={theme === 'dark' ? 'on' : ''} onClick={() => setTheme('dark')}><Icon name="moon" />Escuro</button>
        </div>
        <hr />
        <Link to="/perfil"><Icon name="user" />Meu perfil</Link>
        <Link to="/conexoes"><Icon name="users" />Conexões{me.pending_requests > 0 && <b className="count">{me.pending_requests}</b>}</Link>
        <Link to="/conversas"><Icon name="chat" />Conversas{me.unread_messages > 0 && <b className="count">{me.unread_messages}</b>}</Link>
        <InviteButton className="" />
        <Link to="/importar"><Icon name="upload" />Importar livros</Link>
        <Link to="/ajustes"><Icon name="gear" />Perfil e privacidade</Link>
        {me.is_admin && <Link to="/admin"><Icon name="merge" />Revisar duplicatas</Link>}
        <hr />
        <button onClick={() => supabase.auth.signOut()}><Icon name="out" />Sair</button>
      </div>

      <main className="page" key={location.pathname}>{children}</main>

      <nav className={`dock ${searching ? 'search' : ''}`} aria-label="Navegação principal">
        <div className="items">
          {TABS.map((t) => (
            <NavLink key={t.to} to={t.to} end={t.to === '/'} className={({ isActive }) => `d ${isActive ? 'on' : ''}`} tabIndex={searching ? -1 : 0}>
              <Icon name={t.icon} /><span>{t.label}</span>
            </NavLink>
          ))}
        </div>
        <div className="field">
          <Icon name="search" />
          <input ref={field} value={q} onChange={(e) => setQ(e.target.value)} tabIndex={searching ? 0 : -1} enterKeyHint="search" autoComplete="off"
            placeholder={params.get('aba') === 'pessoas' ? 'Nome ou @usuário' : 'Título, autor ou ISBN'} aria-label="Buscar"
            onKeyDown={(e) => { if (e.key === 'Escape') navigate('/'); }} />
          <button className="x" tabIndex={searching ? 0 : -1} aria-label={q ? 'Limpar busca' : 'Fechar busca'}
            onClick={() => { if (q) { setQ(''); field.current?.focus(); } else navigate('/'); }}>
            <Icon name="x" />
          </button>
        </div>
      </nav>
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
