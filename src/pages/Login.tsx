import { useState, type FormEvent } from 'react';
import { supabase } from '../lib/api';

const AUTH_ERRORS: [RegExp, string][] = [
  [/invalid login credentials/i, 'E-mail ou senha incorretos.'],
  [/already registered/i, 'Já existe uma conta com esse e-mail.'],
  [/at least 6/i, 'A senha precisa ter pelo menos 6 caracteres.'],
  [/invalid format|validate email/i, 'Confira o e-mail digitado.'],
  [/email not confirmed/i, 'Confirme seu e-mail pelo link que enviamos antes de entrar.'],
  [/database error saving new user/i, 'Código de convite inválido. Peça o código a quem convidou você.'],
  [/rate limit/i, 'Muitas tentativas. Espere um pouco e tente de novo.'],
];
const friendly = (msg: string) => AUTH_ERRORS.find(([re]) => re.test(msg))?.[1] ?? 'Não foi possível concluir. Tente de novo.';

export default function Login({ recovering }: { recovering: boolean }) {
  const [mode, setMode] = useState<'in' | 'up' | 'forgot'>('in');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [invite, setInvite] = useState(() => new URLSearchParams(window.location.search).get('convite') ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setError(''); setNotice('');
    try {
      if (recovering) {
        const { error } = await supabase.auth.updateUser({ password });
        if (error) throw error;
      } else if (mode === 'forgot') {
        const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: window.location.origin + import.meta.env.BASE_URL });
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
      <div className="login-brand">
        <h1>Estante</h1>
        <p>Descubra o que seus amigos estão lendo — e converse com eles sobre os livros.</p>
      </div>
      <form onSubmit={submit} className="form">
        {recovering ? (
          <h2>Crie uma nova senha</h2>
        ) : mode !== 'forgot' && (
          <div className="seg" role="tablist">
            <button type="button" role="tab" aria-selected={mode === 'in'} className={mode === 'in' ? 'on' : ''} onClick={() => setMode('in')}>Entrar</button>
            <button type="button" role="tab" aria-selected={mode === 'up'} className={mode === 'up' ? 'on' : ''} onClick={() => setMode('up')}>Criar conta</button>
          </div>
        )}
        {mode === 'up' && !recovering && (
          <label>Seu nome
            <input value={name} onChange={(e) => setName(e.target.value)} required maxLength={60} autoComplete="name" />
          </label>
        )}
        {mode === 'up' && !recovering && (
          <label>Código de convite
            <input value={invite} onChange={(e) => setInvite(e.target.value)} autoComplete="off" autoCapitalize="none" placeholder="recebido de quem convidou você" />
          </label>
        )}
        {!recovering && (
          <label>E-mail
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" />
          </label>
        )}
        {mode !== 'forgot' && (
          <label>{recovering ? 'Nova senha' : 'Senha'}
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={6}
              autoComplete={mode === 'in' && !recovering ? 'current-password' : 'new-password'} />
          </label>
        )}
        {error && <p className="error" role="alert">{error}</p>}
        {notice && <p className="notice" role="status">{notice}</p>}
        <button className="btn primary block" disabled={busy}>
          {recovering ? 'Salvar senha' : mode === 'in' ? 'Entrar' : mode === 'up' ? 'Criar conta' : 'Enviar link'}
        </button>
        {!recovering && (
          <button type="button" className="link center" onClick={() => { setMode(mode === 'forgot' ? 'in' : 'forgot'); setError(''); setNotice(''); }}>
            {mode === 'forgot' ? 'Voltar' : 'Esqueci a senha'}
          </button>
        )}
      </form>
    </div>
  );
}
