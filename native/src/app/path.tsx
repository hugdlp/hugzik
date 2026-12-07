// Chemin entre deux titres : on choisit l'arrivee (likes ou recents), le cerveau trace un enchainement par le son.
import { useQuery } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { MiniPlayer } from '@/components/mini-player';
import { TrackRow } from '@/components/track-row';
import { Colors, Radius } from '@/constants/theme';
import type { Track } from '@/lib/api';
import { likedTracks, recentTracks, soundPath } from '@/lib/brain';
import { usePlayer } from '@/lib/player';

export default function PathScreen() {
  const { from, title } = useLocalSearchParams<{ from: string; title?: string }>();
  const { playList, current } = usePlayer();
  const [to, setTo] = useState<Track | null>(null);
  const [filter, setFilter] = useState('');

  const likes = useQuery({ queryKey: ['brain', 'likes'], queryFn: likedTracks });
  const recent = useQuery({ queryKey: ['brain', 'recent'], queryFn: recentTracks });
  const choices = useMemo(() => {
    const seen = new Set([from]);
    const all = [...(likes.data ?? []), ...(recent.data ?? [])].filter((t) => !seen.has(t.id) && seen.add(t.id));
    const f = filter.trim().toLowerCase();
    return f ? all.filter((t) => `${t.title} ${t.artist}`.toLowerCase().includes(f)) : all;
  }, [likes.data, recent.data, filter, from]);

  const path = useQuery({
    queryKey: ['brain', 'path', from, to?.id],
    queryFn: () => soundPath(from, to!.id),
    enabled: !!to,
    refetchInterval: (query) => (query.state.data?.status === 'pending' ? 5000 : false),
  });
  const p = path.data;

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <View style={styles.top}>
        <Pressable onPress={() => (to ? setTo(null) : router.back())} hitSlop={12}>
          <SymbolView name="chevron.left" tintColor={Colors.text} size={22} />
        </Pressable>
        <View style={styles.texts}>
          <Text style={styles.heading}>Chemin</Text>
          <Text numberOfLines={1} style={styles.sub}>
            de {title ?? 'ce titre'}
            {to ? ` à ${to.title}` : ' vers…'}
          </Text>
        </View>
        {p?.status === 'ready' && (
          <Pressable onPress={() => playList(p.tracks, 0)} style={styles.play} accessibilityLabel="Lire le chemin">
            <SymbolView name="play.fill" tintColor={Colors.onAccent} size={18} />
          </Pressable>
        )}
      </View>

      {!to ? (
        <>
          <TextInput
            value={filter}
            onChangeText={setFilter}
            placeholder="Choisis l’arrivée dans tes likes et tes écoutes"
            placeholderTextColor={Colors.textSecondary}
            style={styles.input}
            autoCorrect={false}
          />
          <FlatList
            data={choices}
            keyExtractor={(t) => t.id}
            keyboardShouldPersistTaps="handled"
            renderItem={({ item }) => <TrackRow track={item} onPress={() => setTo(item)} />}
            ListEmptyComponent={
              likes.isLoading ? (
                <ActivityIndicator style={styles.loading} color={Colors.textSecondary} />
              ) : (
                <Text style={styles.hint}>Like quelques titres pour choisir une arrivée.</Text>
              )
            }
          />
        </>
      ) : !p ? (
        <ActivityIndicator style={styles.loading} color={Colors.textSecondary} />
      ) : p.status === 'pending' ? (
        <View style={styles.center}>
          <ActivityIndicator color={Colors.textSecondary} />
          <Text style={styles.hint}>
            Le Pi analyse le son du départ et de l’arrivée (une minute environ). {p.pending} titres en attente.
          </Text>
        </View>
      ) : (
        <FlatList
          data={p.tracks}
          keyExtractor={(t, i) => `${t.id}-${i}`}
          renderItem={({ item, index }) => (
            <TrackRow track={item} active={item.id === current?.id} onPress={() => playList(p.tracks, index)} />
          )}
          ListHeaderComponent={
            <Text style={styles.note}>
              {p.tracks.length} titres qui glissent d’un son à l’autre, choisis parmi {p.pool} titres analysés.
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
  input: {
    marginHorizontal: 16,
    marginBottom: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: Radius.md,
    backgroundColor: Colors.surfaceHigh,
    color: Colors.text,
    fontSize: 15,
  },
  loading: { marginTop: 40 },
  center: { marginTop: 40, alignItems: 'center', gap: 12, paddingHorizontal: 32 },
  hint: { color: Colors.textSecondary, textAlign: 'center', lineHeight: 20, paddingHorizontal: 16, marginTop: 24 },
  note: { color: Colors.textSecondary, fontSize: 13, paddingHorizontal: 16, paddingBottom: 8 },
});
