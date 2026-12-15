import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { DarkTheme, Stack, ThemeProvider } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { BottomChrome } from '@/components/bottom-chrome';
import { Colors } from '@/constants/theme';
import { LibraryProvider } from '@/lib/library';
import { PlayerProvider } from '@/lib/player';

const queryClient = new QueryClient({ defaultOptions: { queries: { retry: 1, staleTime: 5 * 60_000 } } });

const theme = {
  ...DarkTheme,
  colors: { ...DarkTheme.colors, background: Colors.background, card: Colors.background, primary: Colors.accent },
};

export default function RootLayout() {
  return (
    // gestes de la carte des genres (Explorer)
    <GestureHandlerRootView style={{ flex: 1 }}>
      <QueryClientProvider client={queryClient}>
        <LibraryProvider>
          <PlayerProvider>
            <ThemeProvider value={theme}>
              <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: Colors.background } }}>
                <Stack.Screen name="index" options={{ animation: 'none' }} />
                <Stack.Screen name="search" options={{ animation: 'none' }} />
                <Stack.Screen name="library" options={{ animation: 'none' }} />
                <Stack.Screen name="player" options={{ presentation: 'modal' }} />
                <Stack.Screen name="likes" />
                <Stack.Screen name="recent" />
                <Stack.Screen name="settings" />
                <Stack.Screen name="connexion" />
                <Stack.Screen name="artist/[id]" />
                <Stack.Screen name="album/[id]" />
                <Stack.Screen name="explore" options={{ animation: 'none' }} />
                <Stack.Screen name="genre/[mbid]" />
                <Stack.Screen name="record/[mbid]" />
                <Stack.Screen name="charts" />
                <Stack.Screen name="mix/[id]" />
                <Stack.Screen name="radio" />
                <Stack.Screen name="sound/[id]" />
                <Stack.Screen name="path" />
                <Stack.Screen name="friends" />
                <Stack.Screen name="taste" options={{ presentation: 'fullScreenModal' }} />
              </Stack>
              <BottomChrome />
              <StatusBar style="light" />
            </ThemeProvider>
          </PlayerProvider>
        </LibraryProvider>
      </QueryClientProvider>
    </GestureHandlerRootView>
  );
}
