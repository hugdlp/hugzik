// Chemin entre deux titres : on choisit l'arrivee (likes ou recents), le cerveau trace un enchainement par le son.
import { useQuery } from '@tanstack/react-query';
import { useLocalSearchParams } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useMemo, useState } from 'react';
import { FlatList, StyleSheet, Text, View } from 'react-native';

import { AnalysisWait, PlaceholderArt, SearchField } from '@/components/explore-ui';
import { TrackRow } from '@/components/track-row';
import { Chip, EmptyState, HeroHeader, ListPlayButton, Loading, Screen, useChromeInset } from '@/components/ui';
import { Colors, Spacing, Type } from '@/constants/theme';
import { cover, type Track } from '@/lib/api';
import { likedTracks, recentTracks, soundPath } from '@/lib/brain';
import { usePlayer } from '@/lib/player';

const DOT = 26;

/** Pastille d'etape et fil vertical qui relie le depart a l'arrivee. */
function Step({ n, first, last }: { n: number; first: boolean; last: boolean }) {
  return (
    <View style={styles.step}>
      <View style={[styles.wire, first && styles.wireFirst, last && styles.wireLast]} />
      <View style={[styles.dot, (first || last) && styles.dotEnd]}>
        {first ? (
          <SymbolView name="play.fill" tintColor={Colors.onAccent} size={10} />
        ) : last ? (
          <SymbolView name="flag.fill" tintColor={Colors.onAccent} size={11} />
        ) : (
          <Text style={styles.dotText}>{n}</Text>
        )}
      </View>
    </View>
  );
}

export default function PathScreen() {
  const { from, title } = useLocalSearchParams<{ from: string; title?: string }>();
  const { playList, current } = usePlayer();
  const bottom = useChromeInset();
  const [to, setTo] = useState<Track | null>(null);
  const [filter, setFilter] = useState('');

  const likes = useQuery({ queryKey: ['brain', 'likes'], queryFn: likedTracks });
  const recent = useQuery({ queryKey: ['brain', 'recent'], queryFn: recentTracks });
  const choices = useMemo(() => {
    const seen = new Set([from]);
    const all = [...(likes.data ?? []), ...(recent.data ?? [])].filter((t) => !seen.has(t.id) && seen.add(t.id));
    const f = filter.trim().toLowerCase();
    return f ? all.filter((t) => `${t.title} ${t.artist}`.toLowerCase().includes(f)) : all;
  }, [likes.data, recent.data, filter, from]);

  const path = useQuery({
    queryKey: ['brain', 'path', from, to?.id],
    queryFn: () => soundPath(from, to!.id),
    enabled: !!to,
    refetchInterval: (query) => (query.state.data?.status === 'pending' ? 5000 : false),
  });
  const p = path.data;

  // pochette du depart : le premier titre du chemin, sinon celui qui joue (on vient du lecteur)
  const start = p?.status === 'ready' ? p.tracks[0] : current?.id === from ? current : null;
  const image = start ? cover(start) : null;

  const hero = (
    <HeroHeader
      image={image}
      art={image ? undefined : <PlaceholderArt icon="point.topleft.down.to.point.bottomright.curvepath" />}
      kicker="Chemin"
      title={to ? `Vers ${to.title}` : 'Chemin vers…'}
      meta={`De ${title ?? 'ce titre'}${to ? '' : ' : choisis l’arrivée dans tes likes et tes écoutes'}`}
    >
      {to ? (
        <>
          <Chip label="Changer l’arrivée" icon="arrow.uturn.left" onPress={() => setTo(null)} />
          <View style={styles.flex} />
          {p?.status === 'ready' && (
            <ListPlayButton ids={p.tracks.map((t) => t.id)} onPlay={() => playList(p.tracks, 0)} />
          )}
        </>
      ) : null}
    </HeroHeader>
  );

  if (!to) {
    return (
      <Screen top={false}>
        <FlatList
          data={choices}
          keyExtractor={(t) => t.id}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          contentContainerStyle={{ paddingBottom: bottom }}
          ListHeaderComponent={
            <>
              {hero}
              <SearchField
                value={filter}
                onChangeText={setFilter}
                placeholder="Filtrer tes likes et tes écoutes"
                style={styles.search}
              />
            </>
          }
          renderItem={({ item }) => <TrackRow track={item} onPress={() => setTo(item)} />}
          ListEmptyComponent={
            likes.isLoading ? (
              <Loading />
            ) : (
              <EmptyState icon="heart" text="Like quelques titres pour choisir une arrivée." />
            )
          }
        />
      </Screen>
    );
  }

  return (
    <Screen top={false}>
      <FlatList
        data={p?.status === 'ready' ? p.tracks : []}
        keyExtractor={(t, i) => `${t.id}-${i}`}
        contentContainerStyle={{ paddingBottom: bottom }}
        ListHeaderComponent={
          <>
            {hero}
            {p?.status === 'ready' && (
              <Text style={styles.note}>
                {p.tracks.length} titres qui glissent d’un son à l’autre, choisis parmi {p.pool} titres analysés.
              </Text>
            )}
          </>
        }
        renderItem={({ item, index }) => (
          <View style={styles.stepRow}>
            <Step n={index + 1} first={index === 0} last={p?.status === 'ready' && index === p.tracks.length - 1} />
            <View style={styles.flex}>
              <TrackRow
                track={item}
                active={item.id === current?.id}
                onPress={() => p?.status === 'ready' && playList(p.tracks, index)}
              />
            </View>
          </View>
        )}
        ListEmptyComponent={
          !p ? (
            path.isError ? (
              <EmptyState icon="exclamationmark.triangle" title="Indisponible" text={String(path.error.message)} />
            ) : (
              <Loading />
            )
          ) : p.status === 'pending' ? (
            <AnalysisWait
              title="Le Pi trace le chemin"
              text="Il analyse le son du départ et de l’arrivée (une minute environ). La page se met à jour toute seule."
              counters={[
                { value: p.analyzed, label: 'analysés' },
                { value: p.pending, label: 'en attente' },
              ]}
            />
          ) : undefined
        }
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  search: { marginHorizontal: Spacing.lg, marginTop: Spacing.sm, marginBottom: Spacing.sm },
  note: {
    color: Colors.textSecondary,
    ...Type.caption,
    paddingHorizontal: Spacing.lg,
    paddingBottom: Spacing.sm,
  },
  stepRow: { flexDirection: 'row', alignItems: 'stretch', paddingLeft: Spacing.lg },
  step: { width: DOT, alignItems: 'center', justifyContent: 'center' },
  wire: { position: 'absolute', top: 0, bottom: 0, width: 2, backgroundColor: Colors.surfaceHigher },
  wireFirst: { top: '50%' },
  wireLast: { bottom: '50%' },
  dot: {
    width: DOT,
    height: DOT,
    borderRadius: DOT / 2,
    backgroundColor: Colors.surfaceHigh,
    borderWidth: 2,
    borderColor: Colors.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dotEnd: { backgroundColor: Colors.accent },
  dotText: { color: Colors.text, fontSize: Type.micro.fontSize, fontWeight: '800', fontVariant: ['tabular-nums'] },
});
