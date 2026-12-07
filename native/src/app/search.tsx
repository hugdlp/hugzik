// Onglet Rechercher : champ blanc fixe en haut ; vide = « Parcourir tout » (genres), sinon titres et artistes.
import { useQuery } from '@tanstack/react-query';
import { SymbolView } from 'expo-symbols';
import { useEffect, useState } from 'react';
import { FlatList, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';

import { GenreGrid } from '@/components/search-browse';
import { ArtistShelf, BestResult } from '@/components/search-results';
import { router } from 'expo-router';
import { TrackRow } from '@/components/track-row';
import { EmptyState, Loading, Screen, SectionHeader, TabHeader, useChromeInset } from '@/components/ui';
import { Colors, Radius, Spacing, Type } from '@/constants/theme';
import { searchArtists, searchTracks, type Track } from '@/lib/api';
import { genres } from '@/lib/brain';
import { useLibrary } from '@/lib/library';
import { usePlayer } from '@/lib/player';

function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setV(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return v;
}

const FIELD = 48;

export default function SearchScreen() {
  const [text, setText] = useState('');
  const q = useDebounced(text.trim(), 350);
  const { playList, current } = usePlayer();
  const { user } = useLibrary();
  const bottom = useChromeInset();

  const search = useQuery({
    queryKey: ['search', q],
    queryFn: ({ signal }) => searchTracks(q, signal),
    enabled: q.length >= 2,
  });
  const artists = useQuery({
    queryKey: ['search-artists', q],
    queryFn: () => searchArtists(q),
    enabled: q.length >= 2,
  });

  // un titre de la recherche lance ce titre puis sa radio (pas le reste des resultats)
  const play = (t: Track) => playList([t], 0);

  // genres MusicBrainz (meme cache que l'onglet Explorer) : une tuile ouvre la page du genre
  const allGenres = useQuery({
    queryKey: ['brain', 'genres'],
    queryFn: genres,
    staleTime: 24 * 3600_000,
    enabled: !!user,
  });
  const pickGenre = async (genre: string) => {
    // « neo-soul » / « neo soul » : MusicBrainz n'ecrit pas toujours les tirets comme nos tuiles
    const flat = (n: string) => n.toLowerCase().replace(/[\s-]+/g, '');
    // liste pas encore arrivee : on l'attend plutot que de lancer une recherche de texte
    const list = allGenres.data ?? (user ? (await allGenres.refetch()).data : undefined);
    const g = list?.genres.find((x) => flat(x.name) === flat(genre));
    if (g) router.push({ pathname: '/genre/[mbid]', params: { mbid: g.mbid } });
    else setText(genre);
  };

  const artistList = (artists.data ?? []).slice(0, 8);
  const best = artistList[0];
  const tracks = search.data ?? [];

  const body =
    q.length < 2 ? (
      <ScrollView
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={{ paddingBottom: bottom }}
      >
        <View style={styles.browseHead}>
          <SectionHeader title="Parcourir tout" />
        </View>
        <GenreGrid onPick={(g) => void pickGenre(g)} />
      </ScrollView>
    ) : search.isFetching && !search.data ? (
      <Loading />
    ) : search.isError ? (
      <EmptyState icon="exclamationmark.triangle" title="Recherche impossible" text={String(search.error.message)} />
    ) : (
      <FlatList
        data={tracks}
        keyExtractor={(t) => t.id}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={{ paddingBottom: bottom }}
        ListHeaderComponent={
          tracks.length || best ? (
            <View>
              <BestResult artist={best} track={best ? undefined : tracks[0]} onPlay={play} />
              <ArtistShelf artists={artistList.slice(1)} />
              {tracks.length ? (
                <View style={styles.tracksHead}>
                  <SectionHeader title="Titres" />
                </View>
              ) : null}
            </View>
          ) : undefined
        }
        renderItem={({ item }) => (
          <TrackRow track={item} active={item.id === current?.id} showDuration onPress={() => play(item)} />
        )}
        ListEmptyComponent={
          best ? undefined : (
            <EmptyState icon="magnifyingglass" title="Aucun résultat" text={`Rien trouvé pour « ${q} ».`} />
          )
        }
      />
    );

  return (
    <Screen>
      <TabHeader title="Rechercher" />
      <View style={styles.fieldWrap}>
        <View style={styles.field}>
          <SymbolView name="magnifyingglass" tintColor={Colors.background} size={20} />
          <TextInput
            value={text}
            onChangeText={setText}
            placeholder="Que veux-tu écouter ?"
            placeholderTextColor={Colors.textMuted}
            style={styles.input}
            returnKeyType="search"
            autoCorrect={false}
            selectionColor={Colors.accent}
          />
          {text ? (
            <Pressable onPress={() => setText('')} hitSlop={12} accessibilityLabel="Effacer">
              <SymbolView name="xmark.circle.fill" tintColor={Colors.textMuted} size={18} />
            </Pressable>
          ) : null}
        </View>
      </View>
      <View style={styles.body}>{body}</View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  fieldWrap: { paddingHorizontal: Spacing.lg, paddingBottom: Spacing.md },
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    height: FIELD,
    paddingHorizontal: Spacing.md,
    borderRadius: Radius.sm,
    backgroundColor: Colors.text,
  },
  input: { flex: 1, height: FIELD, color: Colors.background, ...Type.body, fontWeight: '600' },
  body: { flex: 1 },
  browseHead: { marginTop: Spacing.md },
  tracksHead: { marginTop: Spacing.xxl, marginBottom: -Spacing.sm },
});
