// « Même son » : les titres les plus proches par le son (tempo, timbre, tonalite) parmi ceux deja analyses.
import { useQuery } from '@tanstack/react-query';
import { useLocalSearchParams } from 'expo-router';
import { FlatList, StyleSheet, Text, View } from 'react-native';

import { AnalysisWait, PlaceholderArt } from '@/components/explore-ui';
import { TrackRow } from '@/components/track-row';
import { EmptyState, HeroHeader, ListPlayButton, Loading, Screen, useChromeInset } from '@/components/ui';
import { Colors, Spacing, Type } from '@/constants/theme';
import { artistLine, cover } from '@/lib/api';
import { soundSimilar } from '@/lib/brain';
import { usePlayer } from '@/lib/player';

export default function SoundScreen() {
  const { id, title } = useLocalSearchParams<{ id: string; title?: string }>();
  const { playList, current } = usePlayer();
  const bottom = useChromeInset();
  const q = useQuery({
    queryKey: ['brain', 'sound', id],
    queryFn: () => soundSimilar(id),
    // le Pi analyse le titre en priorite : on redemande jusqu'a ce que ce soit pret
    refetchInterval: (query) => (query.state.data?.status === 'pending' ? 5000 : false),
  });
  const d = q.data;
  const list = d?.status === 'ready' ? [d.seed, ...d.tracks] : [];
  // titre de depart : celui renvoye par le serveur, sinon celui qui joue (on vient du lecteur)
  const seed = d?.status === 'ready' ? d.seed : current?.id === id ? current : null;
  const image = seed ? cover(seed) : null;

  const header = (
    <HeroHeader
      image={image}
      art={image ? undefined : <PlaceholderArt icon="waveform" />}
      kicker="Même son"
      title={seed?.title ?? title ?? 'Ce titre'}
      meta={seed ? artistLine(seed) : undefined}
    >
      <Text style={styles.actionsText} numberOfLines={2}>
        {d?.status === 'ready'
          ? `${d.tracks.length} titres proches par le tempo, le timbre et la tonalité`
          : 'Les titres qui sonnent pareil'}
      </Text>
      {list.length > 1 && <ListPlayButton ids={list.map((t) => t.id)} onPlay={() => playList(list, 0)} />}
    </HeroHeader>
  );

  return (
    <Screen top={false}>
      <FlatList
        data={d?.status === 'ready' ? d.tracks : []}
        keyExtractor={(t) => t.id}
        contentContainerStyle={{ paddingBottom: bottom }}
        ListHeaderComponent={header}
        renderItem={({ item, index }) => (
          <TrackRow track={item} active={item.id === current?.id} onPress={() => playList(list, index + 1)} />
        )}
        ListEmptyComponent={
          !d ? (
            q.isError ? (
              <EmptyState icon="exclamationmark.triangle" title="Indisponible" text={String(q.error.message)} />
            ) : (
              <Loading />
            )
          ) : d.status === 'pending' ? (
            <AnalysisWait
              title="Le Pi écoute ce titre"
              text="Il en analyse le son (une minute environ). La page se met à jour toute seule."
              counters={[
                { value: d.analyzed, label: 'analysés' },
                { value: d.pending, label: 'en attente' },
              ]}
            />
          ) : (
            <EmptyState icon="waveform" text="Aucun titre proche pour l’instant." />
          )
        }
        ListFooterComponent={
          d?.status === 'ready' ? (
            <View style={styles.note}>
              <Text style={styles.noteText}>
                Proches par le tempo, le timbre et la tonalité, parmi {d.pool} titres déjà analysés : plus vous écoutez,
                plus c’est fin.
              </Text>
            </View>
          ) : undefined
        }
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  actionsText: { flex: 1, color: Colors.textSecondary, ...Type.caption },
  note: { paddingHorizontal: Spacing.lg, paddingTop: Spacing.lg },
  noteText: { color: Colors.textMuted, ...Type.caption, lineHeight: 18 },
});
