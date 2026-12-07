// Fiche album (MusicBrainz) : infos, genres, ecoute (album YouTube Music), note 1/2 a 5, notes des potes,
// et terriers expliques (membres, producteur, label, meme genre la meme annee).
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { MiniPlayer } from '@/components/mini-player';
import { formatListeners, GenreChips, RecordTile, StarRating, stars } from '@/components/rym';
import { Shelf } from '@/components/shelf';
import { Colors, Radius } from '@/constants/theme';
import { albumPage } from '@/lib/api';
import { rateRecord, recordPage, recordYoutubeAlbum, type RecordPage } from '@/lib/brain';
import { openArtistByName } from '@/lib/navigation';
import { usePlayer } from '@/lib/player';

export default function RecordScreen() {
  const { mbid } = useLocalSearchParams<{ mbid: string }>();
  const queryClient = useQueryClient();
  const key = ['brain', 'record', mbid];
  const q = useQuery({ queryKey: key, queryFn: () => recordPage(mbid), staleTime: 3600_000 });
  const { playList } = usePlayer();
  const [listen, setListen] = useState<'idle' | 'busy' | 'missing'>('idle');

  const rate = useMutation({
    mutationFn: (rating: number | null) => rateRecord(mbid, rating),
    onMutate: (rating) => {
      // optimiste : l'etoile bouge tout de suite
      queryClient.setQueryData<RecordPage>(key, (old) => (old ? { ...old, myRating: rating } : old));
    },
    onSuccess: (ratings) => {
      queryClient.setQueryData<RecordPage>(key, (old) => (old ? { ...old, ...ratings } : old));
      void queryClient.invalidateQueries({ queryKey: ['brain', 'charts'] });
    },
    onError: () => void queryClient.invalidateQueries({ queryKey: key }),
  });

  const youtubeAlbum = async () => {
    setListen('busy');
    const id = await recordYoutubeAlbum(mbid).catch(() => null);
    setListen(id ? 'idle' : 'missing');
    return id;
  };
  const play = async () => {
    const id = await youtubeAlbum();
    if (!id) return;
    const al = await albumPage(id).catch(() => null);
    if (al?.tracks.length) playList(al.tracks, 0);
  };
  const openYoutube = async () => {
    const id = await youtubeAlbum();
    if (id) router.push({ pathname: '/album/[id]', params: { id } });
  };

  const r = q.data;
  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <Pressable onPress={() => router.back()} hitSlop={12} style={styles.back}>
        <SymbolView name="chevron.left" tintColor={Colors.text} size={22} />
      </Pressable>
      {!r ? (
        q.isError ? (
          <Text style={styles.hint}>Album indisponible : {String(q.error.message)}</Text>
        ) : (
          <View style={styles.center}>
            <ActivityIndicator color={Colors.textSecondary} />
            <Text style={styles.hint}>Première ouverture : MusicBrainz et Wikidata (jusqu’à une minute).</Text>
          </View>
        )
      ) : (
        <ScrollView contentContainerStyle={styles.content}>
          <View style={styles.header}>
            <View style={styles.cover}>
              <Text style={styles.coverFallback}>{r.title}</Text>
              <Image source={r.cover.replace('front-250', 'front-500')} style={StyleSheet.absoluteFill} contentFit="cover" />
            </View>
            <Text style={styles.title}>{r.title}</Text>
            <Pressable onPress={() => void openArtistByName(r.artist)}>
              <Text style={styles.artist}>{r.artist}</Text>
            </Pressable>
            <Text style={styles.meta}>
              {[r.type, r.year, r.label, r.country].filter(Boolean).join(' · ')}
            </Text>
            <Text style={styles.meta}>{formatListeners(r.listeners)}</Text>
          </View>

          <View style={styles.actions}>
            <Pressable style={styles.play} onPress={play} disabled={listen === 'busy'}>
              {listen === 'busy' ? (
                <ActivityIndicator color={Colors.onAccent} />
              ) : (
                <>
                  <SymbolView name="play.fill" tintColor={Colors.onAccent} size={18} />
                  <Text style={styles.playText}>Écouter l’album</Text>
                </>
              )}
            </Pressable>
            <Pressable style={styles.ghost} onPress={openYoutube} accessibilityLabel="Voir les titres">
              <SymbolView name="list.bullet" tintColor={Colors.text} size={18} />
            </Pressable>
          </View>
          {listen === 'missing' && <Text style={styles.hint}>Introuvable sur YouTube Music.</Text>}

          <View style={styles.card}>
            <Text style={styles.cardTitle}>Ta note</Text>
            <StarRating value={r.myRating} onChange={(v) => rate.mutate(v)} />
            {r.average != null && (
              <Text style={styles.meta}>
                Moyenne des potes : {r.average.toLocaleString('fr-FR')} / 5 ({r.friends.length + (r.myRating ? 1 : 0)} notes)
              </Text>
            )}
            {r.friends.map((f) => (
              <View key={f.name} style={styles.friend}>
                <Text style={styles.friendName}>{f.name}</Text>
                <StarRating value={f.rating} size={16} />
                <Text style={styles.friendScore}>{stars(f.rating)}</Text>
              </View>
            ))}
          </View>

          {r.genres.length > 0 && (
            <View style={styles.pad}>
              <Text style={styles.section}>Genres</Text>
              <GenreChips genres={r.genres} />
            </View>
          )}

          {r.holes.map((h) => (
            <Shelf key={h.title} title={h.title}>
              {h.items.map((a) => (
                <RecordTile key={a.mbid} album={a} />
              ))}
            </Shelf>
          ))}
          {r.holes.length === 0 && (
            <Text style={[styles.hint, styles.left]}>
              Pas encore de terriers pour cet album (il n’est pas sur Wikidata) : creuse par ses genres.
            </Text>
          )}
        </ScrollView>
      )}
      <MiniPlayer />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Colors.background },
  back: { paddingHorizontal: 16, paddingVertical: 8, alignSelf: 'flex-start' },
  center: { marginTop: 60, alignItems: 'center', gap: 12, paddingHorizontal: 24 },
  content: { paddingBottom: 32 },
  header: { alignItems: 'center', paddingHorizontal: 24, gap: 4 },
  cover: {
    width: 240,
    height: 240,
    borderRadius: Radius.lg,
    backgroundColor: Colors.surfaceHigh,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 16,
    marginBottom: 12,
  },
  coverFallback: { color: Colors.textSecondary, fontWeight: '800', fontSize: 18, textAlign: 'center' },
  title: { color: Colors.text, fontSize: 24, fontWeight: '900', textAlign: 'center' },
  artist: { color: Colors.text, fontSize: 16, fontWeight: '600' },
  meta: { color: Colors.textSecondary, fontSize: 13, textAlign: 'center' },
  actions: { flexDirection: 'row', gap: 10, paddingHorizontal: 16, marginTop: 18 },
  play: {
    flex: 1,
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 13,
    borderRadius: 999,
    backgroundColor: Colors.accent,
  },
  playText: { color: Colors.onAccent, fontWeight: '800', fontSize: 15 },
  ghost: {
    width: 50,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 999,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  card: { margin: 16, padding: 16, borderRadius: Radius.lg, backgroundColor: Colors.surface, gap: 10, alignItems: 'flex-start' },
  cardTitle: { color: Colors.text, fontSize: 17, fontWeight: '800' },
  friend: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  friendName: { color: Colors.text, fontWeight: '600', minWidth: 80 },
  friendScore: { color: Colors.textSecondary, fontVariant: ['tabular-nums'] },
  pad: { paddingHorizontal: 16 },
  section: { color: Colors.text, fontSize: 20, fontWeight: '800', marginBottom: 10 },
  hint: { color: Colors.textSecondary, fontSize: 14, textAlign: 'center', paddingHorizontal: 24, marginTop: 8 },
  left: { textAlign: 'left', paddingHorizontal: 16, marginTop: 24 },
});
