// Fiche album (MusicBrainz) : infos, genres, ecoute (album YouTube Music), note 1/2 a 5, notes des potes,
// et terriers expliques (membres, producteur, label, meme genre la meme annee).
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';

import { RecordArtistLink } from '@/components/record-artist-link';
import { RecordRatingCard } from '@/components/record-rating-card';
import { formatListeners, GenreChips, RecordTile } from '@/components/rym';
import { Shelf } from '@/components/shelf';
import {
  EmptyState,
  HeroHeader,
  IconButton,
  PlayButton,
  Screen,
  SectionHeader,
  TopBar,
  useChromeInset,
} from '@/components/ui';
import { Colors, Radius, Spacing, Type } from '@/constants/theme';
import { albumPage } from '@/lib/api';
import { rateRecord, recordPage, recordYoutubeAlbum, type RecordPage } from '@/lib/brain';
import { openArtistByName } from '@/lib/navigation';
import { usePlayer } from '@/lib/player';

const COVER = 232;

export default function RecordScreen() {
  const { mbid } = useLocalSearchParams<{ mbid: string }>();
  const queryClient = useQueryClient();
  const key = ['brain', 'record', mbid];
  const q = useQuery({ queryKey: key, queryFn: () => recordPage(mbid), staleTime: 3600_000 });
  const { playList } = usePlayer();
  const bottom = useChromeInset();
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
          <IconButton
            name="list.bullet"
            label="Voir les titres"
            size={22}
            color={Colors.textSecondary}
            onPress={openYoutube}
          />
          <View style={styles.flex} />
          <PlayButton label="Écouter l’album" loading={listen === 'busy'} onPress={() => void play()} />
        </HeroHeader>
        {listen === 'missing' && <Text style={[styles.hint, styles.left]}>Introuvable sur YouTube Music.</Text>}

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
        {r.holes.length === 0 && (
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
