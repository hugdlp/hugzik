// Lecteur plein ecran (modale) : pochette floutee en fond, grande pochette, titre, progression glissable,
// commandes, raccourcis « Même son » / « Chemin vers… », et la file d'attente dans un panneau.
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { LikeButton } from '@/components/like-button';
import { PlayerProgress } from '@/components/player-progress';
import { PlayerQueue } from '@/components/player-queue';
import { EmptyState, IconButton, Screen } from '@/components/ui';
import { Colors, Gradients, Radius, Spacing, Type } from '@/constants/theme';
import { artistLine, cover, type Track } from '@/lib/api';
import { useLibrary } from '@/lib/library';
import { openArtistByName } from '@/lib/navigation';
import { usePlayer, useProgress } from '@/lib/player';

const PLAY_SIZE = 72;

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

/** Progression : seule partie de l'ecran redessinee a chaque tick de position. */
function LiveProgress({ fallback, onSeek }: { fallback: number; onSeek: (sec: number) => void }) {
  const { position, duration } = useProgress();
  return <PlayerProgress currentTime={position} duration={duration || fallback} onSeek={onSeek} />;
}

export default function PlayerScreen() {
  const { current, index, playing, buffering, queue, toggle, next, previous, seekTo } = usePlayer();
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const { user } = useLibrary();
  const [queueOpen, setQueueOpen] = useState(false);

  if (!current) {
    return (
      <Screen>
        <View style={styles.topBar}>
          <IconButton name="chevron.down" label="Fermer le lecteur" onPress={() => router.back()} />
        </View>
        <EmptyState icon="music.note" text="Rien en lecture." />
      </Screen>
    );
  }

  const art = cover(current);
  const coverSize = Math.min(width - 2 * Spacing.xl, 520);
  const upcoming = queue.length - index - 1;

  return (
    <View style={styles.screen}>
      {/* fond : la pochette floutee sous un voile, qui se fond dans le noir en bas */}
      <View style={StyleSheet.absoluteFill} pointerEvents="none">
        {art ? <Image source={art} style={StyleSheet.absoluteFill} contentFit="cover" blurRadius={60} /> : null}
        <View style={[StyleSheet.absoluteFill, styles.scrim]} />
        <View style={[StyleSheet.absoluteFill, styles.fade]} />
      </View>

      <View style={[styles.topBar, { paddingTop: insets.top + Spacing.xs }]}>
        <IconButton
          name="chevron.down"
          label="Fermer le lecteur"
          onPress={() => router.back()}
          style={styles.topButton}
        />
        <View style={styles.topCenter}>
          <Text style={styles.kicker}>En lecture</Text>
          {current.album ? (
            <Text numberOfLines={1} style={styles.source}>
              {current.album}
            </Text>
          ) : null}
        </View>
        <IconButton
          name="list.bullet"
          label="File d’attente"
          onPress={() => setQueueOpen(true)}
          style={styles.topButton}
        />
      </View>

      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + Spacing.xl }]}
        showsVerticalScrollIndicator={false}
      >
        <View style={[styles.coverShadow, { width: coverSize, height: coverSize }]}>
          <Image source={art} style={styles.cover} contentFit="cover" transition={250} />
        </View>

        <View style={styles.meta}>
          <View style={styles.metaTexts}>
            <Text numberOfLines={1} style={styles.title}>
              {current.title}
            </Text>
            <Pressable
              onPress={() => openArtistOf(current)}
              hitSlop={6}
              style={({ pressed }) => pressed && styles.pressed}
            >
              <Text numberOfLines={1} style={styles.artist}>
                {artistLine(current)}
              </Text>
            </Pressable>
          </View>
          <LikeButton track={current} size={26} />
        </View>

        <LiveProgress fallback={current.duration || 0} onSeek={seekTo} />

        <View style={styles.controls}>
          <Pressable
            onPress={previous}
            hitSlop={12}
            accessibilityLabel="Précédent"
            style={({ pressed }) => [styles.skip, pressed && styles.pressed]}
          >
            <SymbolView name="backward.fill" tintColor={Colors.text} size={34} />
          </Pressable>
          <Pressable
            onPress={toggle}
            accessibilityLabel={playing ? 'Pause' : 'Lecture'}
            style={({ pressed }) => [styles.play, pressed && styles.playPressed]}
          >
            {buffering ? (
              <ActivityIndicator color={Colors.background} />
            ) : (
              <SymbolView
                name={playing ? 'pause.fill' : 'play.fill'}
                tintColor={Colors.background}
                size={30}
                style={playing ? undefined : styles.playIconNudge}
              />
            )}
          </Pressable>
          <Pressable
            onPress={next}
            hitSlop={12}
            accessibilityLabel="Suivant"
            style={({ pressed }) => [styles.skip, pressed && styles.pressed]}
          >
            <SymbolView name="forward.fill" tintColor={Colors.text} size={34} />
          </Pressable>
        </View>

        {user && (
          <View style={styles.soundRow}>
            <Pressable
              style={({ pressed }) => [styles.soundChip, pressed && styles.pressed]}
              onPress={() =>
                afterClose(() =>
                  router.push({ pathname: '/sound/[id]', params: { id: current.id, title: current.title } }),
                )
              }
            >
              <SymbolView name="waveform" tintColor={Colors.text} size={14} />
              <Text style={styles.soundText}>Même son</Text>
            </Pressable>
            <Pressable
              style={({ pressed }) => [styles.soundChip, pressed && styles.pressed]}
              onPress={() =>
                afterClose(() => router.push({ pathname: '/path', params: { from: current.id, title: current.title } }))
              }
            >
              <SymbolView name="point.topleft.down.to.point.bottomright.curvepath" tintColor={Colors.text} size={14} />
              <Text style={styles.soundText}>Chemin vers…</Text>
            </Pressable>
          </View>
        )}

        <Pressable
          onPress={() => setQueueOpen(true)}
          style={({ pressed }) => [styles.queueLink, pressed && styles.pressed]}
          accessibilityLabel="Ouvrir la file d’attente"
        >
          <Text style={styles.queueLabel}>À suivre</Text>
          <Text numberOfLines={1} style={styles.queueNext}>
            {upcoming > 0
              ? `${queue[index + 1].title} · ${upcoming} ${upcoming > 1 ? 'titres' : 'titre'}`
              : 'La radio du titre prendra le relais'}
          </Text>
          <SymbolView name="chevron.up" tintColor={Colors.textSecondary} size={14} />
        </Pressable>
      </ScrollView>

      {queueOpen && <PlayerQueue onClose={() => setQueueOpen(false)} />}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Colors.background },
  scrim: { backgroundColor: Colors.scrim },
  fade: { experimental_backgroundImage: Gradients.fadeToBackground },
  pressed: { opacity: 0.6 },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    paddingHorizontal: Spacing.md,
    paddingBottom: Spacing.sm,
  },
  topButton: { width: 44, height: 44 },
  topCenter: { flex: 1, alignItems: 'center', minWidth: 0 },
  kicker: { color: Colors.textSecondary, ...Type.micro },
  source: { color: Colors.text, ...Type.caption, fontWeight: '700', marginTop: 2 },
  content: { alignItems: 'center', paddingHorizontal: Spacing.xl, paddingTop: Spacing.lg },
  coverShadow: {
    borderRadius: Radius.md,
    backgroundColor: Colors.surfaceHigh,
    shadowColor: '#000',
    shadowOpacity: 0.55,
    shadowRadius: 30,
    shadowOffset: { width: 0, height: 16 },
  },
  cover: { width: '100%', height: '100%', borderRadius: Radius.md },
  meta: {
    alignSelf: 'stretch',
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.lg,
    marginTop: Spacing.xxl,
    marginBottom: Spacing.sm,
  },
  metaTexts: { flex: 1, minWidth: 0, gap: 4 },
  title: { color: Colors.text, fontSize: 22, fontWeight: '800', letterSpacing: -0.3 },
  artist: { color: Colors.textSecondary, ...Type.body, fontSize: 16 },
  controls: {
    alignSelf: 'stretch',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-evenly',
    marginTop: Spacing.md,
  },
  skip: { width: 56, height: 56, alignItems: 'center', justifyContent: 'center' },
  play: {
    width: PLAY_SIZE,
    height: PLAY_SIZE,
    borderRadius: PLAY_SIZE / 2,
    backgroundColor: Colors.text,
    alignItems: 'center',
    justifyContent: 'center',
  },
  playPressed: { transform: [{ scale: 0.95 }] },
  playIconNudge: { marginLeft: 3 },
  soundRow: { flexDirection: 'row', gap: Spacing.sm, marginTop: Spacing.xl },
  soundChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: Spacing.sm,
    minHeight: 36,
    borderRadius: Radius.pill,
    backgroundColor: 'rgba(255,255,255,0.1)',
  },
  soundText: { color: Colors.text, ...Type.caption, fontWeight: '600' },
  queueLink: {
    alignSelf: 'stretch',
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    marginTop: Spacing.xl,
    paddingHorizontal: Spacing.lg,
    minHeight: 52,
    borderRadius: Radius.md,
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
  queueLabel: { color: Colors.text, ...Type.headline },
  queueNext: { flex: 1, color: Colors.textSecondary, ...Type.caption },
});
