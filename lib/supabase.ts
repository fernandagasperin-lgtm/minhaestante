import 'react-native-url-polyfill/auto';
import { AppState, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient } from '@supabase/supabase-js';

export const MOCK_MODE = process.env.EXPO_PUBLIC_MOCK_MODE === 'true';

const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL ?? 'https://mock.supabase.co';
const supabaseAnonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? 'mock-anon-key';

if (!MOCK_MODE && (!process.env.EXPO_PUBLIC_SUPABASE_URL || !process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY)) {
  throw new Error(
    'Faltam EXPO_PUBLIC_SUPABASE_URL / EXPO_PUBLIC_SUPABASE_ANON_KEY. Copie .env.example para .env e preencha com os dados do seu projeto Supabase.'
  );
}

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    storage: AsyncStorage,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
  },
});

// Recomendação oficial do Supabase para React Native: sem isso, o refresh do token
// só roda enquanto o app está em primeiro plano, e o timer pode não retomar direito
// depois de o app ficar minimizado por um tempo — a sessão expira "sozinha" mesmo
// com persistSession ligado. Não se aplica na web (o browser cuida disso).
if (Platform.OS !== 'web') {
  AppState.addEventListener('change', (state) => {
    if (state === 'active') {
      supabase.auth.startAutoRefresh();
    } else {
      supabase.auth.stopAutoRefresh();
    }
  });
}
