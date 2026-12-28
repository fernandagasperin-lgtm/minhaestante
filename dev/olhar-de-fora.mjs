// Mostra o que uma conta de demonstração enxerga de outra pessoa (banco local).
// uso: node dev/olhar-de-fora.mjs <quem-olha> <dono>
import fs from 'node:fs';
import { createClient } from '@supabase/supabase-js';
const senha = fs.readFileSync(new URL('./seed.mjs', import.meta.url), 'utf8').match(/DEMO_PASSWORD = '([^']+)'/)[1];
const [quem, dono] = process.argv.slice(2);
const c = createClient('http://localhost:54321', 'chave-anon-local', { auth: { persistSession: false, autoRefreshToken: false } });
const { error } = await c.auth.signInWithPassword({ email: `${quem}@demo.local`, password: senha });
if (error) throw error;
const r = async (fn, args) => { const { data, error } = await c.rpc(fn, args); return error ? `ERRO ${error.message}` : data; };
const n = (v) => Array.isArray(v) ? v.length : v;
const perfil = await r('get_profile', { p_username: dono });
const lib = await r('library', { p_username: dono });
const est = await r('shelves', { p_username: dono });
const metas = await r('goals', { p_username: dono });
const ritmo = await r('reading_overview', { p_username: dono });
const extras = await r('profile_extras', { p_username: dono });
console.log(JSON.stringify({
  quem, dono, podeVer: perfil?.can_view ?? perfil?.visible, visibilidade: perfil?.visibility,
  livros: n(lib?.items ?? lib), estantes: Array.isArray(est) ? est.map((s) => s.name) : est,
  metas: Array.isArray(metas) ? metas.map((g) => g.name ?? g.title) : metas,
  ritmo: ritmo && typeof ritmo === 'object' ? { dias: n(ritmo.days), oculto: ritmo.hidden } : ritmo,
  favoritos: n(extras?.favorites), clubes: (extras?.clubs ?? []).map((x) => x.name), desafios: (extras?.challenges ?? []).map((x) => x.name),
}, null, 1));
