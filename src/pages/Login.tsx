import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { rpc, supabase } from '../lib/api';
import { Icon, Lettering, Seg } from '../components/ui';

const AUTH_ERRORS: [RegExp, string][] = [
  [/invalid login credentials/i, 'E-mail ou senha incorretos.'],
  [/already registered/i, 'Já existe uma conta com esse e-mail.'],
  [/at least 6/i, 'A senha precisa ter pelo menos 6 caracteres.'],
  [/invalid format|validate email/i, 'Confira o e-mail digitado.'],
  [/email not confirmed/i, 'Confirme seu e-mail pelo link que enviamos antes de entrar.'],
  [/database error saving new user|invite_required/i, 'Código de convite inválido. Peça o código a quem convidou você.'],
  [/rate limit/i, 'Muitas tentativas. Espere um pouco e tente de novo.'],
];
const friendly = (msg: string) => AUTH_ERRORS.find(([re]) => re.test(msg))?.[1] ?? 'Não foi possível concluir. Tente de novo.';

// O botão só aparece quando o login pelo Google está ligado neste ambiente.
const GOOGLE = import.meta.env.VITE_GOOGLE_LOGIN === '1';
const INVITE_KEY = 'convite';
const here = () => window.location.origin + import.meta.env.BASE_URL;

function GoogleMark() {
  return (
    <svg viewBox="0 0 18 18" width="18" height="18" aria-hidden="true">
      <path fill="#4285F4" d="M17.64 9.2c0-.64-.06-1.25-.16-1.84H9v3.48h4.84a4.14 4.14 0 0 1-1.8 2.72v2.26h2.92c1.7-1.57 2.68-3.88 2.68-6.62z" />
      <path fill="#34A853" d="M9 18c2.43 0 4.47-.8 5.96-2.18l-2.92-2.26c-.8.54-1.84.86-3.04.86-2.34 0-4.32-1.58-5.03-3.7H.96v2.33A9 9 0 0 0 9 18z" />
      <path fill="#FBBC05" d="M3.97 10.72a5.4 5.4 0 0 1 0-3.44V4.95H.96a9 9 0 0 0 0 8.1l3.01-2.33z" />
      <path fill="#EA4335" d="M9 3.58c1.32 0 2.5.45 3.44 1.35l2.58-2.58A9 9 0 0 0 .96 4.95l3.01 2.33C4.68 5.16 6.66 3.58 9 3.58z" />
    </svg>
  );
}

/** Entrou pelo Google e ainda não tem perfil: só passa com o código de convite. */
export function InviteGate() {
  const qc = useQueryClient();
  const [code, setCode] = useState(() => { try { return localStorage.getItem(INVITE_KEY) ?? ''; } catch { return ''; } });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const tried = useRef(false);
  async function redeem(value: string) {
    setBusy(true); setError('');
    try {
      await rpc('redeem_invite', { p_code: value });
      try { localStorage.removeItem(INVITE_KEY); } catch { /* sem armazenamento */ }
      await qc.invalidateQueries({ queryKey: ['me'] });
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (/not_authenticated/.test(msg)) await supabase.auth.signOut();
      else setError(/invite_invalid/.test(msg) ? 'Código de convite inválido. Peça o código a quem convidou você.' : 'Não foi possível concluir. Tente de novo.');
    } finally {
      setBusy(false);
    }
  }
  // Veio de um link de convite: tenta o código guardado antes de pedir de novo.
  useEffect(() => {
    if (tried.current || !code.trim()) return;
    tried.current = true;
    redeem(code);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div className="login">
      <div className="login-brand"><i className="ribbon" aria-hidden="true" /><div><Lettering /><p className="slogan">Estantes que se encontram.</p></div></div>
      <form className="form" onSubmit={(e) => { e.preventDefault(); redeem(code); }}>
        <h2>Falta o código de convite</h2>
        <p className="muted small">A coalé está em testes fechados. Para concluir o cadastro, informe o código que você recebeu.</p>
        <label>Código de convite
          <input value={code} onChange={(e) => setCode(e.target.value)} required autoFocus autoComplete="off" autoCapitalize="none" />
        </label>
        {error && <p className="error" role="alert">{error}</p>}
        <button className="btn primary block" disabled={busy || !code.trim()}>Continuar</button>
        <button type="button" className="link center" onClick={() => supabase.auth.signOut()}>Sair</button>
      </form>
    </div>
  );
}

export default function Login({ recovering }: { recovering: boolean }) {
  const [invite, setInvite] = useState(() => new URLSearchParams(window.location.search).get('convite') ?? '');
  // Quem chega por um link de convite veio criar a conta.
  const [mode, setMode] = useState<'in' | 'up' | 'forgot'>(() => (invite ? 'up' : 'in'));
  // Chegou por um link de convite: recebemos a pessoa em vez de pedir um código.
  const [welcomed, setWelcomed] = useState(() => !!invite);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  async function google() {
    setError(''); setNotice('');
    // O código viaja com a pessoa: é conferido logo depois de voltar do Google.
    try { if (invite.trim()) localStorage.setItem(INVITE_KEY, invite.trim()); } catch { /* sem armazenamento: o código é pedido na volta */ }
    const { error } = await supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: here() } });
    if (error) setError('Não foi possível abrir o Google. Tente de novo.');
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setError(''); setNotice('');
    try {
      if (recovering) {
        const { error } = await supabase.auth.updateUser({ password });
        if (error) throw error;
      } else if (mode === 'forgot') {
        const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: here() });
        if (error) throw error;
        setNotice('Se houver uma conta com esse e-mail, enviamos um link para criar uma nova senha.');
      } else if (mode === 'up') {
        const { data, error } = await supabase.auth.signUp({
          email: email.trim(), password, options: { data: { display_name: name.trim(), invite: invite.trim() } },
        });
        if (error) throw error;
        if (!data.session) setNotice('Conta criada. Confirme pelo link que enviamos para o seu e-mail e depois entre.');
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
        if (error) throw error;
      }
    } catch (err) {
      setError(friendly(err instanceof Error ? err.message : ''));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="login">
      <div className="login-brand"><i className="ribbon" aria-hidden="true" /><div><Lettering /><p className="slogan">Estantes que se encontram.</p></div></div>
      <form onSubmit={submit} className="form">
        {welcomed && mode === 'up' && !recovering && (
          <div className="welcome">
            <small>Você recebeu um convite</small>
            <h2>Alguém quer encontrar você por aqui.</h2>
            <p>Crie sua conta para montar a sua estante e ver o que seus amigos estão lendo.</p>
          </div>
        )}
        {recovering ? (
          <h2>Crie uma nova senha</h2>
        ) : mode === 'forgot' ? (
          <h2>Recuperar senha</h2>
        ) : (
          <Seg className="wide" label="Entrar ou criar conta" value={mode} onChange={(m) => { setMode(m); setError(''); setNotice(''); }}
            options={[{ value: 'in', label: 'Entrar' }, { value: 'up', label: 'Criar conta' }]} />
        )}
        {mode === 'up' && !recovering && (
          <label>Seu nome
            <input value={name} onChange={(e) => setName(e.target.value)} required maxLength={60} autoComplete="name" />
          </label>
        )}
        {mode === 'up' && !recovering && (welcomed ? (
          <p className="invited"><Icon name="check" />Convite aplicado<button type="button" className="link" onClick={() => setWelcomed(false)}>usar outro código</button></p>
        ) : (
          <label>Código de convite
            <input value={invite} onChange={(e) => setInvite(e.target.value)} autoComplete="off" autoCapitalize="none" placeholder="recebido de quem convidou você" />
            <small className="muted">Por enquanto, só se chega à coalé por convite.</small>
          </label>
        ))}
        {!recovering && (
          <label>E-mail
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" />
          </label>
        )}
        {mode !== 'forgot' && (
          <label>{recovering ? 'Nova senha' : 'Senha'}
            <span className="pw">
              <input type={show ? 'text' : 'password'} value={password} onChange={(e) => setPassword(e.target.value)} required minLength={6}
                autoComplete={mode === 'in' && !recovering ? 'current-password' : 'new-password'} />
              <button type="button" onClick={() => setShow(!show)} aria-label={show ? 'Esconder a senha' : 'Mostrar a senha'} aria-pressed={show}>
                <Icon name={show ? 'eyeoff' : 'eye'} />
              </button>
            </span>
          </label>
        )}
        {error && <p className="error" role="alert">{error}</p>}
        {notice && <p className="notice" role="status">{notice}</p>}
        <button className="btn primary block" disabled={busy}>
          {recovering ? 'Salvar senha' : mode === 'in' ? 'Entrar' : mode === 'up' ? 'Criar conta' : 'Enviar link'}
        </button>
        {!recovering && mode !== 'forgot' && GOOGLE && (
          <>
            <div className="or"><span>ou</span></div>
            <button type="button" className="btn line block" onClick={google}><GoogleMark />Continuar com Google</button>
          </>
        )}
        {!recovering && (
          <button type="button" className="link center" onClick={() => { setMode(mode === 'forgot' ? 'in' : 'forgot'); setError(''); setNotice(''); }}>
            {mode === 'forgot' ? 'Voltar' : 'Esqueci a senha'}
          </button>
        )}
      </form>
    </div>
  );
}
