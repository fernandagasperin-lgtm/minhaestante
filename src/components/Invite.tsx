import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { rpc } from '../lib/api';
import { Icon, Lettering, Sheet, SLOGAN, toast } from './ui';

const SHARE_TEXT = 'Quero encontrar você na coalé. Guardo minhas leituras lá e vejo o que os amigos estão lendo.';

/** Botão de copiar: o ícone vira um check por um instante, sem aviso à parte. */
export function CopyButton({ text, label = 'Copiar', className = '', children }: { text: string; label?: string; className?: string; children?: (done: boolean) => React.ReactNode }) {
  const [done, setDone] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  async function copy() {
    try { await navigator.clipboard.writeText(text); } catch {
      // Sem permissão para a área de transferência: cai na cópia por seleção.
      const area = document.createElement('textarea');
      area.value = text; area.setAttribute('readonly', ''); area.style.cssText = 'position:fixed;opacity:0';
      document.body.appendChild(area); area.select();
      const ok = document.execCommand('copy');
      area.remove();
      if (!ok) { toast('Não foi possível copiar. Selecione o link e copie.'); return; }
    }
    setDone(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setDone(false), 1800);
  }
  return (
    <button type="button" className={`copybtn ${done ? 'done' : ''} ${className}`} onClick={copy} disabled={!text} aria-label={children ? undefined : done ? 'Copiado' : label}>
      <span className="swap" aria-hidden="true"><Icon name="copy" /><Icon name="check" /></span>
      {children?.(done)}
      <span className="sr" role="status">{done ? 'Copiado' : ''}</span>
    </button>
  );
}

/** Fica montado no app inteiro e abre quando alguém chama `openInvite()`. */
export function InviteHost() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const on = () => setOpen(true);
    window.addEventListener('coale:invite', on);
    return () => window.removeEventListener('coale:invite', on);
  }, []);
  const code = useQuery({ queryKey: ['invite-code'], queryFn: () => rpc<string | null>('invite_code'), enabled: open, staleTime: 5 * 60_000 });
  const url = code.isSuccess ? window.location.origin + import.meta.env.BASE_URL + (code.data ? `?convite=${encodeURIComponent(code.data)}` : '') : '';
  const canShare = typeof navigator.share === 'function';
  async function share() {
    try { await navigator.share({ title: `coalé — ${SLOGAN}`, text: SHARE_TEXT, url }); } catch { /* a pessoa fechou a folha de compartilhar */ }
  }
  return (
    <Sheet open={open} onClose={() => setOpen(false)} label="Convidar alguém">
      <div className="invitebox">
        <Lettering />
        <h2>{SLOGAN}</h2>
        <p className="lead">Convide alguém que você gostaria de encontrar por aqui.</p>
        <div className={`invitelink ${code.isLoading ? 'loading' : ''}`}>
          <span className="url">{code.isError ? 'Não foi possível gerar o link agora.' : url.replace(/^https?:\/\//, '') || ' '}</span>
          <CopyButton text={url} label="Copiar convite" />
        </div>
        <div className="inviteactions">
          {canShare && <button type="button" className="btn primary" onClick={share} disabled={!url}><Icon name="share" />Compartilhar</button>}
          <CopyButton text={url} className={`btn ${canShare ? '' : 'primary'}`}>{(done) => (done ? 'Convite copiado' : 'Copiar convite')}</CopyButton>
        </div>
        <p className="note">Por enquanto, só se chega à coalé por convite.</p>
      </div>
    </Sheet>
  );
}
