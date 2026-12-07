// Classements : les albums les mieux notes par les potes (ou par toi), par decennie.
import { useQuery } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { MiniPlayer } from '@/components/mini-player';
import { openRecord, stars } from '@/components/rym';
import { Colors, Radius } from '@/constants/theme';
import { charts } from '@/lib/brain';

const DECADES = [2020, 2010, 2000, 1990, 1980, 1970, 1960, 1950];

export default function ChartsScreen() {
  const [who, setWho] = useState<'friends' | 'me'>('friends');
  const [decade, setDecade] = useState<number | null>(null);
  const q = useQuery({
    queryKey: ['brain', 'charts', who, decade],
    queryFn: () => charts({ who, decade: decade ?? undefined }),
  });

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <View style={styles.top}>
        <Pressable onPress={() => router.back()} hitSlop={12}>
          <SymbolView name="chevron.left" tintColor={Colors.text} size={22} />
        </Pressable>
        <Text style={styles.heading}>Classements</Text>
      </View>
      <View style={styles.segment}>
        {(['friends', 'me'] as const).map((w) => (
          <Pressable key={w} onPress={() => setWho(w)} style={[styles.option, who === w && styles.selected]}>
            <Text style={[styles.optionText, who === w && styles.selectedText]}>{w === 'friends' ? 'Les potes' : 'Mes notes'}</Text>
          </Pressable>
        ))}
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filters} style={styles.filterBar}>
        <Chip label="Toutes années" active={!decade} onPress={() => setDecade(null)} />
        {DECADES.map((d) => (
          <Chip key={d} label={`${String(d).slice(2)}s`} active={decade === d} onPress={() => setDecade(decade === d ? null : d)} />
        ))}
      </ScrollView>
      {q.isLoading ? (
        <ActivityIndicator style={styles.loading} color={Colors.textSecondary} />
      ) : (
        <FlatList
          data={q.data ?? []}
          keyExtractor={(a) => a.mbid}
          renderItem={({ item, index }) => (
            <Pressable style={({ pressed }) => [styles.row, pressed && styles.pressed]} onPress={() => openRecord(item.mbid)}>
              <Text style={styles.rank}>{index + 1}</Text>
              <Image source={item.cover} style={styles.cover} contentFit="cover" />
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
                <Text style={styles.average}>{item.average.toLocaleString('fr-FR')}</Text>
                <Text style={styles.votes}>{item.votes} note{item.votes > 1 ? 's' : ''}</Text>
              </View>
            </Pressable>
          )}
          ListEmptyComponent={
            <Text style={styles.empty}>
              Aucun album noté{decade ? ' pour cette décennie' : ''}. Ouvre une fiche album (Explorer) et donne ta note.
            </Text>
          }
        />
      )}
      <MiniPlayer />
    </SafeAreaView>
  );
}

function Chip({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={[styles.chip, active && styles.chipActive]}>
      <Text style={[styles.chipText, active && styles.chipTextActive]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Colors.background },
  top: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 16, paddingVertical: 8 },
  heading: { flex: 1, color: Colors.text, fontSize: 24, fontWeight: '800' },
  segment: { flexDirection: 'row', backgroundColor: Colors.surfaceHigh, borderRadius: 999, padding: 3, marginHorizontal: 16 },
  option: { flex: 1, paddingVertical: 8, borderRadius: 999, alignItems: 'center' },
  selected: { backgroundColor: Colors.text },
  optionText: { color: Colors.textSecondary, fontWeight: '600' },
  selectedText: { color: Colors.onAccent },
  filterBar: { flexGrow: 0 },
  filters: { paddingHorizontal: 16, gap: 8, paddingVertical: 12 },
  chip: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999, backgroundColor: Colors.surfaceHigh },
  chipActive: { backgroundColor: Colors.accent },
  chipText: { color: Colors.text, fontWeight: '600', fontSize: 13 },
  chipTextActive: { color: Colors.onAccent },
  loading: { marginTop: 40 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 10 },
  pressed: { backgroundColor: Colors.surface },
  rank: { color: Colors.textSecondary, width: 24, fontWeight: '800', fontVariant: ['tabular-nums'], textAlign: 'right' },
  cover: { width: 56, height: 56, borderRadius: Radius.sm, backgroundColor: Colors.surfaceHigh },
  texts: { flex: 1, minWidth: 0 },
  title: { color: Colors.text, fontSize: 15, fontWeight: '700' },
  subtitle: { color: Colors.textSecondary, fontSize: 13, marginTop: 1 },
  who: { color: Colors.accent, fontSize: 12, marginTop: 3 },
  score: { alignItems: 'flex-end' },
  average: { color: Colors.text, fontSize: 20, fontWeight: '900', fontVariant: ['tabular-nums'] },
  votes: { color: Colors.textSecondary, fontSize: 11 },
  empty: { color: Colors.textSecondary, textAlign: 'center', paddingHorizontal: 32, marginTop: 40, lineHeight: 20 },
});
