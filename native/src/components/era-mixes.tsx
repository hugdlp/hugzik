// Onglet Mix : mix par annee et par pays (ouverts comme une radio : `year:1987`, `country:FR`, voir brain/eras.py).
// Annees : une par decennie, qui change chaque semaine, plus l'annee en cours. Pays : ceux des genres que tu as
// explores sur la carte (les plus presents d'abord), sinon quelques pays riches en genres.
import { useQuery } from '@tanstack/react-query';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { openRadio } from '@/components/discovery';
import { NOW_YEAR } from '@/components/genre-map';
import { Shelf } from '@/components/shelf';
import { Colors, Radius, Spacing, tileColor, Type } from '@/constants/theme';
import { genreMap, mapExplored } from '@/lib/brain';
import { useLibrary } from '@/lib/library';

const SIZE = 140;
const DEFAULT_COUNTRIES = ['FR', 'US', 'GB', 'BR', 'JP', 'JM', 'NG', 'DE'];

const flag = (code: string) => String.fromCodePoint(...[...code].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65));

/** Une annee par decennie (1960 -> aujourd'hui), la meme toute la semaine. */
export function weekYears(now = new Date()): number[] {
  const week = Math.floor(now.getTime() / (7 * 24 * 3600_000));
  const out = [NOW_YEAR];
  for (let d = 2020; d >= 1960; d -= 10) {
    const pick = d + ((week * 7 + d * 13) % 10);
    if (pick < NOW_YEAR) out.push(pick);
  }
  return out;
}

function EraCard({ big, title, sub, onPress }: { big: string; title: string; sub: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [{ width: SIZE }, pressed && styles.pressed]}>
      <View style={[styles.art, { backgroundColor: tileColor(title) }]}>
        <Text style={styles.big} numberOfLines={1} adjustsFontSizeToFit>
          {big}
        </Text>
        <View style={styles.band}>
          <Text numberOfLines={1} style={styles.bandText}>
            {title}
          </Text>
        </View>
      </View>
      <Text numberOfLines={1} style={styles.title}>
        {title}
      </Text>
      <Text numberOfLines={2} style={styles.sub}>
        {sub}
      </Text>
    </Pressable>
  );
}

export function EraMixes() {
  const { user } = useLibrary();
  // memes cles que l'onglet Explorer : la carte est deja la (et gardee sur le telephone)
  const mapQ = useQuery({
    queryKey: ['brain', 'genre-map'],
    queryFn: genreMap,
    staleTime: 24 * 3600_000,
    enabled: !!user,
  });
  const meQ = useQuery({ queryKey: ['brain', 'map-me'], queryFn: mapExplored, staleTime: 5 * 60_000, enabled: !!user });

  const data = mapQ.data;
  const explored = new Set(meQ.data ?? []);
  const count = new Map<string, number>();
  for (const g of data?.genres ?? []) {
    if (!explored.has(g.m) || g.cc.length > 3) continue;
    for (const c of g.cc) count.set(c, (count.get(c) ?? 0) + 1);
  }
  const mine = [...count.entries()].sort((a, b) => b[1] - a[1]).map(([c]) => c);
  const countries = [...new Set([...mine, ...DEFAULT_COUNTRIES])].slice(0, 10);

  return (
    <View>
      <Shelf title="Mix par année" subtitle="Ce qui te plaît et un peu d’ailleurs, sorti cette année-là">
        {weekYears().map((y) => (
          <EraCard
            key={y}
            big={String(y)}
            title={`Mix ${y}`}
            sub={y === NOW_YEAR ? 'Les sorties de l’année' : `Les albums de ${y}`}
            onPress={() => openRadio(`year:${y}`, `Mix ${y}`, 'Mix de l’année')}
          />
        ))}
      </Shelf>
      <Shelf title="Mix par pays" subtitle="Les genres nés là-bas, ceux que tu connais d’abord">
        {countries.map((c) => {
          const name = data?.countries[c] ?? c;
          return (
            <EraCard
              key={c}
              big={flag(c)}
              title={`Mix ${name}`}
              sub={mine.includes(c) ? 'D’après tes genres' : 'À découvrir'}
              onPress={() => openRadio(`country:${c}`, name, `Mix ${flag(c)}`)}
            />
          );
        })}
      </Shelf>
    </View>
  );
}

const styles = StyleSheet.create({
  pressed: { opacity: 0.7, transform: [{ scale: 0.97 }] },
  art: {
    width: SIZE,
    height: SIZE,
    borderRadius: Radius.sm,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  big: { color: Colors.text, fontSize: 40, fontWeight: '900', paddingHorizontal: Spacing.sm },
  band: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: Spacing.sm,
    paddingVertical: 6,
    backgroundColor: 'rgba(0, 0, 0, 0.25)',
  },
  bandText: { color: Colors.text, ...Type.micro },
  title: { color: Colors.text, fontSize: 14, fontWeight: '700', marginTop: Spacing.sm },
  sub: { color: Colors.textSecondary, fontSize: 12, fontWeight: '500', lineHeight: 16, marginTop: 2 },
});
