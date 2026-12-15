// Carte de mix facon « Daily Mix » : mosaique des 4 premieres pochettes, bandeau de couleur du mix, nom gras dessous.
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Colors, Radius, Spacing, tileColor, Type } from '@/constants/theme';
import { cover } from '@/lib/api';
import type { Mix } from '@/lib/brain';

/** image provisoire d'un mix qui n'a encore ni pochette ni photo (a remplacer, meme nom, carre) */
export const MIX_PLACEHOLDER = require('../../assets/images/mix-placeholder.png');

export function openMix(m: Mix) {
  router.push({ pathname: '/mix/[id]', params: { id: m.id, title: m.title } });
}

/** Pochettes distinctes d'un mix (4 max), pour les mosaiques. */
export function mixCovers(mix: Mix, max = 4): string[] {
  const seen = new Set<string>();
  // mix de l'accueil pas encore ouvert : les photos de ses artistes
  if (!mix.tracks.length) return (mix.image ? [mix.image] : (mix.covers ?? [])).slice(0, max);
  for (const t of mix.tracks) {
    const c = cover(t);
    if (c && !seen.has(c)) seen.add(c);
    if (seen.size >= max) break;
  }
  return [...seen];
}

/** Mosaique 2x2 (ou une seule pochette s'il y en a moins de 4). */
export function MixMosaic({ mix, size, radius = 0 }: { mix: Mix; size: number; radius?: number }) {
  const covers = mixCovers(mix);
  const half = size / 2;
  return (
    <View style={[styles.mosaic, { width: size, height: size, borderRadius: radius }]}>
      {covers.length >= 4 ? (
        covers.map((c, i) => <Image key={i} source={c} style={{ width: half, height: half }} contentFit="cover" />)
      ) : covers.length ? (
        <Image source={covers[0]} style={{ width: size, height: size }} contentFit="cover" />
      ) : (
        <Image source={MIX_PLACEHOLDER} style={{ width: size, height: size }} contentFit="cover" />
      )}
    </View>
  );
}

export function MixCard({ mix, size = 160 }: { mix: Mix; size?: number }) {
  const color = tileColor(mix.title);
  return (
    <Pressable onPress={() => openMix(mix)} style={({ pressed }) => [{ width: size }, pressed && styles.pressed]}>
      <View style={styles.art}>
        <MixMosaic mix={mix} size={size} />
        {/* bandeau de couleur du mix, avec son nom, comme les Daily Mix */}
        <View style={[styles.band, { backgroundColor: color }]}>
          <Text numberOfLines={1} style={styles.bandText}>
            {mix.title}
          </Text>
        </View>
      </View>
      <Text numberOfLines={1} style={styles.title}>
        {mix.title}
      </Text>
      <Text numberOfLines={2} style={styles.subtitle}>
        {mix.subtitle}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  pressed: { opacity: 0.7, transform: [{ scale: 0.97 }] },
  art: { borderRadius: Radius.sm, overflow: 'hidden', backgroundColor: Colors.surfaceHigh },
  mosaic: { flexDirection: 'row', flexWrap: 'wrap', overflow: 'hidden', backgroundColor: Colors.surfaceHigh },
  band: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: Spacing.sm,
    paddingVertical: 6,
  },
  bandText: { color: Colors.text, ...Type.micro },
  title: { color: Colors.text, fontSize: 14, fontWeight: '700', marginTop: Spacing.sm },
  subtitle: { color: Colors.textSecondary, fontSize: 12, fontWeight: '500', lineHeight: 16, marginTop: 2 },
});
