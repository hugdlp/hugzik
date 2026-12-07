// Ecran de liste de titres (likes, recents) : en-tete avec retour, liste jouable, mini lecteur.
import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { ActivityIndicator, FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { MiniPlayer } from '@/components/mini-player';
import { TrackRow } from '@/components/track-row';
import { Colors, Radius } from '@/constants/theme';
import type { Track } from '@/lib/api';
import { usePlayer } from '@/lib/player';

type Props = { title: string; queryKey: string[]; load: () => Promise<Track[]>; empty: string };

export function TrackListScreen({ title, queryKey, load, empty }: Props) {
  const { playList, current } = usePlayer();
  const q = useQuery({ queryKey, queryFn: load, staleTime: 0 });
  const tracks = q.data ?? [];

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <View style={styles.top}>
        <Pressable onPress={() => router.back()} hitSlop={12}>
          <SymbolView name="chevron.left" tintColor={Colors.text} size={22} />
        </Pressable>
        <Text style={styles.heading}>{title}</Text>
        {tracks.length > 0 && (
          <Pressable onPress={() => playList(tracks, 0)} style={styles.play} accessibilityLabel="Tout lire">
            <SymbolView name="play.fill" tintColor={Colors.onAccent} size={18} />
          </Pressable>
        )}
      </View>
      {q.isLoading ? (
        <ActivityIndicator style={styles.center} color={Colors.textSecondary} />
      ) : q.isError ? (
        <Text style={[styles.center, styles.error]}>Impossible de charger : {String(q.error.message)}</Text>
      ) : (
        <FlatList
          style={styles.list}
          data={tracks}
          keyExtractor={(t) => t.id}
          refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} tintColor={Colors.textSecondary} />}
          renderItem={({ item, index }) => (
            // comme une playlist Spotify : on joue ce titre puis la suite de la liste
            <TrackRow track={item} active={item.id === current?.id} onPress={() => playList(tracks, index)} />
          )}
          ListHeaderComponent={tracks.length ? <Text style={styles.count}>{tracks.length} titres</Text> : undefined}
          ListEmptyComponent={<Text style={[styles.center, styles.hint]}>{empty}</Text>}
        />
      )}
      <MiniPlayer />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Colors.background },
  top: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 16, paddingVertical: 8 },
  heading: { flex: 1, color: Colors.text, fontSize: 24, fontWeight: '800' },
  play: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: Colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  list: { flex: 1 },
  count: { color: Colors.textSecondary, paddingHorizontal: 16, paddingBottom: 4, fontSize: 13 },
  center: { marginTop: 40, alignSelf: 'center', textAlign: 'center', paddingHorizontal: 24, borderRadius: Radius.sm },
  hint: { color: Colors.textSecondary },
  error: { color: Colors.danger },
});
