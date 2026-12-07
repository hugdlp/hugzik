// Vignettes de la bibliotheque et des listes de titres : titres likes (degrade + coeur), icone sur tuile, mosaique de mix.
import { Image } from 'expo-image';
import { SymbolView, type SymbolViewProps } from 'expo-symbols';
import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Colors, Radius, TilePalette, tileColor } from '@/constants/theme';
import { cover } from '@/lib/api';
import type { Mix } from '@/lib/brain';

type SymbolName = SymbolViewProps['name'];

/** Degrade des titres likes : accent hugzik vers le violet de la palette. */
export const likedGradient = `linear-gradient(135deg, ${Colors.accent} 0%, ${TilePalette[2]} 100%)`;

/** Ombre portee des grandes vignettes : sur une vue exterieure, l'interieure coupe les coins (overflow hidden). */
function Lift({ hero, radius, children }: { hero?: boolean; radius: number; children: ReactNode }) {
  if (!hero) return children;
  return <View style={[styles.shadow, { borderRadius: radius }]}>{children}</View>;
}

/** Tuile carree des titres likes. `hero` : grande taille avec ombre (en-tete de page). */
export function LikedArt({ size = 64, hero }: { size?: number; hero?: boolean }) {
  return (
    <Lift hero={hero} radius={Radius.sm}>
      <View style={[styles.tile, { width: size, height: size, experimental_backgroundImage: likedGradient }]}>
        <SymbolView name="heart.fill" tintColor={Colors.text} size={size * 0.38} />
      </View>
    </Lift>
  );
}

/** Tuile carree avec une icone (recents, potes, classements...). */
export function IconArt({
  icon,
  size = 64,
  color = Colors.surfaceHigh,
  round,
  hero,
}: {
  icon: SymbolName;
  size?: number;
  color?: string;
  round?: boolean;
  hero?: boolean;
}) {
  const radius = round ? size / 2 : Radius.sm;
  return (
    <Lift hero={hero} radius={radius}>
      <View style={[styles.tile, { width: size, height: size, backgroundColor: color, borderRadius: radius }]}>
        <SymbolView name={icon} tintColor={Colors.text} size={size * 0.38} />
      </View>
    </Lift>
  );
}

/** Pastille ronde avec l'initiale (artiste connu seulement par son nom, avatar). */
export function InitialArt({ name, size = 64 }: { name: string; size?: number }) {
  return (
    <View
      style={[styles.tile, { width: size, height: size, borderRadius: size / 2, backgroundColor: tileColor(name) }]}
    >
      <Text style={[styles.initial, { fontSize: size * 0.42 }]}>{name.trim().charAt(0).toUpperCase() || '?'}</Text>
    </View>
  );
}

/** Mosaique des 4 premieres pochettes d'un mix, ou sa couleur s'il en manque. */
export function MixArt({ mix, size = 64, hero }: { mix: Mix; size?: number; hero?: boolean }) {
  const fromTracks = mix.tracks.map(cover).filter((c): c is string => !!c);
  // mix de l'accueil : la photo de l'artiste en tete, comme les pochettes de Spotify
  const covers = mix.image ? [mix.image] : fromTracks.slice(0, 4);
  const half = size / 2;
  return (
    <Lift hero={hero} radius={Radius.sm}>
      <View style={[styles.tile, styles.mosaic, { width: size, height: size, backgroundColor: tileColor(mix.id) }]}>
        {covers.length >= 4 ? (
          covers.map((c, i) => <Image key={i} source={c} style={{ width: half, height: half }} contentFit="cover" />)
        ) : covers.length > 0 ? (
          <Image source={covers[0]} style={{ width: size, height: size }} contentFit="cover" />
        ) : (
          <SymbolView name="music.note.list" tintColor={Colors.text} size={size * 0.38} />
        )}
      </View>
    </Lift>
  );
}

const styles = StyleSheet.create({
  tile: { borderRadius: Radius.sm, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  mosaic: { flexDirection: 'row', flexWrap: 'wrap' },
  shadow: {
    shadowColor: '#000',
    shadowOpacity: 0.5,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 12 },
  },
  initial: { color: Colors.text, fontWeight: '800' },
});
