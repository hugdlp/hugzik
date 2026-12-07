// Page genre : description, genres voisins, canon / plus profond, filtres de digger (decennie, pepites), artistes.
import { useQuery } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ArtistBubble } from '@/components/cards';
import { MiniPlayer } from '@/components/mini-player';
import { GenreChips, RecordTile } from '@/components/rym';
import { Shelf } from '@/components/shelf';
import { Colors } from '@/constants/theme';
import { genrePage, type AlbumRef } from '@/lib/brain';
import { openArtistByName } from '@/lib/navigation';

// « pepite » : un album que moins de 500 personnes ont ecoute sur ListenBrainz
const GEM_MAX_LISTENERS = 500;

export default function GenreScreen() {
  const { mbid } = useLocalSearchParams<{ mbid: string }>();
  const q = useQuery({ queryKey: ['brain', 'genre', mbid], queryFn: () => genrePage(mbid), staleTime: 3600_000 });
  const { width } = useWindowDimensions();
  const [tab, setTab] = useState<'canon' | 'deeper'>('canon');
  const [decade, setDecade] = useState<number | null>(null);
  const [gems, setGems] = useState(false);
  const [opening, setOpening] = useState<string | null>(null);
  const g = q.data;

  const source = tab === 'canon' ? g?.albums : g?.deeper;
  const decades = useMemo(() => {
    const all = [...(g?.albums ?? []), ...(g?.deeper ?? [])].map((a) => a.year).filter((y): y is number => !!y);
    return [...new Set(all.map((y) => Math.floor(y / 10) * 10))].sort();
  }, [g]);
  const albums = useMemo(
    () =>
      (source ?? []).filter(
        (a: AlbumRef) =>
          (!decade || (a.year && a.year >= decade && a.year < decade + 10)) &&
          (!gems || (a.listeners ?? 0) < GEM_MAX_LISTENERS),
      ),
    [source, decade, gems],
  );
  const tile = (width - 16 * 2 - 14) / 2;

  const header = g && (
    <View>
      <Text style={styles.name}>{g.name}</Text>
      {g.description ? <Text style={styles.description}>{g.description}</Text> : null}
      {(g.parents.length > 0 || g.children.length > 0) && (
        <View style={styles.pad}>
          {g.parents.length > 0 && <Text style={styles.label}>Vient de</Text>}
          <GenreChips genres={g.parents} />
          {g.children.length > 0 && <Text style={styles.label}>A donné</Text>}
          <GenreChips genres={g.children} />
        </View>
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
      <View style={styles.tabs}>
        <Tab label={`Le canon (${g.albums.length})`} active={tab === 'canon'} onPress={() => setTab('canon')} />
        <Tab label={`Plus profond (${g.deeper.length})`} active={tab === 'deeper'} onPress={() => setTab('deeper')} />
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filters}>
        <Filter label="Pépites" active={gems} onPress={() => setGems(!gems)} icon="sparkles" />
        <Filter label="Toutes années" active={!decade} onPress={() => setDecade(null)} />
        {decades.map((d) => (
          <Filter key={d} label={`${String(d).slice(2)}s`} active={decade === d} onPress={() => setDecade(decade === d ? null : d)} />
        ))}
      </ScrollView>
      <Text style={styles.hint}>
        {tab === 'canon'
          ? 'Les albums qui comptent, classés par notoriété (Wikipédia).'
          : 'Les albums tagués dans MusicBrainz, hors canon, par nombre d’auditeurs.'}
        {gems ? ` Pépites : moins de ${GEM_MAX_LISTENERS} auditeurs.` : ''}
      </Text>
    </View>
  );

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <Pressable onPress={() => router.back()} hitSlop={12} style={styles.back}>
        <SymbolView name="chevron.left" tintColor={Colors.text} size={22} />
      </Pressable>
      {!g ? (
        q.isError ? (
          <Text style={[styles.hint, styles.pad]}>Genre indisponible : {String(q.error.message)}</Text>
        ) : (
          <View style={styles.center}>
            <ActivityIndicator color={Colors.textSecondary} />
            <Text style={styles.hint}>Première ouverture : on fouille Wikidata et MusicBrainz (jusqu’à une minute).</Text>
          </View>
        )
      ) : (
        <FlatList
          data={albums}
          keyExtractor={(a) => a.mbid}
          numColumns={2}
          columnWrapperStyle={styles.columns}
          contentContainerStyle={styles.list}
          ListHeaderComponent={header}
          renderItem={({ item }) => <RecordTile album={item} width={tile} showListeners />}
          ListEmptyComponent={<Text style={[styles.hint, styles.pad]}>Rien avec ces filtres.</Text>}
        />
      )}
      <MiniPlayer />
    </SafeAreaView>
  );
}

function Tab({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={[styles.tab, active && styles.tabActive]}>
      <Text style={[styles.tabText, active && styles.tabTextActive]}>{label}</Text>
    </Pressable>
  );
}

function Filter({ label, active, onPress, icon }: { label: string; active: boolean; onPress: () => void; icon?: 'sparkles' }) {
  return (
    <Pressable onPress={onPress} style={[styles.filter, active && styles.filterActive]}>
      {icon && <SymbolView name={icon} tintColor={active ? Colors.onAccent : Colors.text} size={14} />}
      <Text style={[styles.filterText, active && styles.filterTextActive]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Colors.background },
  back: { paddingHorizontal: 16, paddingVertical: 8, alignSelf: 'flex-start' },
  center: { marginTop: 60, alignItems: 'center', gap: 12, paddingHorizontal: 24 },
  name: { color: Colors.text, fontSize: 32, fontWeight: '900', paddingHorizontal: 16, textTransform: 'capitalize' },
  description: { color: Colors.textSecondary, fontSize: 15, paddingHorizontal: 16, marginTop: 4 },
  pad: { paddingHorizontal: 16 },
  label: { color: Colors.textSecondary, fontSize: 13, fontWeight: '700', marginTop: 14, marginBottom: 8 },
  tabs: { flexDirection: 'row', marginTop: 24, marginHorizontal: 16, gap: 8 },
  tab: { flex: 1, paddingVertical: 10, alignItems: 'center', borderBottomWidth: 2, borderColor: Colors.border },
  tabActive: { borderColor: Colors.accent },
  tabText: { color: Colors.textSecondary, fontWeight: '700' },
  tabTextActive: { color: Colors.text },
  filters: { paddingHorizontal: 16, gap: 8, paddingVertical: 12 },
  filter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: Colors.surfaceHigh,
  },
  filterActive: { backgroundColor: Colors.accent },
  filterText: { color: Colors.text, fontWeight: '600', fontSize: 13 },
  filterTextActive: { color: Colors.onAccent },
  hint: { color: Colors.textSecondary, fontSize: 13, lineHeight: 18, paddingHorizontal: 16, marginBottom: 12, textAlign: 'left' },
  list: { paddingBottom: 24 },
  columns: { paddingHorizontal: 16, gap: 14, marginBottom: 18 },
});
