import { useEffect, useState } from 'react';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider, useAuth } from '@/lib/auth-context';

SplashScreen.preventAutoHideAsync().catch(() => {});

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 1, staleTime: 30_000 } },
});

function RootNavigation() {
  const { isLoading } = useAuth();
  const [splashHidden, setSplashHidden] = useState(false);

  useEffect(() => {
    if (!isLoading && !splashHidden) {
      SplashScreen.hideAsync().catch(() => {});
      setSplashHidden(true);
    }
  }, [isLoading, splashHidden]);

  if (isLoading) return null;

  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="(auth)" />
      <Stack.Screen name="(tabs)" />
      <Stack.Screen name="book/[id]" options={{ presentation: 'card' }} />
      <Stack.Screen name="book/preview" options={{ presentation: 'card' }} />
      <Stack.Screen name="friends/index" options={{ presentation: 'card' }} />
      <Stack.Screen name="groups/index" options={{ presentation: 'card' }} />
      <Stack.Screen name="import/index" options={{ presentation: 'card' }} />
      <Stack.Screen name="user/[username]" options={{ presentation: 'card' }} />
      <Stack.Screen name="scan/shelf" options={{ presentation: 'card' }} />
      <Stack.Screen name="scan/page" options={{ presentation: 'card' }} />
    </Stack>
  );
}

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <RootNavigation />
        </AuthProvider>
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}
