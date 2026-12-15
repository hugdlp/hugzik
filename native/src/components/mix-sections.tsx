// Rechercher, champ vide : tous les mix, en sections. Mix personnalises (onglets Connu / Melange / Inconnu, le meme
// reglage que les radios), mix par artiste, mix par genre. Memes cartes et meme cache que l'accueil.
import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { DiscoverySlider, useDiscoveryMode } from '@/components/discovery';
import { MixCard } from '@/components/mix-card';
import { Shelf } from '@/components/shelf';
import { SectionHeader } from '@/components/ui';
import { Colors, Spacing, Type } from '@/constants/theme';
import { daylist, home, type DiscoveryMode, type Mix, type MixFamily } from '@/lib/brain';

const FAMILY: Record<DiscoveryMode, MixFamily> = { easy: 'known', medium: 'mixed', hard: 'unknown' };
const FAMILY_TEXT: Record<MixFamily, string> = {
  known: 'Que des titres que tu connais',
  mixed: 'Tes artistes et du neuf, moitié-moitié',
  unknown: 'Que des artistes que tu n’écoutes pas',
};

function MixRow({ mixes }: { mixes: Mix[] }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
      {mixes.map((m) => (
        <MixCard key={m.id} mix={m} />
      ))}
    </ScrollView>
  );
}

export function MixSections() {
  const [mode] = useDiscoveryMode();
  const homeQ = useQuery({
    queryKey: ['brain', 'home'],
    queryFn: home,
    staleTime: 10 * 60_000,
    refetchInterval: (query) => (query.state.data?.status === 'building' ? 4000 : false),
  });
  const dayQ = useQuery({ queryKey: ['brain', 'daylist'], queryFn: daylist, staleTime: 15 * 60_000 });
  const h = homeQ.data;
  const family = FAMILY[mode];
  const personal = h?.personal?.[family] ?? [];
  const day = dayQ.data?.daylist;
  // Melange : la daylist et les Daily Mix (tes artistes + un peu de neuf) avec les mix personnalises
  const shown =
    family === 'mixed' ? [...(day?.tracks.length ? [day] : []), ...(h?.dailyMixes ?? []), ...personal] : personal;

  if (!h || h.status === 'building') {
    return (
      <View style={styles.wait}>
        <ActivityIndicator color={Colors.textSecondary} />
        <Text style={styles.hint}>On prépare tes mix…</Text>
      </View>
    );
  }

  return (
    <View>
      <View style={styles.head}>
        <SectionHeader title="Mix personnalisés" subtitle={FAMILY_TEXT[family]} />
      </View>
      <View style={styles.modes}>
        <DiscoverySlider />
      </View>
      {shown.length ? (
        <MixRow mixes={shown} />
      ) : (
        <Text style={[styles.hint, styles.pad]}>
          Pas encore assez d’écoutes pour ces mix : ils arrivent au fil de ce que tu écoutes.
        </Text>
      )}

      {!!h.artistMixes?.length && (
        <Shelf
          title="Mix par artiste"
          subtitle="Un artiste que tu écoutes et ceux qui lui ressemblent"
          action={
            <Pressable onPress={() => router.push('/taste')} hitSlop={8}>
              <Text style={styles.more}>Tes artistes</Text>
            </Pressable>
          }
        >
          {h.artistMixes.map((m) => (
            <MixCard key={m.id} mix={m} />
          ))}
        </Shelf>
      )}
      {!!h.genreMixes?.length && (
        <Shelf title="Mix par genre" subtitle="Les genres qui reviennent dans tes écoutes">
          {h.genreMixes.map((m) => (
            <MixCard key={m.id} mix={m} />
          ))}
        </Shelf>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  head: { marginTop: Spacing.md },
  modes: { paddingHorizontal: Spacing.lg, paddingTop: Spacing.sm },
  row: { paddingHorizontal: Spacing.lg, gap: Spacing.lg, paddingTop: Spacing.lg },
  wait: { alignItems: 'center', gap: Spacing.sm, marginTop: 56 },
  hint: { color: Colors.textSecondary, ...Type.caption, lineHeight: 19 },
  pad: { paddingHorizontal: Spacing.lg, marginTop: Spacing.md },
  more: { color: Colors.textSecondary, ...Type.caption, fontWeight: '700' },
});
