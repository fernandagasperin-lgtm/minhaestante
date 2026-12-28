import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { QueryClient, useQuery } from '@tanstack/react-query';
import type { Session } from '@supabase/supabase-js';
import { rpc, supabase, type Me } from './api';

export const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 30_000, retry: 1, refetchOnWindowFocus: true } },
});

type Auth = { session: Session | null; me: Me | undefined; recovering: boolean };
const AuthContext = createContext<Auth>({ session: null, me: undefined, recovering: false });
export const useAuth = () => useContext(AuthContext);
export const useMe = () => useContext(AuthContext).me!;

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [recovering, setRecovering] = useState(false);
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((event, s) => {
      setSession(s);
      if (event === 'PASSWORD_RECOVERY') setRecovering(true);
      if (event === 'USER_UPDATED') setRecovering(false);
      if (event === 'SIGNED_OUT') queryClient.clear();
    });
    return () => data.subscription.unsubscribe();
  }, []);
  const me = useQuery({ queryKey: ['me'], queryFn: () => rpc<Me>('me'), enabled: !!session, refetchInterval: 60_000 });
  if (session === undefined || (session && me.isLoading)) return <div className="splash">Estante</div>;
  return <AuthContext.Provider value={{ session, me: me.data, recovering }}>{children}</AuthContext.Provider>;
}
