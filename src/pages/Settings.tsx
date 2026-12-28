import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { rpc, type Me } from '../lib/api';
import { useMe } from '../lib/auth';
import { ErrorNote, Header } from '../components/ui';

const VISIBILITY: { value: Me['visibility']; label: string; hint: string }[] = [
  { value: 'public', label: 'Público', hint: 'Qualquer pessoa cadastrada vê sua biblioteca e pode seguir você.' },
  { value: 'friends', label: 'Só amigos aprovados', hint: 'Você aprova quem pode seguir. Só essas pessoas veem sua biblioteca.' },
  { value: 'private', label: 'Privado', hint: 'Ninguém vê sua biblioteca. Você continua vendo a dos amigos.' },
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
    mutationFn: () => rpc<Me>('update_profile', { p_patch: form }),
    onSuccess: () => qc.invalidateQueries(),
  });
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) => { save.reset(); setForm({ ...form, [k]: v }); };

  return (
    <>
      <Header back title="Perfil e privacidade" />
      <form className="form pad" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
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

        <label>Idioma em que você costuma ler
          <select value={form.language} onChange={(e) => set('language', e.target.value)}>
            {LANGUAGES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
          <small className="muted">Títulos e capas aparecem nesse idioma quando houver.</small>
        </label>

        <fieldset>
          <legend>Quem vê sua biblioteca</legend>
          {VISIBILITY.map((o) => (
            <label key={o.value} className="check tall">
              <input type="radio" name="visibility" checked={form.visibility === o.value} onChange={() => set('visibility', o.value)} />
              <span><strong>{o.label}</strong><small>{o.hint}</small></span>
            </label>
          ))}
        </fieldset>

        <fieldset>
          <legend>Ritmo de leitura</legend>
          <label className="check tall">
            <input type="checkbox" checked={form.share_reading} onChange={(e) => set('share_reading', e.target.checked)} />
            <span><strong>Mostrar meu calendário de leitura</strong><small>Quem vê sua biblioteca também vê os dias em que você leu e os livros do ano. Metas têm visibilidade própria.</small></span>
          </label>
        </fieldset>

        <fieldset>
          <legend>Quem pode pedir sua opinião sobre um livro</legend>
          {REQUESTS.map((o) => (
            <label key={o.value} className="check">
              <input type="radio" name="requests" checked={form.requests_from === o.value} onChange={() => set('requests_from', o.value)} />
              {o.label}
            </label>
          ))}
          <small className="muted">Livros que você esconder individualmente nunca aparecem para ninguém.</small>
        </fieldset>

        <ErrorNote error={save.error} />
        <button className="btn primary block" disabled={save.isPending}>{save.isSuccess ? 'Salvo' : 'Salvar'}</button>
      </form>
    </>
  );
}
