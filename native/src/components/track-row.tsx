import { Image } from 'expo-image';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Colors, Radius } from '@/constants/theme';
import { artistLine, cover, formatTime, type Track } from '@/lib/api';

type Props = { track: Track; active?: boolean; onPress: () => void };

export function TrackRow({ track, active, onPress }: Props) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
      <Image source={cover(track)} style={styles.cover} contentFit="cover" transition={150} />
      <View style={styles.texts}>
        <Text numberOfLines={1} style={[styles.title, active && styles.active]}>
          {track.title}
        </Text>
        <Text numberOfLines={1} style={styles.subtitle}>
          {artistLine(track)}
          {track.album ? ` · ${track.album}` : ''}
        </Text>
      </View>
      {track.duration ? <Text style={styles.duration}>{formatTime(track.duration)}</Text> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 8 },
  pressed: { backgroundColor: Colors.surface },
  cover: { width: 48, height: 48, borderRadius: Radius.sm, backgroundColor: Colors.surfaceHigh },
  texts: { flex: 1, minWidth: 0 },
  title: { color: Colors.text, fontSize: 15, fontWeight: '600' },
  active: { color: Colors.accent },
  subtitle: { color: Colors.textSecondary, fontSize: 13, marginTop: 2 },
  duration: { color: Colors.textSecondary, fontSize: 12, fontVariant: ['tabular-nums'] },
});
