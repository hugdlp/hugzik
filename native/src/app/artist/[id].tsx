// Page artiste : titres populaires, radio a curseur, albums, artistes similaires (YouTube Music + ListenBrainz).
import { useQuery } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AlbumTile, ArtistBubble } from '@/components/cards';
import { DiscoverySlider, useRadio } from '@/components/discovery';
import { MiniPlayer } from '@/components/mini-player';
import { Shelf } from '@/components/shelf';
import { TrackRow } from '@/components/track-row';
import { Colors, Radius } from '@/constants/theme';
import { artistPage } from '@/lib/api';
import { artistPrompt, similarArtists } from '@/lib/brain';
import { useLibrary } from '@/lib/library';
import { openArtistByName } from '@/lib/navigation';
import { usePlayer } from '@/lib/player';

const norm = (s: string) => s.normalize('NFKD').replace(/[^\w]/g, '').toLowerCase();

export default function ArtistScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { user } = useLibrary();
  const { playList, current } = usePlayer();
  const radio = useRadio();
  const [showAll, setShowAll] = useState(false);
  const [opening, setOpening] = useState<string | null>(null);

  const page = useQuery({ queryKey: ['artist', id], queryFn: () => artistPage(id) });
  const name = page.data?.name;
  const lbSimilar = useQuery({
    queryKey: ['brain', 'similar', name],
    queryFn: () => similarArtists(name!),
    enabled: !!name && !!user,
    staleTime: 24 * 3600_000,
  });

  if (page.isLoading || !page.data) {
    return (
      <SafeAreaView style={styles.screen}>
        <Back />
        {page.isError ? (
          <Text style={styles.error}>Artiste indisponible : {String(page.error.message)}</Text>
        ) : (
          <ActivityIndicator style={styles.loading} color={Colors.textSecondary} />
        )}
      </SafeAreaView>
    );
  }

  const a = page.data;
  const tracks = showAll ? a.tracks : a.tracks.slice(0, 5);
  // similaires : YouTube Music d'abord (avec photo), puis ceux de ListenBrainz qu'il n'a pas
  const yt = a.related ?? [];
  const known = new Set(yt.map((r) => norm(r.name)));
  const lb = (lbSimilar.data ?? []).filter((s) => !known.has(norm(s.name))).slice(0, 10);
  const openSimilar = async (n: string) => {
    setOpening(n);
    await openArtistByName(n);
    setOpening(null);
  };

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <ScrollView contentContainerStyle={styles.content}>
        <View>
          {a.banner ? <Image source={a.banner} style={styles.banner} contentFit="cover" /> : <View style={styles.bannerEmpty} />}
          <View style={styles.bannerShade} />
          <View style={styles.backOver}>
            <Back />
          </View>
          <Text style={styles.name} numberOfLines={2}>
            {a.name}
          </Text>
        </View>

        <View style={styles.actions}>
          {a.tracks.length > 0 && (
            <Pressable style={styles.play} onPress={() => playList(a.tracks, 0)} accessibilityLabel="Lire les titres populaires">
              <SymbolView name="play.fill" tintColor={Colors.onAccent} size={22} />
            </Pressable>
          )}
          {user && (
            <View style={styles.radioBox}>
              <DiscoverySlider />
              <Pressable style={styles.radioButton} onPress={() => radio.start(artistPrompt(a.name))}>
                {radio.loading ? (
                  <ActivityIndicator color={Colors.text} />
                ) : (
                  <Text style={styles.radioText}>Radio de {a.name}</Text>
                )}
              </Pressable>
            </View>
          )}
        </View>
        {radio.error && <Text style={styles.error}>{radio.error}</Text>}

        <Text style={styles.section}>Populaires</Text>
        {tracks.map((t, i) => (
          <TrackRow key={t.id} track={t} active={t.id === current?.id} onPress={() => playList(a.tracks, i)} />
        ))}
        {a.tracks.length > 5 && (
          <Pressable onPress={() => setShowAll(!showAll)} style={styles.more}>
            <Text style={styles.moreText}>{showAll ? 'Moins' : `Voir les ${a.tracks.length}`}</Text>
          </Pressable>
        )}

        {a.albums.length > 0 && (
          <Shelf title="Albums">
            {a.albums.map((al) => (
              <AlbumTile key={al.id} album={al} onPress={() => router.push({ pathname: '/album/[id]', params: { id: al.id } })} />
            ))}
          </Shelf>
        )}
        {a.singles.length > 0 && (
          <Shelf title="Singles et EP">
            {a.singles.map((al) => (
              <AlbumTile key={al.id} album={al} onPress={() => router.push({ pathname: '/album/[id]', params: { id: al.id } })} />
            ))}
          </Shelf>
        )}
        {(yt.length > 0 || lb.length > 0) && (
          <Shelf title="Artistes similaires" subtitle="YouTube Music et ListenBrainz">
            {yt.map((r) => (
              <ArtistBubble
                key={r.id}
                name={r.name}
                image={r.thumb || r.art}
                onPress={() => router.push({ pathname: '/artist/[id]', params: { id: r.id } })}
              />
            ))}
            {lb.map((s) => (
              <ArtistBubble key={s.mbid} name={s.name} loading={opening === s.name} onPress={() => openSimilar(s.name)} />
            ))}
          </Shelf>
        )}
        {a.description ? <Text style={styles.description}>{a.description}</Text> : null}
      </ScrollView>
      <MiniPlayer />
    </SafeAreaView>
  );
}

function Back() {
  return (
    <Pressable onPress={() => router.back()} hitSlop={12} style={styles.back}>
      <SymbolView name="chevron.left" tintColor={Colors.text} size={22} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Colors.background },
  content: { paddingBottom: 24 },
  loading: { marginTop: 60 },
  banner: { width: '100%', height: 220 },
  bannerEmpty: { width: '100%', height: 140, backgroundColor: Colors.surface },
  bannerShade: { ...StyleSheet.absoluteFill, backgroundColor: '#0006' },
  backOver: { position: 'absolute', top: 0, left: 0 },
  back: { padding: 16, alignSelf: 'flex-start' },
  name: { position: 'absolute', left: 16, right: 16, bottom: 12, color: Colors.text, fontSize: 34, fontWeight: '900' },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 16 },
  play: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: Colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioBox: { flex: 1, gap: 8 },
  radioButton: {
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: 999,
    paddingVertical: 9,
    alignItems: 'center',
  },
  radioText: { color: Colors.text, fontWeight: '700' },
  section: { color: Colors.text, fontSize: 20, fontWeight: '800', paddingHorizontal: 16, marginTop: 8, marginBottom: 4 },
  more: { paddingHorizontal: 16, paddingVertical: 10 },
  moreText: { color: Colors.textSecondary, fontWeight: '700' },
  description: { color: Colors.textSecondary, fontSize: 14, lineHeight: 20, padding: 16, marginTop: 8, borderRadius: Radius.md },
  error: { color: Colors.danger, paddingHorizontal: 16 },
});
