// Page album : pochette, lien vers l'artiste, titres dans l'ordre.
import { useQuery } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { MiniPlayer } from '@/components/mini-player';
import { TrackRow } from '@/components/track-row';
import { Colors, Radius } from '@/constants/theme';
import { albumPage } from '@/lib/api';
import { usePlayer } from '@/lib/player';

export default function AlbumScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { playList, current } = usePlayer();
  const q = useQuery({ queryKey: ['album', id], queryFn: () => albumPage(id) });
  const al = q.data;

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <Pressable onPress={() => router.back()} hitSlop={12} style={styles.back}>
        <SymbolView name="chevron.left" tintColor={Colors.text} size={22} />
      </Pressable>
      {!al ? (
        q.isError ? (
          <Text style={styles.error}>Album indisponible : {String(q.error.message)}</Text>
        ) : (
          <ActivityIndicator style={styles.loading} color={Colors.textSecondary} />
        )
      ) : (
        <FlatList
          data={al.tracks}
          keyExtractor={(t) => t.id}
          ListHeaderComponent={
            <View style={styles.header}>
              <Image source={al.art || al.thumb} style={styles.cover} contentFit="cover" />
              <Text style={styles.title}>{al.title}</Text>
              <Pressable
                disabled={!al.artistId}
                onPress={() => al.artistId && router.push({ pathname: '/artist/[id]', params: { id: al.artistId } })}>
                <Text style={styles.artist}>{al.artist}</Text>
              </Pressable>
              <Text style={styles.info}>{[al.kind, al.info].filter(Boolean).join(' · ')}</Text>
              {al.tracks.length > 0 && (
                <Pressable style={styles.play} onPress={() => playList(al.tracks, 0)} accessibilityLabel="Lire l'album">
                  <SymbolView name="play.fill" tintColor={Colors.onAccent} size={22} />
                </Pressable>
              )}
            </View>
          }
          renderItem={({ item, index }) => (
            <TrackRow track={item} active={item.id === current?.id} onPress={() => playList(al.tracks, index)} />
          )}
        />
      )}
      <MiniPlayer />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Colors.background },
  back: { padding: 16, alignSelf: 'flex-start' },
  loading: { marginTop: 60 },
  header: { alignItems: 'center', paddingHorizontal: 24, paddingBottom: 12, gap: 6 },
  cover: { width: 220, height: 220, borderRadius: Radius.lg, backgroundColor: Colors.surfaceHigh, marginBottom: 10 },
  title: { color: Colors.text, fontSize: 22, fontWeight: '800', textAlign: 'center' },
  artist: { color: Colors.text, fontSize: 15, fontWeight: '600' },
  info: { color: Colors.textSecondary, fontSize: 13 },
  play: {
    marginTop: 10,
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: Colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  error: { color: Colors.danger, paddingHorizontal: 16 },
});
