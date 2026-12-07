// Classements : les albums les mieux notes par les potes (ou par toi), par decennie.
import { useQuery } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { SymbolView } from 'expo-symbols';
import { useState } from 'react';
import { FlatList, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { openRecord, stars } from '@/components/rym';
import { Chip, EmptyState, Loading, Screen, TopBar, useChromeInset } from '@/components/ui';
import { Colors, Radius, Spacing, Type } from '@/constants/theme';
import { charts } from '@/lib/brain';

const DECADES = [2020, 2010, 2000, 1990, 1980, 1970, 1960, 1950];

export default function ChartsScreen() {
  const [who, setWho] = useState<'friends' | 'me'>('friends');
  const [decade, setDecade] = useState<number | null>(null);
  const bottom = useChromeInset();
  const q = useQuery({
    queryKey: ['brain', 'charts', who, decade],
    queryFn: () => charts({ who, decade: decade ?? undefined }),
  });

  return (
    <Screen>
      <TopBar title="Classements" />
      <View style={styles.segment}>
        {(['friends', 'me'] as const).map((w) => (
          <Pressable
            key={w}
            onPress={() => setWho(w)}
            style={({ pressed }) => [styles.option, who === w && styles.selected, pressed && styles.pressedFade]}
          >
            <SymbolView
              name={w === 'friends' ? 'person.2.fill' : 'star.fill'}
              tintColor={who === w ? Colors.background : Colors.textSecondary}
              size={14}
            />
            <Text style={[styles.optionText, who === w && styles.selectedText]}>
              {w === 'friends' ? 'Les potes' : 'Mes notes'}
            </Text>
          </Pressable>
        ))}
      </View>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.filters}
        style={styles.filterBar}
      >
        <Chip label="Toutes années" active={!decade} onPress={() => setDecade(null)} />
        {DECADES.map((d) => (
          <Chip
            key={d}
            label={`${String(d).slice(2)}s`}
            active={decade === d}
            onPress={() => setDecade(decade === d ? null : d)}
          />
        ))}
      </ScrollView>
      {q.isLoading ? (
        <Loading />
      ) : q.isError ? (
        <EmptyState icon="exclamationmark.triangle" title="Classement indisponible" text={String(q.error.message)} />
      ) : (
        <FlatList
          data={q.data ?? []}
          keyExtractor={(a) => a.mbid}
          contentContainerStyle={{ paddingBottom: bottom }}
          renderItem={({ item, index }) => (
            <Pressable
              style={({ pressed }) => [styles.row, pressed && styles.pressed]}
              onPress={() => openRecord(item.mbid)}
            >
              <Text style={[styles.rank, index < 3 && styles.rankTop]}>{index + 1}</Text>
              <Image source={item.cover} style={styles.cover} contentFit="cover" transition={150} />
              <View style={styles.texts}>
                <Text numberOfLines={1} style={styles.title}>
                  {item.title}
                </Text>
                <Text numberOfLines={1} style={styles.subtitle}>
                  {[item.artist, item.year].filter(Boolean).join(' · ')}
                </Text>
                <Text numberOfLines={1} style={styles.who}>
                  {item.ratings.map((r) => `${r.name} ${stars(r.rating)}`).join(' · ')}
                </Text>
              </View>
              <View style={styles.score}>
                <View style={styles.averageRow}>
                  <SymbolView name="star.fill" tintColor={Colors.accent} size={13} />
                  <Text style={styles.average}>{item.average.toLocaleString('fr-FR')}</Text>
                </View>
                <Text style={styles.votes}>
                  {item.votes} note{item.votes > 1 ? 's' : ''}
                </Text>
              </View>
            </Pressable>
          )}
          ListEmptyComponent={
            <EmptyState
              icon="trophy"
              title="Rien au classement"
              text={`Aucun album noté${decade ? ' pour cette décennie' : ''}. Ouvre une fiche album (Explorer) et donne ta note.`}
            />
          }
        />
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  segment: {
    flexDirection: 'row',
    backgroundColor: Colors.surfaceHigh,
    borderRadius: Radius.pill,
    padding: Spacing.xs,
    marginHorizontal: Spacing.lg,
    marginTop: Spacing.xs,
  },
  option: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 36,
    borderRadius: Radius.pill,
  },
  selected: { backgroundColor: Colors.text },
  pressedFade: { opacity: 0.7 },
  optionText: { color: Colors.textSecondary, ...Type.caption, fontWeight: '700' },
  selectedText: { color: Colors.background },
  filterBar: { flexGrow: 0 },
  filters: { paddingHorizontal: Spacing.lg, gap: Spacing.sm, paddingVertical: Spacing.md },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.sm,
  },
  pressed: { backgroundColor: Colors.surface },
  rank: {
    width: 36,
    color: Colors.textMuted,
    ...Type.title,
    fontWeight: '900',
    fontVariant: ['tabular-nums'],
    textAlign: 'center',
  },
  rankTop: { color: Colors.text },
  cover: { width: 56, height: 56, borderRadius: Radius.xs, backgroundColor: Colors.surfaceHigh },
  texts: { flex: 1, minWidth: 0, gap: 2 },
  title: { color: Colors.text, ...Type.body, fontWeight: '700' },
  subtitle: { color: Colors.textSecondary, ...Type.caption },
  who: { color: Colors.textMuted, fontSize: Type.micro.fontSize, fontWeight: '600' },
  score: { alignItems: 'flex-end', gap: 2 },
  averageRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.xs },
  average: { color: Colors.accent, ...Type.section, fontWeight: '900', fontVariant: ['tabular-nums'] },
  votes: { color: Colors.textSecondary, fontSize: Type.micro.fontSize },
});
