// Mini lecteur flottant, pose au-dessus de la barre d'onglets (rendu par BottomChrome, pas par les ecrans).
// Fond : la pochette floutee sous un voile, pour que la carte prenne la couleur du titre en cours.
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { LikeButton } from '@/components/like-button';
import { Chrome, Colors, Radius, Spacing, Type } from '@/constants/theme';
import { artistLine, cover } from '@/lib/api';
import { usePlayer, useProgress } from '@/lib/player';

export function MiniPlayer() {
  const { current, playing, buffering, toggle } = usePlayer();
  if (!current) return null;
  const art = cover(current);

  return (
    <Pressable onPress={() => router.push('/player')} style={styles.wrap} accessibilityLabel="Ouvrir le lecteur">
      <Image source={art} style={StyleSheet.absoluteFill} contentFit="cover" blurRadius={30} />
      <View style={[StyleSheet.absoluteFill, styles.veil]} />
      <View style={styles.row}>
        <Image source={art} style={styles.cover} contentFit="cover" transition={150} />
        <View style={styles.texts}>
          <Text numberOfLines={1} style={styles.title}>
            {current.title}
          </Text>
          <Text numberOfLines={1} style={styles.subtitle}>
            {artistLine(current)}
          </Text>
        </View>
        <View style={styles.button}>
          <LikeButton track={current} size={22} />
        </View>
        <Pressable
          onPress={toggle}
          hitSlop={10}
          style={styles.button}
          accessibilityLabel={playing ? 'Pause' : 'Lecture'}
        >
          {buffering ? (
            <ActivityIndicator color={Colors.text} />
          ) : (
            <SymbolView name={playing ? 'pause.fill' : 'play.fill'} tintColor={Colors.text} size={24} />
          )}
        </Pressable>
      </View>
      <MiniProgress />
    </Pressable>
  );
}

/** Barre fine du bas : seule partie redessinee a chaque tick de position. */
function MiniProgress() {
  const { position, duration } = useProgress();
  const progress = duration > 0 ? Math.min(1, position / duration) : 0;
  return (
    <View style={styles.track}>
      <View style={[styles.fill, { width: `${progress * 100}%` }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    height: Chrome.miniPlayer - Spacing.sm,
    marginHorizontal: Spacing.sm,
    marginBottom: Spacing.sm,
    borderRadius: Radius.md,
    overflow: 'hidden',
    backgroundColor: Colors.surfaceHigh,
    justifyContent: 'center',
  },
  veil: { backgroundColor: 'rgba(20, 20, 24, 0.62)' },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm + 2, paddingHorizontal: Spacing.sm },
  cover: { width: 40, height: 40, borderRadius: Radius.xs, backgroundColor: Colors.surface },
  texts: { flex: 1, minWidth: 0 },
  title: { color: Colors.text, ...Type.caption, fontWeight: '700' },
  subtitle: { color: Colors.textSecondary, fontSize: 12, marginTop: 1 },
  button: { width: 38, height: 38, alignItems: 'center', justifyContent: 'center' },
  track: {
    position: 'absolute',
    left: Spacing.sm,
    right: Spacing.sm,
    bottom: 0,
    height: 2,
    backgroundColor: 'rgba(255,255,255,0.2)',
  },
  fill: { height: 2, backgroundColor: Colors.text },
});
