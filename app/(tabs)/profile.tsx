import { ScrollView, StyleSheet, Pressable, Share } from 'react-native';
import { View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { Text } from '@/components/Text';
import { Button } from '@/components/Button';
import { useAuth } from '@/lib/auth-context';
import { useTheme } from '@/lib/use-theme';
import { radius, shadows, spacing } from '@/lib/theme';
import { supabase } from '@/lib/supabase';
import { getFriends, getUserBadges } from '@/lib/api';
import { BADGE_DEFINITIONS } from '@/lib/badges';
import { usePreferredLang, LANG_OPTIONS } from '@/lib/use-preferred-lang';

const TAB_BAR_HEIGHT = 96;

function privacyLabel(value?: string) {
  switch (value) {
    case 'friends': return 'Amigos';
    case 'public': return 'Público';
    default: return 'Privado';
  }
}

export default function Profile() {
  const { session } = useAuth();
  const userId = session!.user.id;
  const theme = useTheme();

  const { data: profile } = useQuery({
    queryKey: ['profile', userId],
    queryFn: async () => {
      const { data, error } = await supabase.from('profiles').select('*').eq('id', userId).single();
      if (error) throw error;
      return data;
    },
  });

  const { data: friends = [] } = useQuery({
    queryKey: ['friends', userId],
    queryFn: () => getFriends(userId),
  });

  const { data: earnedBadges = [] } = useQuery({
    queryKey: ['badges', userId],
    queryFn: () => getUserBadges(userId),
  });

  const { lang, setLang } = usePreferredLang();

  const displayName = profile?.display_name ?? session?.user.email ?? 'Leitor';
  const initial = displayName[0]?.toUpperCase() ?? '?';
  const acceptedCount = friends.filter((f) => f.status === 'accepted').length;
  const pendingCount = friends.filter((f) => f.status === 'pending').length;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: theme.background }} edges={['top']}>
      <ScrollView style={{ flex: 1 }} contentContainerStyle={styles.container} showsVerticalScrollIndicator={false}>
        <Text variant="display" weight="bold" style={{ marginTop: spacing.lg, marginBottom: spacing.xl, letterSpacing: -0.5 }}>
          Eu
        </Text>

        {/* Avatar + name */}
        <View style={styles.profileRow}>
          <View style={[styles.avatar, { backgroundColor: theme.accentBg }]}>
            <Text variant="title" weight="bold" style={{ color: theme.accent }}>
              {initial}
            </Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text variant="heading" weight="semibold" numberOfLines={1}>
              {displayName}
            </Text>
            <Text variant="caption" muted style={{ marginTop: 2 }}>
              {session?.user.email}
            </Text>
          </View>
        </View>

        {/* Friends card */}
        <Pressable
          onPress={() => router.push('/friends')}
          style={[styles.card, styles.friendsCard, { backgroundColor: theme.surface, borderColor: theme.border }, shadows.sm]}
        >
          <View style={{ flex: 1 }}>
            <Text variant="label" muted style={{ marginBottom: 4 }}>Amigos & Ranking</Text>
            <Text variant="heading" weight="bold">{acceptedCount} amigos</Text>
          </View>
          {pendingCount > 0 && (
            <View style={[styles.pendingBadge, { backgroundColor: theme.accent }]}>
              <Text variant="caption" weight="bold" style={{ color: '#FFF' }}>{pendingCount}</Text>
            </View>
          )}
          <Text variant="small" muted style={{ marginLeft: spacing.sm }}>›</Text>
        </Pressable>

        {/* Emblemas */}
        {earnedBadges.length > 0 && (
          <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }, shadows.sm, { marginBottom: spacing.md }]}>
            <Text variant="label" muted style={{ marginBottom: spacing.md }}>Conquistas</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
              {earnedBadges.map((b) => {
                const def = BADGE_DEFINITIONS[b.badge_id];
                if (!def) return null;
                return (
                  <View key={b.badge_id} style={[styles.badgeItem, { backgroundColor: theme.accentBg }]}>
                    <Text style={{ fontSize: 22 }}>{def.icon}</Text>
                    <Text variant="label" style={{ color: theme.accent, marginTop: 4, textAlign: 'center' }}>{def.name}</Text>
                  </View>
                );
              })}
            </View>
          </View>
        )}

        {/* Ferramentas */}
        <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border, marginBottom: spacing.md }, shadows.sm]}>
          <Text variant="label" muted style={{ marginBottom: spacing.sm }}>Ferramentas</Text>
          <Pressable onPress={() => router.push('/import/index' as any)} style={styles.toolRow}>
            <Text style={{ fontSize: 16 }}>📂</Text>
            <Text variant="small" style={{ flex: 1 }}>Importar do Goodreads (CSV)</Text>
            <Text variant="caption" muted>›</Text>
          </Pressable>
          <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: theme.border, marginVertical: spacing.xs }} />
          <Pressable onPress={() => router.push('/scan/shelf' as any)} style={styles.toolRow}>
            <Text style={{ fontSize: 16 }}>📸</Text>
            <Text variant="small" style={{ flex: 1 }}>Escanear estante por foto</Text>
            <Text variant="caption" muted>›</Text>
          </Pressable>
        </View>

        {/* Compartilhar biblioteca */}
        <Pressable
          onPress={() => {
            const username = profile?.username ?? session?.user.email?.split('@')[0] ?? 'usuario';
            Share.share({ message: `Veja minha biblioteca no Estante: estante://user/${username}`, url: `https://estante.app/user/${username}` });
          }}
          style={[styles.card, styles.friendsCard, { backgroundColor: theme.surface, borderColor: theme.border, marginBottom: spacing.md }, shadows.sm]}
        >
          <View style={{ flex: 1 }}>
            <Text variant="label" muted style={{ marginBottom: 4 }}>Compartilhar biblioteca</Text>
            <Text variant="small" weight="semibold">Enviar link público da minha biblioteca</Text>
          </View>
          <Text variant="small" muted style={{ marginLeft: spacing.sm }}>›</Text>
        </Pressable>

        {/* Idioma preferencial de busca */}
        <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border, marginBottom: spacing.md }, shadows.sm]}>
          <Text variant="label" muted style={{ marginBottom: spacing.sm }}>Idioma de leitura</Text>
          <Text variant="caption" muted style={{ marginBottom: spacing.md }}>
            Priorizamos livros neste idioma nas buscas.
          </Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs }}>
            {LANG_OPTIONS.map((opt) => {
              const active = lang === opt.code;
              return (
                <Pressable
                  key={opt.code}
                  onPress={() => setLang(opt.code)}
                  style={[
                    styles.langChip,
                    {
                      backgroundColor: active ? theme.accent : theme.accentBg,
                      borderColor: active ? theme.accent : theme.border,
                    },
                  ]}
                >
                  <Text style={{ fontSize: 14 }}>{opt.flag}</Text>
                  <Text
                    variant="caption"
                    weight={active ? 'semibold' : 'regular'}
                    style={{ color: active ? '#FFF' : theme.text }}
                  >
                    {opt.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        {/* Privacy card */}
        <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }, shadows.sm]}>
          <Text variant="label" muted style={{ marginBottom: spacing.md }}>
            Privacidade
          </Text>
          <View style={styles.privacyRow}>
            <Text variant="small" muted>Biblioteca</Text>
            <Text variant="small" weight="semibold">{privacyLabel(profile?.library_privacy)}</Text>
          </View>
          <View style={[styles.privacyRow, { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border, marginTop: spacing.sm, paddingTop: spacing.sm }]}>
            <Text variant="small" muted>Histórico</Text>
            <Text variant="small" weight="semibold">{privacyLabel(profile?.history_privacy)}</Text>
          </View>
        </View>

        <Button
          label="Sair"
          variant="secondary"
          onPress={() => supabase.auth.signOut()}
          style={{ marginBottom: TAB_BAR_HEIGHT, marginTop: spacing.lg }}
        />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.lg,
  },
  profileRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    marginBottom: spacing.xl,
  },
  avatar: {
    width: 56,
    height: 56,
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  card: {
    borderRadius: radius.xl,
    borderWidth: 1,
    padding: spacing.md,
  },
  privacyRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  friendsCard: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: spacing.md,
    padding: spacing.md,
  },
  pendingBadge: {
    width: 20,
    height: 20,
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  toolRow: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: spacing.sm,
    paddingVertical: spacing.xs,
  },
  badgeItem: {
    width: 80,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.xs,
    borderRadius: radius.lg,
    alignItems: 'center',
  },
  langChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    borderRadius: radius.full,
    borderWidth: 1,
  },
});
