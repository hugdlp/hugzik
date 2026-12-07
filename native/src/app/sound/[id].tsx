// « Même son » : les titres les plus proches par le son (tempo, timbre, tonalite) parmi ceux deja analyses.
import { useQuery } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { MiniPlayer } from '@/components/mini-player';
import { TrackRow } from '@/components/track-row';
import { Colors } from '@/constants/theme';
import { soundSimilar } from '@/lib/brain';
import { usePlayer } from '@/lib/player';

export default function SoundScreen() {
  const { id, title } = useLocalSearchParams<{ id: string; title?: string }>();
  const { playList, current } = usePlayer();
  const q = useQuery({
    queryKey: ['brain', 'sound', id],
    queryFn: () => soundSimilar(id),
    // le Pi analyse le titre en priorite : on redemande jusqu'a ce que ce soit pret
    refetchInterval: (query) => (query.state.data?.status === 'pending' ? 5000 : false),
  });
  const d = q.data;
  const list = d?.status === 'ready' ? [d.seed, ...d.tracks] : [];

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <View style={styles.top}>
        <Pressable onPress={() => router.back()} hitSlop={12}>
          <SymbolView name="chevron.left" tintColor={Colors.text} size={22} />
        </Pressable>
        <View style={styles.texts}>
          <Text style={styles.heading}>Même son</Text>
          {title ? (
            <Text numberOfLines={1} style={styles.sub}>
              que {title}
            </Text>
          ) : null}
        </View>
        {list.length > 1 && (
          <Pressable onPress={() => playList(list, 0)} style={styles.play} accessibilityLabel="Tout lire">
            <SymbolView name="play.fill" tintColor={Colors.onAccent} size={18} />
          </Pressable>
        )}
      </View>
      {!d ? (
        q.isError ? (
          <Text style={styles.hint}>Indisponible : {String(q.error.message)}</Text>
        ) : (
          <ActivityIndicator style={styles.loading} color={Colors.textSecondary} />
        )
      ) : d.status === 'pending' ? (
        <View style={styles.center}>
          <ActivityIndicator color={Colors.textSecondary} />
          <Text style={styles.hint}>
            Le Pi écoute ce titre pour en analyser le son (une minute environ). {d.analyzed} titres analysés,{' '}
            {d.pending} en attente.
          </Text>
        </View>
      ) : (
        <FlatList
          data={d.tracks}
          keyExtractor={(t) => t.id}
          renderItem={({ item, index }) => (
            <TrackRow track={item} active={item.id === current?.id} onPress={() => playList(list, index + 1)} />
          )}
          ListHeaderComponent={
            <Text style={styles.note}>
              Proches par le tempo, le timbre et la tonalité, parmi {d.pool} titres déjà analysés : plus vous écoutez, plus
              c’est fin.
            </Text>
          }
        />
      )}
      <MiniPlayer />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Colors.background },
  top: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 16, paddingVertical: 8 },
  texts: { flex: 1, minWidth: 0 },
  heading: { color: Colors.text, fontSize: 24, fontWeight: '800' },
  sub: { color: Colors.textSecondary, fontSize: 14 },
  play: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: Colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  loading: { marginTop: 40 },
  center: { marginTop: 40, alignItems: 'center', gap: 12, paddingHorizontal: 32 },
  hint: { color: Colors.textSecondary, textAlign: 'center', lineHeight: 20, paddingHorizontal: 16 },
  note: { color: Colors.textSecondary, fontSize: 13, paddingHorizontal: 16, paddingBottom: 8, lineHeight: 18 },
});
