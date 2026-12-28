import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Icon, type IconName } from './ui';

/** Área de envio: arrastar ou escolher no computador; câmera ou galeria no celular. */
export function Dropzone({ accept, icon, title, hint, camera, onFile }: {
  accept: string; icon: IconName; title: string; hint?: string; camera?: boolean; onFile: (file: File) => void;
}) {
  const [over, setOver] = useState(false);
  const pick = useRef<HTMLInputElement>(null);
  const shoot = useRef<HTMLInputElement>(null);
  const touch = typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches;
  const take = (list: FileList | null) => { if (list?.[0]) onFile(list[0]); };
  return (
    <div className={`dropzone ${over ? 'over' : ''}`}
      onDragOver={(e) => { e.preventDefault(); setOver(true); }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); take(e.dataTransfer.files); }}>
      <input ref={pick} type="file" accept={accept} hidden onChange={(e) => { take(e.target.files); e.target.value = ''; }} />
      {camera && <input ref={shoot} type="file" accept={accept} capture="environment" hidden onChange={(e) => { take(e.target.files); e.target.value = ''; }} />}
      <Icon name={icon} />
      <p><b>{title}</b>{hint && <span>{hint}</span>}</p>
      <div className="dzactions">
        {camera && touch ? (
          <>
            <button type="button" className="btn primary small" onClick={() => shoot.current?.click()}><Icon name="camera" />Tirar foto</button>
            <button type="button" className="btn small" onClick={() => pick.current?.click()}>Escolher da galeria</button>
          </>
        ) : (
          <button type="button" className="btn small" onClick={() => pick.current?.click()}>{touch ? 'Escolher arquivo' : 'Escolher do computador'}</button>
        )}
      </div>
    </div>
  );
}

/** Arquivo já escolhido: prévia (imagem) ou ícone, nome, resumo e a opção de trocar. */
export function FileCard({ file, image, children, onClear, busy }: { file: File; image?: boolean; children?: ReactNode; onClear?: () => void; busy?: boolean }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    if (!image) return;
    const u = URL.createObjectURL(file);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [file, image]);
  return (
    <div className={`filecard ${image ? 'photo' : ''}`}>
      {image ? (url && <img src={url} alt="Prévia da foto escolhida" />) : <span className="fileico"><Icon name="file" /></span>}
      <div className="fileinfo">
        <p><b>{file.name}</b>{children && <span>{children}</span>}</p>
        {onClear && <button type="button" className="link" onClick={onClear} disabled={busy}>Trocar</button>}
      </div>
    </div>
  );
}

/** Progresso real: barra determinada quando há total, traço em movimento quando não há. */
export function Progress({ label, done, total, onCancel }: { label: string; done?: number; total?: number; onCancel?: () => void }) {
  const known = typeof done === 'number' && !!total;
  return (
    <div className="jobprog" role="status">
      <p><span>{label}</span>{known && <b>{done} de {total}</b>}</p>
      <span className={`track ${known ? '' : 'loose'}`} role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={known ? total : undefined} aria-valuenow={known ? done : undefined}>
        <i style={known ? { width: `${(done! / total!) * 100}%` } : undefined} />
      </span>
      {onCancel && <button type="button" className="link" onClick={onCancel}>Cancelar</button>}
    </div>
  );
}

export function SkeletonRows({ count = 4 }: { count?: number }) {
  return <div className="skelrows" aria-hidden="true">{Array.from({ length: count }, (_, i) => <div key={i}><i /><span><b /><em /></span></div>)}</div>;
}
