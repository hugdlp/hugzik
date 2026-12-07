// Carte de mix : mosaique des 4 premieres pochettes, titre et artistes, comme les Daily Mix.
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Colors, Radius } from '@/constants/theme';
import { cover } from '@/lib/api';
import type { Mix } from '@/lib/brain';

export function openMix(m: Mix) {
  router.push({ pathname: '/mix/[id]', params: { id: m.id, title: m.title } });
}

export function MixCard({ mix, size = 150 }: { mix: Mix; size?: number }) {
  const covers = mix.tracks
    .map(cover)
    .filter((c): c is string => !!c)
    .slice(0, 4);
  const half = size / 2;
  return (
    <Pressable onPress={() => openMix(mix)} style={{ width: size }}>
      <View style={[styles.mosaic, { width: size, height: size }]}>
        {covers.map((c, i) => (
          <Image key={i} source={c} style={{ width: half, height: half }} contentFit="cover" />
        ))}
        <View style={styles.badge}>
          <Text numberOfLines={2} style={styles.badgeText}>
            {mix.title}
          </Text>
        </View>
      </View>
      <Text numberOfLines={2} style={styles.subtitle}>
        {mix.subtitle}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  mosaic: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    borderRadius: Radius.md,
    overflow: 'hidden',
    backgroundColor: Colors.surfaceHigh,
  },
  badge: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    padding: 8,
    backgroundColor: '#000a',
  },
  badgeText: { color: Colors.text, fontWeight: '800', fontSize: 14 },
  subtitle: { color: Colors.textSecondary, fontSize: 12, marginTop: 6 },
});
