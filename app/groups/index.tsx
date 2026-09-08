import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { Stack } from 'expo-router';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Ionicons } from '@expo/vector-icons';
import { Text } from '@/components/Text';
import { Button } from '@/components/Button';
import { useAuth } from '@/lib/auth-context';
import { useTheme } from '@/lib/use-theme';
import { radius, shadows, spacing } from '@/lib/theme';
import { createGroup, getGroups, joinGroupByCode, leaveGroup, reactToActivity } from '@/lib/api';

const EMOJIS: Array<'👏' | '❤️' | '📚'> = ['👏', '❤️', '📚'];
const FREQ_OPTIONS = [1, 2, 3, 4, 5, 7];

export default function GroupsScreen() {
  const { session } = useAuth();
  const userId = session!.user.id;
  const theme = useTheme();
  const qc = useQueryClient();

  const [createModal, setCreateModal] = useState(false);
  const [joinModal, setJoinModal] = useState(false);
  const [groupName, setGroupName] = useState('');
  const [groupDesc, setGroupDesc] = useState('');
  const [goalDays, setGoalDays] = useState(3);
  const [inviteCode, setInviteCode] = useState('');
  const [joinError, setJoinError] = useState('');

  const { data: groups = [] } = useQuery({
    queryKey: ['groups', userId],
    queryFn: () => getGroups(userId),
  });

  const createMutation = useMutation({
    mutationFn: () => createGroup(userId, { name: groupName.trim(), description: groupDesc.trim() || undefined, goalDaysPerWeek: goalDays }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['groups', userId] }); setCreateModal(false); setGroupName(''); setGroupDesc(''); setGoalDays(3); },
  });

  const joinMutation = useMutation({
    mutationFn: () => joinGroupByCode(userId, inviteCode),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['groups', userId] }); setJoinModal(false); setInviteCode(''); setJoinError(''); },
    onError: (e: any) => setJoinError(e.message ?? 'Código inválido'),
  });

  const leaveMutation = useMutation({
    mutationFn: ({ groupId }: { groupId: string }) => leaveGroup(userId, groupId),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['groups', userId] }),
  });

  const reactMutation = useMutation({
    mutationFn: ({ activityId, groupId, emoji }: { activityId: string; groupId: string; emoji: string }) =>
      reactToActivity(userId, activityId, groupId, emoji),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['groups', userId] }),
  });

  return (
    <>
      <Stack.Screen options={{ headerShown: false }} />
      <ScrollView style={[styles.root, { backgroundColor: theme.background }]} contentContainerStyle={styles.content}>
        {/* Header */}
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', marginBottom: spacing.lg }}>
          <View>
            <Text variant="display" weight="bold" style={{ letterSpacing: -0.5 }}>Grupos</Text>
            <Text variant="small" muted>{groups.length} {groups.length === 1 ? 'grupo' : 'grupos'}</Text>
          </View>
          <View style={{ flexDirection: 'row', gap: spacing.sm }}>
            <Pressable onPress={() => setJoinModal(true)} style={[styles.headerBtn, { backgroundColor: theme.surface, borderColor: theme.border }, shadows.sm]}>
              <Ionicons name="enter-outline" size={18} color={theme.text} />
            </Pressable>
            <Pressable onPress={() => setCreateModal(true)} style={[styles.headerBtn, { backgroundColor: theme.accent }, shadows.sm]}>
              <Ionicons name="add" size={18} color="#FFF" />
            </Pressable>
          </View>
        </View>

        {groups.length === 0 ? (
          <View style={[styles.emptyCard, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            <Text style={{ fontSize: 40, marginBottom: spacing.sm }}>📖</Text>
            <Text variant="heading" weight="semibold" style={{ marginBottom: spacing.xs }}>Nenhum grupo ainda</Text>
            <Text variant="small" muted style={{ textAlign: 'center', marginBottom: spacing.md }}>Crie um grupo para ler junto com amigos e acompanhar o progresso de todos.</Text>
            <Button label="Criar grupo" onPress={() => setCreateModal(true)} />
          </View>
        ) : (
          groups.map((group: any) => (
            <View key={group.id} style={[styles.groupCard, { backgroundColor: theme.surface, borderColor: theme.border }, shadows.sm]}>
              {/* Header do grupo */}
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: spacing.md }}>
                <View style={{ flex: 1 }}>
                  <Text variant="heading" weight="bold">{group.name}</Text>
                  {group.description ? <Text variant="caption" muted>{group.description}</Text> : null}
                </View>
                <View style={[styles.goalBadge, { backgroundColor: theme.accentBg }]}>
                  <Text variant="caption" weight="bold" style={{ color: theme.accent }}>{group.goal_days_per_week}x/sem</Text>
                </View>
              </View>

              {/* Progresso dos membros esta semana */}
              <Text variant="label" muted style={{ marginBottom: spacing.sm }}>Esta semana</Text>
              {group.members?.map((m: any) => {
                const goal = group.goal_days_per_week;
                const done = m.days_read_this_week ?? 0;
                return (
                  <View key={m.user_id} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginBottom: spacing.sm }}>
                    <View style={[styles.memberAvatar, { backgroundColor: theme.accentBg }]}>
                      <Text variant="caption" weight="bold" style={{ color: theme.accent }}>
                        {m.display_name?.charAt(0)?.toUpperCase()}
                      </Text>
                    </View>
                    <Text variant="caption" style={{ width: 70 }} numberOfLines={1}>{m.user_id === userId ? 'Você' : m.display_name?.split(' ')[0]}</Text>
                    <View style={{ flex: 1, flexDirection: 'row', gap: 4 }}>
                      {Array.from({ length: goal }).map((_, i) => (
                        <View key={i} style={[styles.dayDot, { backgroundColor: i < done ? theme.accent : theme.border, flex: 1 }]} />
                      ))}
                    </View>
                    {m.read_today && (
                      <View style={[styles.todayBadge, { backgroundColor: '#10B981' }]}>
                        <Text variant="label" style={{ color: '#FFF' }}>Hoje ✓</Text>
                      </View>
                    )}
                  </View>
                );
              })}

              {/* Código de convite */}
              <View style={[styles.inviteRow, { backgroundColor: theme.background, borderColor: theme.border }]}>
                <Ionicons name="link-outline" size={14} color={theme.textMuted} />
                <Text variant="caption" muted style={{ marginLeft: 4 }}>Convite: </Text>
                <Text variant="caption" weight="bold" style={{ color: theme.accent }}>{group.invite_code}</Text>
              </View>

              {/* Atividades recentes com reações */}
              {group.recent_activity?.length > 0 && (
                <>
                  <Text variant="label" muted style={{ marginTop: spacing.md, marginBottom: spacing.sm }}>Atividade recente</Text>
                  {group.recent_activity.map((act: any) => (
                    <View key={act.id} style={[styles.activityRow, { borderTopWidth: 1, borderTopColor: theme.border }]}>
                      <View style={{ flex: 1 }}>
                        <Text variant="small" weight="semibold">
                          {act.user_id === userId ? 'Você' : act.display_name}
                        </Text>
                        <Text variant="caption" muted>
                          {act.pages_read > 0 ? `${act.pages_read} págs` : 'leu'} em {act.book_title}
                        </Text>
                      </View>
                      <View style={{ flexDirection: 'row', gap: spacing.xs }}>
                        {act.reactions?.map((r: any) => (
                          <Pressable
                            key={r.emoji}
                            onPress={() => reactMutation.mutate({ activityId: act.id, groupId: group.id, emoji: r.emoji })}
                            style={[styles.reactionBtn, r.reacted && { backgroundColor: theme.accentBg, borderColor: theme.accent }]}
                          >
                            <Text style={{ fontSize: 13 }}>{r.emoji}</Text>
                            {r.count > 0 && <Text variant="label" style={{ color: r.reacted ? theme.accent : theme.textMuted }}>{r.count}</Text>}
                          </Pressable>
                        ))}
                      </View>
                    </View>
                  ))}
                </>
              )}

              {/* Sair do grupo */}
              {group.owner_id !== userId && (
                <Pressable
                  onPress={() => leaveMutation.mutate({ groupId: group.id })}
                  style={{ marginTop: spacing.md, alignSelf: 'flex-end' }}
                >
                  <Text variant="caption" style={{ color: '#EF4444' }}>Sair do grupo</Text>
                </Pressable>
              )}
            </View>
          ))
        )}

        <View style={{ height: 100 }} />
      </ScrollView>

      {/* Modal criar grupo */}
      <Modal visible={createModal} transparent animationType="fade" onRequestClose={() => setCreateModal(false)}>
        <Pressable style={styles.modalOverlay} onPress={() => setCreateModal(false)}>
          <Pressable style={[styles.modalCard, { backgroundColor: theme.surface, borderColor: theme.border }, shadows.lg]} onPress={() => {}}>
            <Text variant="heading" weight="bold" style={{ marginBottom: spacing.md }}>Criar grupo</Text>
            <TextInput
              value={groupName}
              onChangeText={setGroupName}
              placeholder="Nome do grupo"
              placeholderTextColor={theme.textMuted}
              style={[styles.input, { color: theme.text, borderColor: theme.border, backgroundColor: theme.background, marginBottom: spacing.sm }]}
            />
            <TextInput
              value={groupDesc}
              onChangeText={setGroupDesc}
              placeholder="Descrição (opcional)"
              placeholderTextColor={theme.textMuted}
              style={[styles.input, { color: theme.text, borderColor: theme.border, backgroundColor: theme.background, marginBottom: spacing.md }]}
            />
            <Text variant="caption" muted style={{ marginBottom: spacing.sm }}>Meta de dias por semana</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs, marginBottom: spacing.md }}>
              {FREQ_OPTIONS.map((d) => (
                <Pressable
                  key={d}
                  onPress={() => setGoalDays(d)}
                  style={[styles.freqBtn, goalDays === d && { backgroundColor: theme.accent, borderColor: theme.accent }]}
                >
                  <Text variant="caption" weight={goalDays === d ? 'bold' : 'regular'} style={{ color: goalDays === d ? '#FFF' : theme.textMuted }}>{d}x</Text>
                </Pressable>
              ))}
            </View>
            <View style={{ flexDirection: 'row', gap: spacing.sm }}>
              <Button label="Cancelar" variant="secondary" onPress={() => setCreateModal(false)} style={{ flex: 1 }} />
              <Button label="Criar" onPress={() => createMutation.mutate()} loading={createMutation.isPending} style={{ flex: 1 }} />
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      {/* Modal entrar por código */}
      <Modal visible={joinModal} transparent animationType="fade" onRequestClose={() => setJoinModal(false)}>
        <Pressable style={styles.modalOverlay} onPress={() => setJoinModal(false)}>
          <Pressable style={[styles.modalCard, { backgroundColor: theme.surface, borderColor: theme.border }, shadows.lg]} onPress={() => {}}>
            <Text variant="heading" weight="bold" style={{ marginBottom: spacing.md }}>Entrar em um grupo</Text>
            <TextInput
              value={inviteCode}
              onChangeText={(t) => { setInviteCode(t.toUpperCase()); setJoinError(''); }}
              placeholder="Código do convite"
              placeholderTextColor={theme.textMuted}
              style={[styles.input, { color: theme.text, borderColor: joinError ? '#EF4444' : theme.border, backgroundColor: theme.background, marginBottom: spacing.xs }]}
              autoCapitalize="characters"
            />
            {joinError ? <Text variant="caption" style={{ color: '#EF4444', marginBottom: spacing.sm }}>{joinError}</Text> : null}
            <View style={{ flexDirection: 'row', gap: spacing.sm, marginTop: spacing.sm }}>
              <Button label="Cancelar" variant="secondary" onPress={() => setJoinModal(false)} style={{ flex: 1 }} />
              <Button label="Entrar" onPress={() => joinMutation.mutate()} loading={joinMutation.isPending} style={{ flex: 1 }} />
            </View>
          </Pressable>
        </Pressable>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: { paddingHorizontal: spacing.lg, paddingTop: 56 },
  headerBtn: { width: 40, height: 40, borderRadius: radius.full, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  groupCard: { borderRadius: radius.xl, borderWidth: 1, padding: spacing.md, marginBottom: spacing.md },
  emptyCard: { borderRadius: radius.xl, borderWidth: 1, padding: spacing.xl, alignItems: 'center', marginTop: spacing.xl },
  goalBadge: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: radius.full },
  memberAvatar: { width: 28, height: 28, borderRadius: radius.full, alignItems: 'center', justifyContent: 'center' },
  dayDot: { height: 6, borderRadius: 3 },
  todayBadge: { paddingHorizontal: 6, paddingVertical: 3, borderRadius: radius.sm },
  inviteRow: { flexDirection: 'row', alignItems: 'center', padding: spacing.sm, borderRadius: radius.lg, borderWidth: 1, marginTop: spacing.md },
  activityRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: spacing.sm, gap: spacing.sm },
  reactionBtn: { flexDirection: 'row', alignItems: 'center', gap: 3, paddingHorizontal: 8, paddingVertical: 5, borderRadius: radius.full, borderWidth: 1, borderColor: 'transparent' },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'center', alignItems: 'center', padding: spacing.xl },
  modalCard: { width: '100%', borderRadius: radius.xl, borderWidth: 1, padding: spacing.lg },
  input: { borderWidth: 1, borderRadius: radius.lg, padding: spacing.md, fontSize: 15 },
  freqBtn: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: radius.full, borderWidth: 1, borderColor: 'transparent', backgroundColor: 'rgba(0,0,0,0.05)' },
});
