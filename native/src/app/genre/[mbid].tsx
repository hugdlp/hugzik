// Page genre : description, genres voisins, canon / plus profond, filtres de digger (decennie, pepites), artistes.
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { ArtistBubble } from '@/components/cards';
import { titleCase } from '@/components/explore-ui';
import { GenreChips, RecordTile } from '@/components/rym';
import { Shelf } from '@/components/shelf';
import { openRadio } from '@/components/discovery';
import { Chip, EmptyState, HeroHeader, Loading, PlayButton, Screen, TopBar, useChromeInset } from '@/components/ui';
import { Colors, Radius, Spacing, Type, tileColor } from '@/constants/theme';
import { genrePage, visitGenre, type AlbumRef } from '@/lib/brain';
import { useLibrary } from '@/lib/library';
import { openArtistByName } from '@/lib/navigation';

// « pepite » : un album que moins de 500 personnes ont ecoute sur ListenBrainz
const GEM_MAX_LISTENERS = 500;
const TILE = 150;

export default function GenreScreen() {
  const { mbid } = useLocalSearchParams<{ mbid: string }>();
  // premiere ouverture : le cerveau repond vite avec une page partielle (status building), on redemande
  const q = useQuery({
    queryKey: ['brain', 'genre', mbid],
    queryFn: () => genrePage(mbid),
    staleTime: 3600_000,
    refetchInterval: (query) => (query.state.data?.status === 'building' ? 2500 : false),
  });
  const [decade, setDecade] = useState<number | null>(null);
  const [gems, setGems] = useState(false);
  const [opening, setOpening] = useState<string | null>(null);
  const [more, setMore] = useState(false);
  const bottom = useChromeInset();
  const { user } = useLibrary();
  const g = q.data;
  const qc = useQueryClient();
  // genre ouvert : il sort du brouillard sur la carte
  useEffect(() => {
    if (mbid) void visitGenre(mbid).then(() => qc.invalidateQueries({ queryKey: ['brain', 'map-me'] }));
  }, [mbid, qc]);

  const decades = useMemo(() => {
    const all = [...(g?.albums ?? []), ...(g?.deeper ?? [])].map((a) => a.year).filter((y): y is number => !!y);
    return [...new Set(all.map((y) => Math.floor(y / 10) * 10))].sort();
  }, [g]);
  const keep = useMemo(
    () => (a: AlbumRef) =>
      (!decade || (!!a.year && a.year >= decade && a.year < decade + 10)) &&
      (!gems || (a.listeners ?? 0) < GEM_MAX_LISTENERS),
    [decade, gems],
  );
  const canon = useMemo(() => (g?.albums ?? []).filter(keep), [g, keep]);
  const deeper = useMemo(() => (g?.deeper ?? []).filter(keep), [g, keep]);

  if (!g) {
    return (
      <Screen>
        <TopBar title="Genre" />
        {q.isError ? (
          <EmptyState icon="exclamationmark.triangle" title="Genre indisponible" text={String(q.error.message)} />
        ) : (
          <View>
            <Loading />
            <Text style={styles.wait}>Première ouverture : on fouille Wikidata et MusicBrainz…</Text>
          </View>
        )}
      </Screen>
    );
  }

  const shelf = (title: string, subtitle: string, items: AlbumRef[]) => (
    <Shelf title={title} subtitle={subtitle}>
      {items.length ? (
        items.map((a) => <RecordTile key={a.mbid} album={a} width={TILE} showListeners />)
      ) : (
        <View style={styles.noneTile}>
          <Text style={styles.noneText}>Rien avec ces filtres.</Text>
        </View>
      )}
    </Shelf>
  );

  return (
    <Screen top={false}>
      <ScrollView contentContainerStyle={{ paddingBottom: bottom }}>
        <HeroHeader title={titleCase(g.name)} kicker="Genre" tint={tileColor(g.name)}>
          {g.description ? (
            <Pressable style={styles.flex} onPress={() => setMore(!more)} disabled={g.description.length < 140}>
              <Text style={styles.description} numberOfLines={more ? undefined : 3}>
                {g.description}
              </Text>
              {g.description.length >= 140 && <Text style={styles.more}>{more ? 'Moins' : 'Plus'}</Text>}
            </Pressable>
          ) : (
            <View style={styles.flex} />
          )}
          {user?.listenbrainz ? (
            <PlayButton label="Radio du genre" onPress={() => openRadio(`tag:(${g.name})`, g.name, 'Radio du genre')} />
          ) : null}
        </HeroHeader>
        {g.status === 'building' ? <Text style={styles.hint}>On complète la page (MusicBrainz, Wikidata)…</Text> : null}

        {(g.parents.length > 0 || g.children.length > 0) && (
          <View style={styles.family}>
            {g.parents.length > 0 && <GenreChips small label="Vient de" genres={g.parents} />}
            {g.children.length > 0 && <GenreChips small label="A donné" genres={g.children} />}
          </View>
        )}

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filters}
          style={styles.filterBar}
        >
          <Chip label="Pépites" icon="sparkles" active={gems} onPress={() => setGems(!gems)} />
          <Chip label="Toutes années" active={!decade} onPress={() => setDecade(null)} />
          {decades.map((d) => (
            <Chip
              key={d}
              label={`${String(d).slice(2)}s`}
              active={decade === d}
              onPress={() => setDecade(decade === d ? null : d)}
            />
          ))}
        </ScrollView>
        {gems ? <Text style={styles.hint}>Pépites : moins de {GEM_MAX_LISTENERS} auditeurs.</Text> : null}

        {shelf(`Le canon (${g.albums.length})`, 'Les albums qui comptent, classés par notoriété (Wikipédia)', canon)}
        {shelf(
          `Plus profond (${g.deeper.length})`,
          'Tagués dans MusicBrainz, hors canon, par nombre d’auditeurs',
          deeper,
        )}

        {g.artists.length > 0 && (
          <Shelf title="Artistes clés">
            {g.artists.map((n) => (
              <ArtistBubble
                key={n}
                name={n}
                loading={opening === n}
                onPress={async () => {
                  setOpening(n);
                  await openArtistByName(n);
                  setOpening(null);
                }}
              />
            ))}
          </Shelf>
        )}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  wait: {
    color: Colors.textSecondary,
    ...Type.caption,
    lineHeight: 19,
    textAlign: 'center',
    marginTop: Spacing.md,
    paddingHorizontal: Spacing.xxl,
  },
  description: { color: Colors.textSecondary, ...Type.caption, lineHeight: 19 },
  more: { color: Colors.text, ...Type.caption, fontWeight: '700', marginTop: Spacing.xs },
  family: { paddingHorizontal: Spacing.lg, gap: Spacing.sm, marginTop: Spacing.xs },
  filterBar: { flexGrow: 0, marginTop: Spacing.xl },
  filters: { paddingHorizontal: Spacing.lg, gap: Spacing.sm },
  hint: { color: Colors.textSecondary, ...Type.caption, paddingHorizontal: Spacing.lg, marginTop: Spacing.sm },
  noneTile: {
    width: TILE,
    height: TILE,
    borderRadius: Radius.md,
    backgroundColor: Colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    padding: Spacing.md,
  },
  noneText: { color: Colors.textSecondary, ...Type.caption, textAlign: 'center' },
});
