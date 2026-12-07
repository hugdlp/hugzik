// Cartes des rayons de la page artiste : albums / singles (carres) et artistes similaires (ronds).
import { Image } from 'expo-image';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { Colors, Radius, Spacing, Type } from '@/constants/theme';
import type { AlbumCard } from '@/lib/api';

const SQUARE = 150;
const ROUND = 120;

/** Pochette carree, titre sur 2 lignes, annee en sous-titre. */
export function ArtistAlbumCard({ album, onPress }: { album: AlbumCard; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityLabel={album.title}
      style={({ pressed }) => [styles.card, pressed && styles.pressed]}
    >
      <Image source={album.art || album.thumb} style={styles.square} contentFit="cover" transition={150} />
      <Text numberOfLines={2} style={styles.title}>
        {album.title}
      </Text>
      <Text numberOfLines={1} style={styles.subtitle}>
        {album.year || album.artist}
      </Text>
    </Pressable>
  );
}

/** Photo ronde (ou initiale) et nom centre. `loading` : recherche de l'artiste en cours. */
export function ArtistCircle({
  name,
  image,
  onPress,
  loading,
}: {
  name: string;
  image?: string;
  onPress: () => void;
  loading?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityLabel={name}
      style={({ pressed }) => [styles.bubble, pressed && styles.pressed]}
    >
      <View style={styles.round}>
        {image ? (
          <Image source={image} style={styles.roundImage} contentFit="cover" transition={150} />
        ) : (
          <Text style={styles.initial}>{name.slice(0, 1).toUpperCase()}</Text>
        )}
        {loading && (
          <View style={styles.overlay}>
            <ActivityIndicator color={Colors.text} />
          </View>
        )}
      </View>
      <Text numberOfLines={2} style={styles.bubbleName}>
        {name}
      </Text>
      <Text style={styles.bubbleKind}>Artiste</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { width: SQUARE },
  pressed: { opacity: 0.7, transform: [{ scale: 0.97 }] },
  square: { width: SQUARE, height: SQUARE, borderRadius: Radius.sm, backgroundColor: Colors.surfaceHigh },
  title: { color: Colors.text, ...Type.caption, fontSize: 14, fontWeight: '700', marginTop: Spacing.sm },
  subtitle: { color: Colors.textSecondary, ...Type.caption, marginTop: 2 },
  bubble: { width: ROUND, alignItems: 'center' },
  round: {
    width: ROUND,
    height: ROUND,
    borderRadius: ROUND / 2,
    backgroundColor: Colors.surfaceHigh,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  roundImage: { width: ROUND, height: ROUND },
  initial: { color: Colors.text, ...Type.display },
  overlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: Colors.scrim,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bubbleName: {
    color: Colors.text,
    ...Type.caption,
    fontSize: 14,
    fontWeight: '700',
    marginTop: Spacing.sm,
    textAlign: 'center',
  },
  bubbleKind: { color: Colors.textSecondary, ...Type.caption, fontSize: 12, marginTop: 2 },
});
