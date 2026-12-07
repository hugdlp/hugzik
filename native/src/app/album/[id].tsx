// Page album : pochette, lien vers l'artiste, titres dans l'ordre.
import { useQuery } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { FlatList, StyleSheet, Text, View } from 'react-native';

import { RecordArtistLink } from '@/components/record-artist-link';
import { TrackRow } from '@/components/track-row';
import {
  EmptyState,
  HeroHeader,
  IconButton,
  ListPlayButton,
  Loading,
  Screen,
  TopBar,
  useChromeInset,
} from '@/components/ui';
import { Colors, Spacing, Type } from '@/constants/theme';
import { albumPage, type Track } from '@/lib/api';
import { usePlayer } from '@/lib/player';

function shuffled(list: Track[]): Track[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** `kind` vient de YouTube Music (« Album • 2019 ») : type et annee. */
function splitKind(kind: string): { type: string; year: string } {
  const year = kind.match(/\b(19|20)\d{2}\b/)?.[0] ?? '';
  const type = kind.split(/[•·]/)[0]?.trim() || 'Album';
  return { type, year };
}

export default function AlbumScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { playList, current } = usePlayer();
  const bottom = useChromeInset();
  const q = useQuery({ queryKey: ['album', id], queryFn: () => albumPage(id) });
  const al = q.data;

  if (!al) {
    return (
      <Screen>
        <TopBar />
        {q.isError ? (
          <EmptyState icon="exclamationmark.triangle" title="Album indisponible" text={String(q.error.message)} />
        ) : (
          <Loading />
        )}
      </Screen>
    );
  }

  const { type, year } = splitKind(al.kind);
  const count = `${al.tracks.length} titre${al.tracks.length > 1 ? 's' : ''}`;
  const meta = [al.artist, year, count].filter(Boolean).join(' · ');
  const footer = [year, al.info || count].filter(Boolean).join(' · ');
  const openArtist = () => {
    if (al.artistId) router.push({ pathname: '/artist/[id]', params: { id: al.artistId } });
  };

  return (
    <Screen top={false}>
      <FlatList
        data={al.tracks}
        keyExtractor={(t) => t.id}
        contentContainerStyle={{ paddingBottom: bottom }}
        ListHeaderComponent={
          <View style={styles.headerWrap}>
            <HeroHeader image={al.art || al.thumb} kicker={type} title={al.title} meta={meta}>
              {al.artistId ? <RecordArtistLink name={al.artist} onPress={openArtist} /> : null}
              {al.tracks.length > 1 && (
                <IconButton
                  name="shuffle"
                  label="Lecture aléatoire"
                  size={24}
                  color={Colors.textSecondary}
                  onPress={() => playList(shuffled(al.tracks), 0)}
                />
              )}
              <View style={styles.flex} />
              {al.tracks.length > 0 && (
                <ListPlayButton ids={al.tracks.map((t) => t.id)} onPlay={() => playList(al.tracks, 0)} />
              )}
            </HeroHeader>
          </View>
        }
        renderItem={({ item, index }) => (
          <TrackRow
            track={item}
            index={index + 1}
            hideAlbum
            showDuration
            active={item.id === current?.id}
            onPress={() => playList(al.tracks, index)}
          />
        )}
        ListEmptyComponent={<EmptyState icon="music.note.list" text="Aucun titre disponible pour cet album." />}
        ListFooterComponent={al.tracks.length > 0 ? <Text style={styles.footer}>{footer}</Text> : undefined}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  headerWrap: { marginBottom: Spacing.sm },
  footer: {
    color: Colors.textMuted,
    ...Type.caption,
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.xl,
  },
});
