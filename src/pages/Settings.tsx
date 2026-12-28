import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { rpc, type Me } from '../lib/api';
import { useMe } from '../lib/auth';
import { Select } from '../components/pickers';
import { Seg, ErrorNote, Header, toast } from '../components/ui';

const VISIBILITY: { value: Me['visibility']; label: string; hint: string }[] = [
  { value: 'public', label: 'Público', hint: 'Qualquer pessoa cadastrada vê sua estante e pode seguir você.' },
  { value: 'friends', label: 'Só amigos aprovados', hint: 'Você aprova quem pode seguir. Só essas pessoas veem sua estante.' },
  { value: 'private', label: 'Privado', hint: 'Ninguém vê sua estante. Você continua vendo a dos amigos.' },
];
const REQUESTS: { value: Me['requests_from']; label: string }[] = [
  { value: 'followers', label: 'Quem me segue' },
  { value: 'mutual', label: 'Só quem eu também sigo' },
  { value: 'nobody', label: 'Ninguém' },
];

const LANGUAGES = [['por', 'Português'], ['eng', 'Inglês'], ['spa', 'Espanhol'], ['ita', 'Italiano'], ['fre', 'Francês'], ['ger', 'Alemão']];

export default function Settings() {
  const me = useMe();
  const qc = useQueryClient();
  const [form, setForm] = useState({
    display_name: me.display_name, username: me.username, bio: me.bio ?? '',
    visibility: me.visibility, requests_from: me.requests_from, language: me.language, share_reading: me.share_reading ?? true,
  });
  const save = useMutation({
    mutationFn: (next: typeof form | void) => rpc<Me>('update_profile', { p_patch: next ?? form }),
    onSuccess: () => qc.invalidateQueries(),
  });
  const [tab, setTab] = useState<'perfil' | 'preferencias' | 'privacidade'>('perfil');
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) => { save.reset(); setForm({ ...form, [k]: v }); };

  /** Escolhas (privacidade, idioma) valem na hora; só os campos de texto esperam o Salvar. */
  const choose = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) => {
    const prev = form;
    const next = { ...form, [k]: v };
    setForm(next);
    // Nome, usuário e bio ainda não salvos não entram junto: vão pelo botão Salvar.
    save.mutate({ ...next, display_name: me.display_name, username: me.username, bio: me.bio ?? '' }, {
      onSuccess: () => toast('Alteração salva'),
      onError: () => setForm(prev),
    });
  };

  return (
    <>
      <Header back title="Configurações" />
      <div className="shelfbar settabs">
        <Seg label="Seções" value={tab} onChange={setTab}
          options={[{ value: 'perfil', label: 'Perfil' }, { value: 'preferencias', label: 'Preferências' }, { value: 'privacidade', label: 'Privacidade' }]} />
      </div>
      <form className="form pad" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        {tab === 'perfil' && <>
        <label>Nome
          <input value={form.display_name} onChange={(e) => set('display_name', e.target.value)} required maxLength={60} />
        </label>
        <label>Nome de usuário
          <input value={form.username} onChange={(e) => set('username', e.target.value.toLowerCase())} required
            pattern="[a-z0-9_.]{3,24}" autoCapitalize="none" spellCheck={false} />
          <small className="muted">É por ele que seus amigos encontram você.</small>
        </label>
        <label>Sobre você
          <textarea value={form.bio} onChange={(e) => set('bio', e.target.value)} maxLength={280} rows={3} />
        </label>
        </>}

        {tab === 'preferencias' && <>
        <div className="field">Idioma em que você costuma ler
          <Select className="block" label="Idioma" value={form.language} onChange={(v) => choose('language', v)} search={LANGUAGES.length > 8 ? 'Buscar idioma' : undefined}
            options={LANGUAGES.map(([v, l]) => ({ value: v, label: l }))} />
          <small className="muted">Títulos e capas aparecem nesse idioma quando houver.</small>
        </div>
        </>}

        {tab === 'privacidade' && <>
        <fieldset>
          <legend>Quem vê sua estante</legend>
          <div className="radiocards">
            {VISIBILITY.map((o) => (
              <label key={o.value} className={form.visibility === o.value ? 'on' : ''}>
                <input type="radio" name="visibility" checked={form.visibility === o.value} onChange={() => choose('visibility', o.value)} />
                <span><strong>{o.label}</strong><small>{o.hint}</small></span>
                <i aria-hidden="true" />
              </label>
            ))}
          </div>
        </fieldset>

        <fieldset>
          <legend>Diário de leitura</legend>
          <label className="check tall">
            <input type="checkbox" checked={form.share_reading && form.visibility !== 'private'} disabled={form.visibility === 'private'} onChange={(e) => choose('share_reading', e.target.checked)} />
            <span><strong>Mostrar meu ritmo de leitura</strong><small>{form.visibility === 'private'
              ? 'Com o perfil privado, ninguém vê.'
              : 'Quem vê sua estante também vê os dias em que você leu e os livros do ano.'}</small></span>
          </label>
        </fieldset>

        <fieldset>
          <legend>Quem pode pedir sua opinião sobre um livro</legend>
          <div className="radiocards">
            {REQUESTS.map((o) => (
              <label key={o.value} className={(form.visibility === 'private' ? o.value === 'nobody' : form.requests_from === o.value) ? 'on' : ''}>
                <input type="radio" name="requests" disabled={form.visibility === 'private'} checked={form.visibility === 'private' ? o.value === 'nobody' : form.requests_from === o.value} onChange={() => choose('requests_from', o.value)} />
                <span><strong>{o.label}</strong></span>
                <i aria-hidden="true" />
              </label>
            ))}
          </div>
          <small className="muted">{form.visibility === 'private'
            ? 'Com o perfil privado, ninguém pode pedir.'
            : 'Livros que você esconder nunca aparecem para ninguém. Estantes e metas seguem a escolha de cada uma, sem passar da regra acima.'}</small>
        </fieldset>
        </>}

        <ErrorNote error={save.error} />
        {tab === 'perfil' && <button className="btn primary block" disabled={save.isPending}>{save.isSuccess ? 'Salvo' : 'Salvar'}</button>}
      </form>
    </>
  );
}
