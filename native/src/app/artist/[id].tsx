// Page artiste : titres populaires, radio a curseur, albums, artistes similaires (YouTube Music + ListenBrainz).
import { useQuery } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ArtistAlbumCard, ArtistCircle } from '@/components/artist-cards';
import { DiscoverySlider, useRadio } from '@/components/discovery';
import { Shelf } from '@/components/shelf';
import { TrackRow } from '@/components/track-row';
import {
  BackButton,
  EmptyState,
  IconButton,
  ListPlayButton,
  Loading,
  Screen,
  SectionHeader,
  TopBar,
  useChromeInset,
} from '@/components/ui';
import { Colors, Gradients, Radius, Spacing, Type } from '@/constants/theme';
import { artistPage, type Track } from '@/lib/api';
import { artistPrompt, similarArtists } from '@/lib/brain';
import { useLibrary } from '@/lib/library';
import { openArtistByName } from '@/lib/navigation';
import { usePlayer } from '@/lib/player';

const norm = (s: string) => s.normalize('NFKD').replace(/[^\w]/g, '').toLowerCase();

/** Titres populaires affiches replies / deplies. */
const TOP_FOLDED = 5;
const TOP_UNFOLDED = 10;

function shuffled(list: Track[]): Track[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export default function ArtistScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { user } = useLibrary();
  const { playList, current } = usePlayer();
  const radio = useRadio();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const bottom = useChromeInset();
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
      <Screen>
        <TopBar />
        {page.isError ? (
          <EmptyState icon="exclamationmark.triangle" title="Artiste indisponible" text={String(page.error.message)} />
        ) : (
          <Loading />
        )}
      </Screen>
    );
  }

  const a = page.data;
  const tracks = a.tracks.slice(0, showAll ? TOP_UNFOLDED : TOP_FOLDED);
  // similaires : YouTube Music d'abord (avec photo), puis ceux de ListenBrainz qu'il n'a pas
  const yt = a.related ?? [];
  const known = new Set(yt.map((r) => norm(r.name)));
  const lb = (lbSimilar.data ?? []).filter((s) => !known.has(norm(s.name))).slice(0, 10);
  const openSimilar = async (n: string) => {
    setOpening(n);
    await openArtistByName(n);
    setOpening(null);
  };
  const openAlbum = (albumId: string) => router.push({ pathname: '/album/[id]', params: { id: albumId } });
  const radioBusy = !!radio.loading;

  return (
    <Screen top={false}>
      <ScrollView contentContainerStyle={{ paddingBottom: bottom }}>
        {/* en-tete plein bord : photo, degrade vers le noir, nom en tres grand */}
        <View style={[styles.header, { height: Math.round(height * 0.42) }]}>
          {a.banner ? (
            <Image source={a.banner} style={StyleSheet.absoluteFill} contentFit="cover" transition={200} />
          ) : (
            <View style={[StyleSheet.absoluteFill, styles.headerEmpty]} />
          )}
          <View style={[StyleSheet.absoluteFill, styles.headerFade]} />
          <View style={[styles.back, { top: insets.top + Spacing.xs }]}>
            <BackButton onImage />
          </View>
          <Text style={styles.name} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.6}>
            {a.name}
          </Text>
        </View>

        <View style={styles.actions}>
          {user && (
            <Pressable
              onPress={() => radio.start(artistPrompt(a.name))}
              disabled={radioBusy}
              accessibilityLabel={`Radio de ${a.name}`}
              style={({ pressed }) => [styles.radioButton, pressed && styles.pressed]}
            >
              {radioBusy ? (
                <ActivityIndicator color={Colors.text} />
              ) : (
                <>
                  <SymbolView name="dot.radiowaves.left.and.right" tintColor={Colors.text} size={16} />
                  <Text style={styles.radioText}>Radio</Text>
                </>
              )}
            </Pressable>
          )}
          {a.tracks.length > 1 && (
            <IconButton
              name="shuffle"
              label="Lecture aléatoire"
              size={24}
              color={Colors.textSecondary}
              onPress={() => playList(shuffled(a.tracks), 0)}
            />
          )}
          <View style={styles.flex} />
          {a.tracks.length > 0 && (
            <ListPlayButton ids={a.tracks.map((t) => t.id)} onPlay={() => playList(a.tracks, 0)} />
          )}
        </View>
        {user && (
          <View style={styles.slider}>
            <DiscoverySlider />
          </View>
        )}
        {radio.error && <Text style={styles.error}>{radio.error}</Text>}

        {a.tracks.length > 0 && (
          <View style={styles.section}>
            <SectionHeader title="Populaires" />
            {tracks.map((t, i) => (
              <TrackRow
                key={t.id}
                track={t}
                index={i + 1}
                showDuration
                active={t.id === current?.id}
                onPress={() => playList(a.tracks, i)}
              />
            ))}
            {a.tracks.length > TOP_FOLDED && (
              <Pressable
                onPress={() => setShowAll(!showAll)}
                style={({ pressed }) => [styles.more, pressed && styles.pressed]}
              >
                <Text style={styles.moreText}>{showAll ? 'Voir moins' : 'Voir plus'}</Text>
              </Pressable>
            )}
          </View>
        )}

        {a.albums.length > 0 && (
          <Shelf title="Albums">
            {a.albums.map((al) => (
              <ArtistAlbumCard key={al.id} album={al} onPress={() => openAlbum(al.id)} />
            ))}
          </Shelf>
        )}
        {a.singles.length > 0 && (
          <Shelf title="Singles et EP">
            {a.singles.map((al) => (
              <ArtistAlbumCard key={al.id} album={al} onPress={() => openAlbum(al.id)} />
            ))}
          </Shelf>
        )}
        {(yt.length > 0 || lb.length > 0) && (
          <Shelf title="Artistes similaires" subtitle="YouTube Music et ListenBrainz">
            {yt.map((r) => (
              <ArtistCircle
                key={r.id}
                name={r.name}
                image={r.thumb || r.art}
                onPress={() => router.push({ pathname: '/artist/[id]', params: { id: r.id } })}
              />
            ))}
            {lb.map((s) => (
              <ArtistCircle
                key={s.mbid}
                name={s.name}
                loading={opening === s.name}
                onPress={() => openSimilar(s.name)}
              />
            ))}
          </Shelf>
        )}
        {a.description ? (
          <View style={styles.section}>
            <SectionHeader title="À propos" />
            <View style={styles.about}>
              <Text style={styles.description}>{a.description}</Text>
            </View>
          </View>
        ) : null}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  pressed: { opacity: 0.6 },
  header: { justifyContent: 'flex-end', overflow: 'hidden', backgroundColor: Colors.surface },
  headerEmpty: { backgroundColor: Colors.surfaceHigh },
  headerFade: { experimental_backgroundImage: Gradients.fadeToBackground },
  back: { position: 'absolute', left: Spacing.md, zIndex: 2 },
  name: {
    color: Colors.text,
    ...Type.display,
    fontSize: 40,
    lineHeight: 44,
    paddingHorizontal: Spacing.lg,
    paddingBottom: Spacing.md,
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.lg,
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.sm,
  },
  radioButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.sm,
    minWidth: 96,
    height: 36,
    paddingHorizontal: Spacing.lg,
    borderRadius: Radius.pill,
    borderWidth: 1,
    borderColor: Colors.textMuted,
  },
  radioText: { color: Colors.text, ...Type.caption, fontWeight: '700' },
  slider: { paddingHorizontal: Spacing.lg, marginTop: Spacing.lg },
  section: { marginTop: Spacing.xxl },
  more: { alignSelf: 'flex-start', paddingHorizontal: Spacing.lg, paddingVertical: Spacing.md, minHeight: 44 },
  moreText: { color: Colors.textSecondary, ...Type.caption, fontWeight: '700' },
  about: {
    marginHorizontal: Spacing.lg,
    padding: Spacing.lg,
    borderRadius: Radius.md,
    backgroundColor: Colors.surface,
  },
  description: { color: Colors.textSecondary, ...Type.caption, fontSize: 14, lineHeight: 20 },
  error: { color: Colors.danger, ...Type.caption, paddingHorizontal: Spacing.lg, marginTop: Spacing.sm },
});
