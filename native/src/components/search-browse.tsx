// « Parcourir tout » de l'onglet Rechercher : grille 2 colonnes de tuiles de genres colorees.
import { SymbolView } from 'expo-symbols';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { Colors, Radius, Spacing, tileColor, Type } from '@/constants/theme';

/** Genres de depart (ceux de l'onglet Explorer, plus quelques grands classiques). */
export const BROWSE_GENRES = [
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
  'indie rock',
  'disco',
  'techno',
  'soul',
  'reggae',
  'synth-pop',
] as const;

const TILE_HEIGHT = 96;

/** Capitale en tete (« trip hop » -> « Trip hop »), « idm » en majuscules. */
function label(genre: string): string {
  if (genre.length <= 3) return genre.toUpperCase();
  return genre.slice(0, 1).toUpperCase() + genre.slice(1);
}

export function GenreGrid({ onPick, loading }: { onPick: (genre: string) => void; loading?: string | null }) {
  const rows: string[][] = [];
  for (let i = 0; i < BROWSE_GENRES.length; i += 2) rows.push(BROWSE_GENRES.slice(i, i + 2));
  return (
    <View style={styles.grid}>
      {rows.map((row) => (
        <View key={row[0]} style={styles.row}>
          {row.map((g) => (
            <Pressable
              key={g}
              onPress={() => onPick(g)}
              accessibilityLabel={label(g)}
              style={({ pressed }) => [styles.tile, { backgroundColor: tileColor(g) }, pressed && styles.pressed]}
            >
              <Text numberOfLines={2} style={styles.title}>
                {label(g)}
              </Text>
              {/* note penchee dans le coin, a la place d'une pochette */}
              <View style={styles.deco}>
                <SymbolView name="music.note" tintColor={Colors.text} size={44} />
              </View>
              {loading === g && (
                <View style={styles.overlay}>
                  <ActivityIndicator color={Colors.text} />
                </View>
              )}
            </Pressable>
          ))}
          {row.length === 1 && <View style={styles.spacer} />}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  grid: { paddingHorizontal: Spacing.lg, gap: Spacing.md },
  row: { flexDirection: 'row', gap: Spacing.md },
  tile: {
    flex: 1,
    minWidth: 0,
    height: TILE_HEIGHT,
    padding: Spacing.md,
    borderRadius: Radius.md,
    overflow: 'hidden',
  },
  pressed: { opacity: 0.85, transform: [{ scale: 0.97 }] },
  spacer: { flex: 1 },
  title: { color: Colors.text, ...Type.headline, fontWeight: '800', paddingRight: Spacing.xl },
  deco: {
    position: 'absolute',
    right: -6,
    bottom: -8,
    opacity: 0.35,
    transform: [{ rotate: '25deg' }],
  },
  overlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: Colors.scrim,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
