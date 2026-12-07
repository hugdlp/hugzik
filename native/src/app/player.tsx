// Lecteur plein ecran : pochette, progression (tap pour se deplacer), commandes et file d'attente.
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View, useWindowDimensions, type LayoutChangeEvent } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { LikeButton } from '@/components/like-button';
import { TrackRow } from '@/components/track-row';
import { Colors, Radius } from '@/constants/theme';
import { artistLine, cover, formatTime, type Track } from '@/lib/api';
import { useLibrary } from '@/lib/library';
import { openArtistByName } from '@/lib/navigation';
import { usePlayer } from '@/lib/player';

// le lecteur est une modale : on la ferme avant d'ouvrir une autre page
function afterClose(go: () => void) {
  router.back();
  setTimeout(go, 350);
}

function openArtistOf(t: Track) {
  afterClose(() => {
    if (t.artistId) router.push({ pathname: '/artist/[id]', params: { id: t.artistId } });
    else void openArtistByName(t.artist.split(',')[0]);
  });
}

export default function PlayerScreen() {
  const { current, status, queue, toggle, next, previous, seekTo, skipTo } = usePlayer();
  const { width } = useWindowDimensions();
  const { user } = useLibrary();
  const [barWidth, setBarWidth] = useState(1);

  if (!current) {
    return (
      <SafeAreaView style={styles.screen}>
        <Text style={styles.hint}>Rien en lecture.</Text>
      </SafeAreaView>
    );
  }

  const duration = status.duration || current.duration || 0;
  const progress = duration > 0 ? Math.min(1, status.currentTime / duration) : 0;
  const coverSize = Math.min(width - 48, 360);
  const upcoming = queue.slice(status.currentIndex + 1);

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'bottom']}>
      <Pressable onPress={() => router.back()} hitSlop={12} style={styles.close}>
        <SymbolView name="chevron.down" tintColor={Colors.text} size={22} />
      </Pressable>
      <FlatList
        data={upcoming}
        keyExtractor={(t, i) => `${t.id}-${i}`}
        ListHeaderComponent={
          <View style={styles.header}>
            <Image
              source={cover(current)}
              style={[styles.cover, { width: coverSize, height: coverSize }]}
              contentFit="cover"
              transition={200}
            />
            <View style={styles.meta}>
              <View style={styles.metaTexts}>
                <Text numberOfLines={2} style={styles.title}>
                  {current.title}
                </Text>
                <Pressable onPress={() => openArtistOf(current)}>
                  <Text numberOfLines={1} style={styles.artist}>
                    {artistLine(current)}
                  </Text>
                </Pressable>
              </View>
              <LikeButton track={current} size={26} />
            </View>

            <Pressable
              style={styles.bar}
              onLayout={(e: LayoutChangeEvent) => setBarWidth(e.nativeEvent.layout.width)}
              onPress={(e) => duration > 0 && seekTo((e.nativeEvent.locationX / barWidth) * duration)}>
              <View style={styles.barTrack}>
                <View style={[styles.barFill, { width: `${progress * 100}%` }]} />
              </View>
            </Pressable>
            <View style={styles.times}>
              <Text style={styles.time}>{formatTime(status.currentTime)}</Text>
              <Text style={styles.time}>{formatTime(duration)}</Text>
            </View>

            <View style={styles.controls}>
              <Pressable onPress={previous} hitSlop={12}>
                <SymbolView name="backward.fill" tintColor={Colors.text} size={32} />
              </Pressable>
              <Pressable onPress={toggle} style={styles.play}>
                <SymbolView name={status.playing ? 'pause.fill' : 'play.fill'} tintColor={Colors.onAccent} size={30} />
              </Pressable>
              <Pressable onPress={next} hitSlop={12}>
                <SymbolView name="forward.fill" tintColor={Colors.text} size={32} />
              </Pressable>
            </View>

            {user && (
              <View style={styles.soundRow}>
                <Pressable
                  style={styles.soundButton}
                  onPress={() =>
                    afterClose(() => router.push({ pathname: '/sound/[id]', params: { id: current.id, title: current.title } }))
                  }>
                  <SymbolView name="waveform" tintColor={Colors.text} size={16} />
                  <Text style={styles.soundText}>Même son</Text>
                </Pressable>
                <Pressable
                  style={styles.soundButton}
                  onPress={() =>
                    afterClose(() => router.push({ pathname: '/path', params: { from: current.id, title: current.title } }))
                  }>
                  <SymbolView name="point.topleft.down.to.point.bottomright.curvepath" tintColor={Colors.text} size={16} />
                  <Text style={styles.soundText}>Chemin vers…</Text>
                </Pressable>
              </View>
            )}

            {upcoming.length > 0 && <Text style={styles.section}>À suivre</Text>}
          </View>
        }
        renderItem={({ item, index }) => (
          <TrackRow track={item} onPress={() => skipTo(status.currentIndex + 1 + index)} />
        )}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Colors.background },
  close: { padding: 16, alignSelf: 'flex-start' },
  header: { alignItems: 'center', paddingHorizontal: 24 },
  cover: { borderRadius: Radius.lg, backgroundColor: Colors.surfaceHigh },
  meta: { alignSelf: 'stretch', marginTop: 24, flexDirection: 'row', alignItems: 'center', gap: 16 },
  metaTexts: { flex: 1, minWidth: 0 },
  title: { color: Colors.text, fontSize: 22, fontWeight: '800' },
  artist: { color: Colors.textSecondary, fontSize: 16, marginTop: 4 },
  bar: { alignSelf: 'stretch', paddingVertical: 12, marginTop: 16 },
  barTrack: { height: 4, borderRadius: 2, backgroundColor: Colors.border, overflow: 'hidden' },
  barFill: { height: 4, backgroundColor: Colors.text },
  times: { alignSelf: 'stretch', flexDirection: 'row', justifyContent: 'space-between' },
  time: { color: Colors.textSecondary, fontSize: 12, fontVariant: ['tabular-nums'] },
  controls: { flexDirection: 'row', alignItems: 'center', gap: 40, marginTop: 16 },
  play: {
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: Colors.text,
    alignItems: 'center',
    justifyContent: 'center',
  },
  section: { alignSelf: 'stretch', color: Colors.text, fontSize: 18, fontWeight: '700', marginTop: 32, marginBottom: 4 },
  hint: { color: Colors.textSecondary, textAlign: 'center', marginTop: 60 },
  soundRow: { flexDirection: 'row', gap: 10, marginTop: 24 },
  soundButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  soundText: { color: Colors.text, fontWeight: '600', fontSize: 14 },
});
