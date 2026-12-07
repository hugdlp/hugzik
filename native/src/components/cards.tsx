// Cartes des carrousels : titre, album, artiste (rond).
import { Image } from 'expo-image';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { Colors, Radius } from '@/constants/theme';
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
    <Pressable onPress={onPress} style={styles.card}>
      <Image source={cover(track)} style={styles.square} contentFit="cover" transition={150} />
      <Text numberOfLines={1} style={[styles.title, active && styles.active]}>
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
    <Pressable onPress={onPress} style={styles.card}>
      <Image source={album.art || album.thumb} style={styles.square} contentFit="cover" transition={150} />
      <Text numberOfLines={1} style={styles.title}>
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
    <Pressable onPress={onPress} style={styles.bubble}>
      <View style={styles.round}>
        {image ? (
          <Image source={image} style={styles.roundImage} contentFit="cover" />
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

const SIZE = 140;
const ROUND = 88;

const styles = StyleSheet.create({
  card: { width: SIZE },
  square: { width: SIZE, height: SIZE, borderRadius: Radius.md, backgroundColor: Colors.surfaceHigh },
  title: { color: Colors.text, fontSize: 14, fontWeight: '600', marginTop: 8 },
  active: { color: Colors.accent },
  subtitle: { color: Colors.textSecondary, fontSize: 12, marginTop: 2 },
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
  initial: { color: Colors.text, fontSize: 32, fontWeight: '800' },
  overlay: { ...StyleSheet.absoluteFill, backgroundColor: '#0008', alignItems: 'center', justifyContent: 'center' },
  bubbleName: { color: Colors.text, fontSize: 13, fontWeight: '600', marginTop: 6, textAlign: 'center' },
});
