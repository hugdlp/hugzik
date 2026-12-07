// Fiche album (MusicBrainz) : infos, genres, ecoute (album YouTube Music), note 1/2 a 5, notes des potes,
// et terriers expliques (membres, producteur, label, meme genre la meme annee).
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { useLocalSearchParams } from 'expo-router';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';

import { RecordArtistLink } from '@/components/record-artist-link';
import { RecordRatingCard } from '@/components/record-rating-card';
import { TrackRow } from '@/components/track-row';
import { formatListeners, GenreChips, RecordTile } from '@/components/rym';
import { Shelf } from '@/components/shelf';
import { EmptyState, HeroHeader, PlayButton, Screen, SectionHeader, TopBar, useChromeInset } from '@/components/ui';
import { Colors, Radius, Spacing, Type } from '@/constants/theme';
import { albumPage, prepareMany } from '@/lib/api';
import { rateRecord, recordPage, recordTracks, recordYoutubeAlbum, type RecordPage } from '@/lib/brain';
import { openArtistByName } from '@/lib/navigation';
import { usePlayer } from '@/lib/player';

const COVER = 232;

export default function RecordScreen() {
  const { mbid } = useLocalSearchParams<{ mbid: string }>();
  const queryClient = useQueryClient();
  const key = ['brain', 'record', mbid];
  // les « terriers » arrivent apres la fiche (status building) : on redemande tant qu'ils chauffent
  const q = useQuery({
    queryKey: key,
    queryFn: () => recordPage(mbid),
    staleTime: 3600_000,
    refetchInterval: (query) => (query.state.data?.status === 'building' ? 2500 : false),
  });
  const { playList, current } = usePlayer();
  const bottom = useChromeInset();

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

  // les titres de l'album (YouTube Music via le Pi), charges en meme temps que la fiche : affiches directement
  const yt = useQuery({
    queryKey: ['brain', 'record-tracks', mbid],
    queryFn: async () => {
      const id = await recordYoutubeAlbum(mbid);
      const page = id ? await albumPage(id) : null;
      // pas d'album entier sur YouTube Music (single avec feat., sortie toute fraiche) : titre par titre
      const list = page?.tracks.length ? page.tracks : await recordTracks(mbid);
      // le premier titre est pret cote serveur avant meme qu'on appuie sur « Ecouter »
      if (list.length)
        prepareMany(
          list.map((t) => t.id),
          1,
        );
      return { tracks: list };
    },
    staleTime: 3600_000,
  });
  const tracks = yt.data?.tracks ?? [];
  const play = (index = 0) => {
    if (tracks.length) playList(tracks, index);
  };

  const r = q.data;
  if (!r) {
    return (
      <Screen>
        <TopBar />
        {q.isError ? (
          <EmptyState icon="exclamationmark.triangle" title="Album indisponible" text={String(q.error.message)} />
        ) : (
          <View style={styles.center}>
            <ActivityIndicator color={Colors.textSecondary} />
            <Text style={styles.hint}>Première ouverture : MusicBrainz et Wikidata (jusqu’à une minute).</Text>
          </View>
        )}
      </Screen>
    );
  }

  const cover = r.cover.replace('front-250', 'front-500');
  const kicker = [r.type || 'Album', r.year].filter(Boolean).join(' · ');
  const meta = [r.artist, r.label, r.country, formatListeners(r.listeners)].filter(Boolean).join(' · ');

  return (
    <Screen top={false}>
      <ScrollView contentContainerStyle={{ paddingBottom: bottom }}>
        <HeroHeader
          image={cover}
          kicker={kicker}
          title={r.title}
          meta={meta}
          art={
            <View style={styles.cover}>
              <Text style={styles.coverFallback} numberOfLines={4}>
                {r.title}
              </Text>
              <Image source={cover} style={StyleSheet.absoluteFill} contentFit="cover" transition={200} />
            </View>
          }
        >
          <RecordArtistLink name={r.artist} onPress={() => void openArtistByName(r.artist)} />
          <View style={styles.flex} />
          <PlayButton label="Écouter l’album" loading={yt.isLoading} onPress={() => play()} />
        </HeroHeader>

        {yt.isLoading ? (
          <View style={styles.tracksWait}>
            <ActivityIndicator color={Colors.textSecondary} />
            <Text style={styles.hint}>On cherche l’album sur YouTube Music…</Text>
          </View>
        ) : tracks.length ? (
          <View>
            {tracks.map((t, i) => (
              <TrackRow
                key={t.id}
                track={t}
                index={i + 1}
                hideAlbum
                showDuration
                active={t.id === current?.id}
                onPress={() => play(i)}
              />
            ))}
          </View>
        ) : (
          <Text style={[styles.hint, styles.left]}>Introuvable sur YouTube Music.</Text>
        )}

        <View style={styles.section}>
          <RecordRatingCard
            myRating={r.myRating}
            average={r.average}
            friends={r.friends}
            onRate={(v) => rate.mutate(v)}
          />
        </View>

        {r.genres.length > 0 && (
          <View style={styles.section}>
            <SectionHeader title="Genres" />
            <View style={styles.pad}>
              <GenreChips genres={r.genres} />
            </View>
          </View>
        )}

        {r.holes.map((h) => (
          <Shelf key={h.title} title={h.title}>
            {h.items.map((a) => (
              <RecordTile key={a.mbid} album={a} />
            ))}
          </Shelf>
        ))}
        {r.status === 'building' && (
          <View style={[styles.tracksWait, styles.section]}>
            <ActivityIndicator color={Colors.textSecondary} />
            <Text style={styles.hint}>On creuse autour de l’album…</Text>
          </View>
        )}
        {r.holes.length === 0 && r.status !== 'building' && (
          <Text style={[styles.hint, styles.left, styles.section]}>
            Pas encore de terriers pour cet album (il n’est pas sur Wikidata) : creuse par ses genres.
          </Text>
        )}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  tracksWait: { alignItems: 'center', gap: Spacing.sm, paddingVertical: Spacing.xl },
  center: { marginTop: 56, alignItems: 'center', gap: Spacing.md, paddingHorizontal: Spacing.xl },
  cover: {
    width: COVER,
    height: COVER,
    borderRadius: Radius.sm,
    backgroundColor: Colors.surfaceHigh,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    padding: Spacing.lg,
  },
  coverFallback: {
    color: Colors.textSecondary,
    ...Type.headline,
    fontSize: 18,
    fontWeight: '800',
    textAlign: 'center',
  },
  section: { marginTop: Spacing.xxl },
  pad: { paddingHorizontal: Spacing.lg },
  hint: { color: Colors.textSecondary, ...Type.caption, fontSize: 14, textAlign: 'center', lineHeight: 20 },
  left: { textAlign: 'left', paddingHorizontal: Spacing.lg, marginTop: Spacing.md },
});
