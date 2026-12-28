import { StrictMode, useEffect, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, NavLink, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider, queryClient, useAuth, useMe } from './lib/auth';
import './styles.css';
import Login from './pages/Login';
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

const ICONS = {
  home: 'M4 11.5 12 4l8 7.5V20h-5.5v-5.5h-5V20H4z',
  search: 'M10.5 4a6.5 6.5 0 1 0 4.1 11.6L19.5 20.5 20.9 19l-4.8-4.9A6.5 6.5 0 0 0 10.5 4Zm0 2a4.5 4.5 0 1 1 0 9 4.5 4.5 0 0 1 0-9Z',
  library: 'M5 4h3v16H5zM10 4h3v16h-3zM15.2 5.2l2.9-.8 3.6 14.6-2.9.8z',
  profile: 'M12 4a4 4 0 1 1 0 8 4 4 0 0 1 0-8Zm0 10c4.4 0 8 2.2 8 5v1H4v-1c0-2.8 3.6-5 8-5Z',
};

function Shell({ children }: { children: ReactNode }) {
  const me = useMe();
  const tabs = [
    { to: '/', label: 'Início', icon: ICONS.home, badge: me.pending_requests + me.unread_messages },
    { to: '/buscar', label: 'Buscar', icon: ICONS.search, badge: 0 },
    { to: '/biblioteca', label: 'Biblioteca', icon: ICONS.library, badge: 0 },
    { to: '/perfil', label: 'Perfil', icon: ICONS.profile, badge: 0 },
  ];
  return (
    <div className="shell">
      <main>{children}</main>
      <nav className="tabbar" aria-label="Navegação principal">
        {tabs.map((t) => (
          <NavLink key={t.to} to={t.to} end={t.to === '/'}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d={t.icon} /></svg>
            <span>{t.label}</span>
            {t.badge > 0 && <i className="dot" aria-label={`${t.badge} novidades`} />}
          </NavLink>
        ))}
      </nav>
    </div>
  );
}

function Routed() {
  const { session, me, recovering } = useAuth();
  const location = useLocation();
  useEffect(() => { window.scrollTo(0, 0); }, [location.pathname]);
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
