import { useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Text } from '@/components/Text';
import { Button } from '@/components/Button';
import { useTheme } from '@/lib/use-theme';
import { radius, shadows, spacing } from '@/lib/theme';
import { supabase } from '@/lib/supabase';

type Mode = 'sign_in' | 'sign_up';

export default function SignIn() {
  const theme = useTheme();
  const [mode, setMode] = useState<Mode>('sign_in');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmationSent, setConfirmationSent] = useState(false);

  async function handleSubmit() {
    setError(null);
    setConfirmationSent(false);
    if (!email.trim() || !password.trim()) {
      setError('Preencha e-mail e senha.');
      return;
    }
    setLoading(true);
    try {
      if (mode === 'sign_up') {
        const { data, error: signUpError } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: { data: { display_name: displayName.trim() || 'Leitor' } },
        });
        if (signUpError) throw signUpError;
        if (!data.session) setConfirmationSent(true);
      } else {
        const { error: signInError } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (signInError) throw signInError;
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Não foi possível continuar.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: theme.background }}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView
          contentContainerStyle={styles.scroll}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {/* Brand */}
          <View style={styles.brand}>
            <Text variant="display" weight="bold" style={{ letterSpacing: -1 }}>
              Estante
            </Text>
            <Text variant="body" muted style={{ marginTop: spacing.xs }}>
              {mode === 'sign_up' ? 'Crie sua conta de leitura.' : 'Seus livros. Sua leitura.'}
            </Text>
          </View>

          {/* Form */}
          <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }, shadows.sm]}>
            {mode === 'sign_up' && (
              <View style={styles.field}>
                <Text variant="label" muted style={{ marginBottom: spacing.xs }}>Como prefere ser chamado?</Text>
                <TextInput
                  placeholder="Seu nome"
                  placeholderTextColor={theme.textMuted}
                  value={displayName}
                  onChangeText={setDisplayName}
                  style={[styles.input, { borderColor: theme.border, color: theme.text }]}
                />
              </View>
            )}

            <View style={styles.field}>
              <Text variant="label" muted style={{ marginBottom: spacing.xs }}>E-mail</Text>
              <TextInput
                placeholder="seu@email.com"
                placeholderTextColor={theme.textMuted}
                value={email}
                onChangeText={setEmail}
                autoCapitalize="none"
                autoComplete="email"
                keyboardType="email-address"
                style={[styles.input, { borderColor: theme.border, color: theme.text }]}
              />
            </View>

            <View style={styles.field}>
              <Text variant="label" muted style={{ marginBottom: spacing.xs }}>Senha</Text>
              <TextInput
                placeholder={mode === 'sign_up' ? 'Crie uma senha' : 'Sua senha'}
                placeholderTextColor={theme.textMuted}
                value={password}
                onChangeText={setPassword}
                secureTextEntry
                autoComplete={mode === 'sign_up' ? 'new-password' : 'password'}
                style={[styles.input, { borderColor: theme.border, color: theme.text }]}
              />
            </View>

            {error && (
              <Text variant="small" style={{ color: theme.disliked, marginBottom: spacing.sm }}>
                {error}
              </Text>
            )}

            {confirmationSent && (
              <Text variant="small" style={{ color: theme.liked, marginBottom: spacing.sm }}>
                Verifique seu e-mail para confirmar a conta, depois entre normalmente.
              </Text>
            )}

            <Button
              label={mode === 'sign_up' ? 'Criar conta' : 'Entrar'}
              onPress={handleSubmit}
              loading={loading}
            />
          </View>

          {/* Mode toggle */}
          <Pressable
            onPress={() => { setMode(mode === 'sign_up' ? 'sign_in' : 'sign_up'); setError(null); setConfirmationSent(false); }}
            style={styles.switchMode}
          >
            <Text variant="small" muted>
              {mode === 'sign_up' ? 'Já tem conta? ' : 'Ainda não tem conta? '}
            </Text>
            <Text variant="small" weight="semibold" style={{ color: theme.accent }}>
              {mode === 'sign_up' ? 'Entrar' : 'Criar conta'}
            </Text>
          </Pressable>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  scroll: {
    flexGrow: 1,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.xxl,
    paddingBottom: spacing.xl,
  },
  brand: {
    marginBottom: spacing.xl,
  },
  card: {
    borderRadius: radius.xl,
    borderWidth: 1,
    padding: spacing.lg,
    gap: spacing.md,
  },
  field: {
    gap: spacing.xs,
  },
  input: {
    minHeight: 48,
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    fontSize: 16,
  },
  switchMode: {
    flexDirection: 'row',
    justifyContent: 'center',
    marginTop: spacing.lg,
    paddingVertical: spacing.sm,
  },
});
