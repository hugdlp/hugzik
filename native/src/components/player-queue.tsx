// Panneau « File d'attente » du lecteur : titre en cours surligne, puis « À suivre » ; toucher = y sauter.
import { FlatList, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { TrackRow } from '@/components/track-row';
import { IconButton } from '@/components/ui';
import { Colors, Radius, Spacing, Type } from '@/constants/theme';
import type { Track } from '@/lib/api';
import { usePlayer } from '@/lib/player';

type Item = { kind: 'title'; label: string } | { kind: 'track'; track: Track; index: number } | { kind: 'hint' };

export function PlayerQueue({ onClose }: { onClose: () => void }) {
  const { queue, status, current, toggle, skipTo } = usePlayer();
  const insets = useSafeAreaInsets();
  const at = status.currentIndex;
  const upcoming = queue.slice(at + 1);

  const items: Item[] = [
    ...(current
      ? [{ kind: 'title', label: 'En cours' } as const, { kind: 'track', track: current, index: at } as const]
      : []),
    { kind: 'title', label: 'À suivre' },
    ...(upcoming.length
      ? upcoming.map((track, i): Item => ({ kind: 'track', track, index: at + 1 + i }))
      : [{ kind: 'hint' } as const]),
  ];

  return (
    <View style={[styles.panel, { paddingTop: insets.top + Spacing.sm }]}>
      <View style={styles.head}>
        <Text style={styles.heading}>File d’attente</Text>
        <IconButton name="xmark" label="Fermer la file d’attente" onPress={onClose} style={styles.close} />
      </View>
      <FlatList
        data={items}
        keyExtractor={(it, i) => (it.kind === 'track' ? `${it.track.id}-${it.index}` : `${it.kind}-${i}`)}
        contentContainerStyle={{ paddingBottom: insets.bottom + Spacing.xl }}
        renderItem={({ item }) =>
          item.kind === 'title' ? (
            <Text style={styles.section}>{item.label}</Text>
          ) : item.kind === 'hint' ? (
            <Text style={styles.hint}>La radio du titre prendra le relais.</Text>
          ) : (
            <TrackRow
              track={item.track}
              active={item.index === at}
              // le titre en cours : lecture / pause ; un autre : on y saute
              onPress={() => (item.index === at ? toggle() : skipTo(item.index))}
            />
          )
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { ...StyleSheet.absoluteFill, backgroundColor: Colors.background, zIndex: 10 },
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.lg,
    paddingBottom: Spacing.sm,
  },
  heading: { flex: 1, color: Colors.text, ...Type.title },
  close: { width: 44, height: 44, borderRadius: Radius.pill, backgroundColor: Colors.surfaceHigh },
  section: {
    color: Colors.text,
    ...Type.headline,
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.lg,
    paddingBottom: Spacing.xs,
  },
  hint: { color: Colors.textSecondary, ...Type.caption, paddingHorizontal: Spacing.lg, paddingVertical: Spacing.sm },
});
