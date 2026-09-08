import { Redirect, Tabs } from 'expo-router';
import { useAuth } from '@/lib/auth-context';
import { FloatingTabBar } from '@/components/FloatingTabBar';

export default function TabsLayout() {
  const { session } = useAuth();

  if (!session) return <Redirect href="/(auth)/sign-in" />;

  return (
    <Tabs
      tabBar={(props) => <FloatingTabBar {...props} />}
      screenOptions={{ headerShown: false }}
    >
      <Tabs.Screen name="index" options={{ title: 'Início' }} />
      <Tabs.Screen name="library" options={{ title: 'Biblioteca' }} />
      <Tabs.Screen name="search" options={{ title: 'Buscar' }} />
      <Tabs.Screen name="profile" options={{ title: 'Eu' }} />
    </Tabs>
  );
}
