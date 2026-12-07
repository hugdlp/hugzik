// Barre de lecture en bas de l'ecran (ouvre le lecteur plein ecran).
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { LikeButton } from '@/components/like-button';
import { Colors, Radius } from '@/constants/theme';
import { artistLine, cover } from '@/lib/api';
import { usePlayer } from '@/lib/player';

export function MiniPlayer() {
  const { current, status, toggle, next } = usePlayer();
  const insets = useSafeAreaInsets();
  if (!current) return null;
  const progress = status.duration > 0 ? Math.min(1, status.currentTime / status.duration) : 0;

  return (
    <Pressable
      onPress={() => router.push('/player')}
      style={[styles.wrap, { marginBottom: Math.max(insets.bottom, 8) }]}>
      <View style={styles.row}>
        <Image source={cover(current)} style={styles.cover} contentFit="cover" />
        <View style={styles.texts}>
          <Text numberOfLines={1} style={styles.title}>
            {current.title}
          </Text>
          <Text numberOfLines={1} style={styles.subtitle}>
            {artistLine(current)}
          </Text>
        </View>
        <View style={styles.button}>
          <LikeButton track={current} size={20} />
        </View>
        <Pressable onPress={toggle} hitSlop={10} style={styles.button}>
          {status.isBuffering && !status.playing ? (
            <ActivityIndicator color={Colors.text} />
          ) : (
            <SymbolView name={status.playing ? 'pause.fill' : 'play.fill'} tintColor={Colors.text} size={24} />
          )}
        </Pressable>
        <Pressable onPress={next} hitSlop={10} style={styles.button}>
          <SymbolView name="forward.fill" tintColor={Colors.text} size={22} />
        </Pressable>
      </View>
      <View style={styles.track}>
        <View style={[styles.fill, { width: `${progress * 100}%` }]} />
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  wrap: {
    marginHorizontal: 8,
    backgroundColor: Colors.surfaceHigh,
    borderRadius: Radius.md,
    overflow: 'hidden',
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 8 },
  cover: { width: 40, height: 40, borderRadius: Radius.sm, backgroundColor: Colors.surface },
  texts: { flex: 1, minWidth: 0 },
  title: { color: Colors.text, fontSize: 14, fontWeight: '600' },
  subtitle: { color: Colors.textSecondary, fontSize: 12, marginTop: 1 },
  button: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  track: { height: 2, backgroundColor: Colors.border },
  fill: { height: 2, backgroundColor: Colors.text },
});
