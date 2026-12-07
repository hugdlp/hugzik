// Cartes des rayons : titre et album (pochette carree), artiste (photo ronde).
import { Image } from 'expo-image';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { Colors, Radius, Spacing, Type } from '@/constants/theme';
import { artistLine, cover, type AlbumCard, type Track } from '@/lib/api';

export function TrackCard({
  track,
  onPress,
  active,
  caption,
}: {
  track: Track;
  onPress: () => void;
  active?: boolean;
  /** ligne en plus sous l'artiste (« liké par Julie ») */
  caption?: string;
}) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.card, pressed && styles.pressed]}>
      <Image source={cover(track)} style={styles.square} contentFit="cover" transition={150} />
      <Text numberOfLines={2} style={[styles.title, active && styles.active]}>
        {track.title}
      </Text>
      <Text numberOfLines={1} style={styles.subtitle}>
        {artistLine(track)}
      </Text>
      {caption ? (
        <Text numberOfLines={1} style={styles.caption}>
          {caption}
        </Text>
      ) : null}
    </Pressable>
  );
}

export function AlbumTile({ album, onPress }: { album: AlbumCard; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.card, pressed && styles.pressed]}>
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

export function ArtistBubble({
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
    <Pressable onPress={onPress} style={({ pressed }) => [styles.bubble, pressed && styles.pressed]}>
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
    </Pressable>
  );
}

const SIZE = 150;
const ROUND = 120;

const styles = StyleSheet.create({
  card: { width: SIZE },
  pressed: { opacity: 0.7, transform: [{ scale: 0.97 }] },
  square: { width: SIZE, height: SIZE, borderRadius: Radius.sm, backgroundColor: Colors.surfaceHigh },
  title: { color: Colors.text, fontSize: 14, fontWeight: '700', lineHeight: 18, marginTop: Spacing.sm },
  active: { color: Colors.accent },
  subtitle: { color: Colors.textSecondary, fontSize: 12, fontWeight: '500', marginTop: 2 },
  caption: { color: Colors.accent, fontSize: 12, fontWeight: '600', marginTop: 2 },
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
  bubbleName: { color: Colors.text, ...Type.caption, fontWeight: '700', marginTop: Spacing.sm, textAlign: 'center' },
});
