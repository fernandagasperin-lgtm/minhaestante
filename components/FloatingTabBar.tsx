import { Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '@/lib/use-theme';
import { radius, shadows } from '@/lib/theme';

type IconName = React.ComponentProps<typeof Ionicons>['name'];

const TAB_ICONS: Record<string, { active: IconName; inactive: IconName }> = {
  index: { active: 'home', inactive: 'home-outline' },
  library: { active: 'albums', inactive: 'albums-outline' },
  search: { active: 'search', inactive: 'search-outline' },
  profile: { active: 'person', inactive: 'person-outline' },
};

// Using permissive types to avoid dependency on @react-navigation/bottom-tabs internals.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Props = { state: any; descriptors: any; navigation: any };

export function FloatingTabBar({ state, descriptors, navigation }: Props) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();

  return (
    <View style={[styles.wrapper, { paddingBottom: Math.max(insets.bottom, 16) }]}>
      <View
        style={[
          styles.bar,
          {
            backgroundColor: theme.surface,
            borderColor: theme.border,
          },
          shadows.md,
        ]}
      >
        {(state.routes as Array<{ key: string; name: string }>).map((route, index) => {
          const { options } = descriptors[route.key];
          const isFocused = state.index === index;
          const icons = TAB_ICONS[route.name];

          function onPress() {
            const event = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
            if (!isFocused && !event.defaultPrevented) {
              navigation.navigate(route.name);
            }
          }

          return (
            <Pressable
              key={route.key}
              onPress={onPress}
              accessibilityRole="button"
              accessibilityState={isFocused ? { selected: true } : {}}
              accessibilityLabel={options.tabBarAccessibilityLabel}
              style={({ pressed }) => [styles.tab, pressed && { opacity: 0.7 }]}
            >
              <View
                style={[
                  styles.iconWrap,
                  isFocused && { backgroundColor: theme.accentBg },
                ]}
              >
                <Ionicons
                  name={icons ? (isFocused ? icons.active : icons.inactive) : 'ellipse-outline'}
                  size={22}
                  color={isFocused ? theme.accent : theme.textMuted}
                />
              </View>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    alignItems: 'center',
    paddingHorizontal: 32,
  },
  bar: {
    flexDirection: 'row',
    height: 64,
    borderRadius: radius.full,
    borderWidth: 1,
    paddingHorizontal: 8,
    alignItems: 'center',
    width: '100%',
    maxWidth: 340,
  },
  tab: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    height: '100%',
  },
  iconWrap: {
    width: 44,
    height: 44,
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
