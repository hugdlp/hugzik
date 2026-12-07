// Ligne de titre des listes (recherche, titres likes, albums, mixes). `index` : numero de piste au lieu de la pochette.
import { Image } from 'expo-image';
import { SymbolView } from 'expo-symbols';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Colors, Radius, Spacing, Type } from '@/constants/theme';
import { artistLine, cover, formatTime, type Track } from '@/lib/api';
import { usePlayer } from '@/lib/player';

type Props = {
  track: Track;
  active?: boolean;
  onPress: () => void;
  /** numero de piste (page album) : remplace la pochette */
  index?: number;
  /** cache l'album dans la ligne du bas (page album) */
  hideAlbum?: boolean;
  showDuration?: boolean;
};

export function TrackRow({ track, active, onPress, index, hideAlbum, showDuration }: Props) {
  const { status } = usePlayer();
  const playing = active && status.playing;
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
      {index != null ? (
        <View style={styles.number}>
          {playing ? (
            <SymbolView name="waveform" tintColor={Colors.accent} size={16} />
          ) : (
            <Text style={[styles.numberText, active && styles.active]}>{index}</Text>
          )}
        </View>
      ) : (
        <Image source={cover(track)} style={styles.cover} contentFit="cover" transition={150} />
      )}
      <View style={styles.texts}>
        <Text numberOfLines={1} style={[styles.title, active && styles.active]}>
          {track.title}
        </Text>
        <View style={styles.subRow}>
          {track.kind === 'video' && <Text style={styles.badge}>CLIP</Text>}
          <Text numberOfLines={1} style={styles.subtitle}>
            {artistLine(track)}
            {!hideAlbum && track.album ? ` · ${track.album}` : ''}
          </Text>
        </View>
      </View>
      {showDuration && track.duration ? <Text style={styles.duration}>{formatTime(track.duration)}</Text> : null}
      {playing && index == null ? <SymbolView name="waveform" tintColor={Colors.accent} size={16} /> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.sm,
  },
  pressed: { backgroundColor: Colors.surface },
  cover: { width: 52, height: 52, borderRadius: Radius.xs, backgroundColor: Colors.surfaceHigh },
  number: { width: 24, alignItems: 'center' },
  numberText: { color: Colors.textSecondary, ...Type.body, fontVariant: ['tabular-nums'] },
  texts: { flex: 1, minWidth: 0, gap: 3 },
  title: { color: Colors.text, ...Type.body, fontWeight: '600' },
  active: { color: Colors.accent },
  subRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  badge: {
    color: Colors.background,
    backgroundColor: Colors.textSecondary,
    fontSize: 9,
    fontWeight: '800',
    paddingHorizontal: 4,
    borderRadius: 2,
    overflow: 'hidden',
  },
  subtitle: { flexShrink: 1, color: Colors.textSecondary, ...Type.caption },
  duration: { color: Colors.textMuted, ...Type.caption, fontVariant: ['tabular-nums'] },
});
