import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
  // Publicar sem as variáveis do Supabase geraria um site em branco: melhor o build falhar e dizer por quê.
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  if (mode === 'production') {
    const missing = ['VITE_SUPABASE_URL', 'VITE_SUPABASE_ANON_KEY'].filter((k) => !env[k]);
    if (missing.length) throw new Error(`Faltam as variáveis de ambiente: ${missing.join(', ')}. Veja PUBLICAR.md.`);
    if (/localhost|127\.0\.0\.1/.test(env.VITE_SUPABASE_URL)) throw new Error('VITE_SUPABASE_URL aponta para o banco de testes local. Veja PUBLICAR.md.');
  }
  return {
    base: env.VITE_BASE || '/',
    plugins: [react()],
    server: { port: 5173, strictPort: false },
  };
});
