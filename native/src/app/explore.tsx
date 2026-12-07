// Onglet Explorer : l'encyclopedie des genres (MusicBrainz + Wikidata) et les classements entre potes.
import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useMemo, useState } from 'react';
import { FlatList, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';

import { GenreTile, SearchField, TileGrid, titleCase } from '@/components/explore-ui';
import { EmptyState, Loading, Screen, SectionHeader, TabHeader, useChromeInset } from '@/components/ui';
import { Colors, Radius, Spacing, Type, tileColor } from '@/constants/theme';
import { genres, type GenreRef } from '@/lib/brain';

// pour commencer a creuser quand on ne sait pas quoi chercher
const STARTERS = [
  'shoegaze',
  'post-punk',
  'krautrock',
  'trip hop',
  'ambient',
  'jazz fusion',
  'bossa nova',
  'afrobeat',
  'french house',
  'post-rock',
  'neo-soul',
  'dream pop',
  'idm',
  'city pop',
  'boom bap',
  'chanson française',
];

const plain = (s: string) => s.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase();

const openGenre = (g: GenreRef) => router.push({ pathname: '/genre/[mbid]', params: { mbid: g.mbid } });

export default function ExploreScreen() {
  const q = useQuery({
    queryKey: ['brain', 'genres'],
    queryFn: genres,
    staleTime: 24 * 3600_000,
  });
  const [text, setText] = useState('');
  const search = plain(text.trim());
  const bottom = useChromeInset();
  const { width } = useWindowDimensions();
  const tile = (width - Spacing.lg * 2 - Spacing.md) / 2;

  const results = useMemo(() => {
    if (!q.data || search.length < 2) return [];
    const all = q.data.genres.filter((g) => plain(g.name).includes(search));
    // ceux qui commencent par la recherche d'abord
    return all.sort((a, b) => Number(!plain(a.name).startsWith(search)) - Number(!plain(b.name).startsWith(search)));
  }, [q.data, search]);

  const starters = useMemo(
    () => (q.data ? STARTERS.map((n) => q.data.genres.find((g) => g.name === n)).filter((g) => !!g) : []),
    [q.data],
  );

  return (
    <Screen>
      <TabHeader title="Explorer" />
      <SearchField
        value={text}
        onChangeText={setText}
        placeholder="Un genre : shoegaze, zouk, krautrock…"
        autoCapitalize="none"
        light
        style={styles.search}
      />
      {q.isLoading ? (
        <View>
          <Loading />
          <Text style={styles.hint}>Chargement des {2000}+ genres de MusicBrainz…</Text>
        </View>
      ) : q.isError ? (
        <EmptyState icon="exclamationmark.triangle" title="Genres indisponibles" text={String(q.error.message)} />
      ) : search.length >= 2 ? (
        <FlatList
          data={results}
          keyExtractor={(g) => g.mbid}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          contentContainerStyle={{ paddingBottom: bottom }}
          renderItem={({ item }) => (
            <Pressable style={({ pressed }) => [styles.row, pressed && styles.pressed]} onPress={() => openGenre(item)}>
              <View style={[styles.swatch, { backgroundColor: tileColor(item.name) }]}>
                <Text style={styles.swatchLetter}>{item.name.charAt(0).toUpperCase()}</Text>
              </View>
              <View style={styles.rowTexts}>
                <Text style={styles.rowText} numberOfLines={1}>
                  {titleCase(item.name)}
                </Text>
                <Text style={styles.rowSub}>Genre</Text>
              </View>
              <SymbolView name="chevron.right" tintColor={Colors.textMuted} size={14} />
            </Pressable>
          )}
          ListEmptyComponent={
            <EmptyState icon="magnifyingglass" title="Aucun genre de ce nom" text="Essaie une autre orthographe." />
          }
        />
      ) : (
        <ScrollView
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          contentContainerStyle={{ paddingBottom: bottom }}
        >
          <Pressable
            onPress={() => router.push('/charts')}
            style={({ pressed }) => [styles.charts, pressed && styles.chartsPressed]}
          >
            <View style={styles.chartsIcon}>
              <SymbolView name="trophy.fill" tintColor={Colors.accent} size={26} />
            </View>
            <View style={styles.rowTexts}>
              <Text style={styles.chartsTitle}>Classements</Text>
              <Text style={styles.chartsSub} numberOfLines={2}>
                Les albums les mieux notés par les potes, décennie par décennie
              </Text>
            </View>
            <SymbolView name="chevron.right" tintColor={Colors.onAccent} size={16} />
          </Pressable>

          {!!q.data?.mine.length && (
            <View style={styles.section}>
              <SectionHeader title="Tes genres" subtitle="D’après ce que tu écoutes" />
              <TileGrid>
                {q.data.mine.map((g) => (
                  <GenreTile key={g.mbid} name={g.name} width={tile} onPress={() => openGenre(g)} />
                ))}
              </TileGrid>
            </View>
          )}
          <View style={styles.section}>
            <SectionHeader title="Pour creuser" subtitle="Des portes d’entrée quand on ne sait pas quoi chercher" />
            <TileGrid>
              {starters.map((g) => (
                <GenreTile key={g.mbid} name={g.name} width={tile} onPress={() => openGenre(g)} />
              ))}
            </TileGrid>
          </View>
          <View style={styles.note}>
            <SymbolView name="info.circle" tintColor={Colors.textMuted} size={16} />
            <Text style={styles.noteText}>
              Chaque genre a son canon (les albums qui comptent, d’après Wikipédia), ses pépites et ses albums plus
              obscurs, avec le nombre d’auditeurs ListenBrainz. Note ce que tu écoutes : tes potes le verront.
            </Text>
          </View>
        </ScrollView>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  search: { marginHorizontal: Spacing.lg, marginBottom: Spacing.md },
  hint: {
    color: Colors.textSecondary,
    ...Type.caption,
    textAlign: 'center',
    marginTop: Spacing.md,
    paddingHorizontal: Spacing.xl,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.sm,
    minHeight: 60,
  },
  pressed: { backgroundColor: Colors.surface },
  swatch: { width: 44, height: 44, borderRadius: Radius.sm, alignItems: 'center', justifyContent: 'center' },
  swatchLetter: { color: Colors.text, ...Type.headline, fontWeight: '900' },
  rowTexts: { flex: 1, minWidth: 0, gap: 2 },
  rowText: { color: Colors.text, ...Type.body, fontWeight: '600' },
  rowSub: { color: Colors.textSecondary, ...Type.caption },
  charts: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    marginHorizontal: Spacing.lg,
    marginTop: Spacing.sm,
    padding: Spacing.lg,
    borderRadius: Radius.lg,
    backgroundColor: Colors.accent,
  },
  chartsPressed: { transform: [{ scale: 0.98 }], opacity: 0.9 },
  chartsIcon: {
    width: 52,
    height: 52,
    borderRadius: Radius.md,
    backgroundColor: Colors.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chartsTitle: { color: Colors.onAccent, ...Type.section },
  chartsSub: { color: Colors.onAccent, ...Type.caption, opacity: 0.8 },
  section: { marginTop: Spacing.xxl },
  note: {
    flexDirection: 'row',
    gap: Spacing.sm,
    marginTop: Spacing.xxl,
    marginHorizontal: Spacing.lg,
    padding: Spacing.lg,
    borderRadius: Radius.md,
    backgroundColor: Colors.surface,
  },
  noteText: { flex: 1, color: Colors.textSecondary, ...Type.caption, lineHeight: 19 },
});
