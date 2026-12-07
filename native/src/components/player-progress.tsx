// Barre de progression du lecteur : piste fine, poignee ronde, glissable ; on ne se deplace qu'au relachement.
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View, type GestureResponderEvent, type LayoutChangeEvent } from 'react-native';

import { Colors, Spacing, Type } from '@/constants/theme';
import { formatTime } from '@/lib/api';

const THUMB = 12;
const THUMB_ACTIVE = 16;
const TOUCH = 44;

export function PlayerProgress({
  currentTime,
  duration,
  onSeek,
}: {
  currentTime: number;
  duration: number;
  onSeek: (sec: number) => void;
}) {
  // position glissee (0 a 1) tant que le doigt est pose, puis le temps que le lecteur rattrape le saut
  const [drag, setDrag] = useState<number | null>(null);
  const [dragging, setDragging] = useState(false);
  const [width, setWidth] = useState(1);
  // point de depart du doigt : position dans la barre et position a l'ecran
  const start = useRef({ x: 0, page: 0 });
  const release = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (release.current) clearTimeout(release.current);
    },
    [],
  );

  const fracAt = (e: GestureResponderEvent) =>
    Math.max(0, Math.min(1, (start.current.x + e.nativeEvent.pageX - start.current.page) / width));

  const onGrant = (e: GestureResponderEvent) => {
    if (release.current) clearTimeout(release.current);
    start.current = { x: e.nativeEvent.locationX, page: e.nativeEvent.pageX };
    setDragging(true);
    setDrag(fracAt(e));
  };
  const onRelease = (e: GestureResponderEvent) => {
    const frac = fracAt(e);
    setDragging(false);
    setDrag(frac);
    onSeek(frac * duration);
    // le statut du lecteur arrive toutes les 500 ms : on garde la position le temps qu'il suive
    release.current = setTimeout(() => setDrag(null), 700);
  };

  const progress = drag ?? (duration > 0 ? Math.min(1, currentTime / duration) : 0);
  const shown = drag != null ? drag * duration : currentTime;
  const thumb = dragging ? THUMB_ACTIVE : THUMB;

  return (
    <View style={styles.wrap}>
      <View
        style={styles.touch}
        onLayout={(e: LayoutChangeEvent) => setWidth(Math.max(1, e.nativeEvent.layout.width))}
        accessibilityRole="adjustable"
        accessibilityLabel="Position dans le titre"
        accessibilityValue={{ text: `${formatTime(shown)} sur ${formatTime(duration)}` }}
        onStartShouldSetResponder={() => duration > 0}
        onMoveShouldSetResponder={() => duration > 0}
        // le geste de fermeture de la modale ne doit pas voler le glissement
        onResponderTerminationRequest={() => false}
        onResponderGrant={onGrant}
        onResponderMove={(e) => setDrag(fracAt(e))}
        onResponderRelease={onRelease}
        onResponderTerminate={() => {
          setDragging(false);
          setDrag(null);
        }}
      >
        <View pointerEvents="none" style={styles.track}>
          <View style={[styles.fill, { width: `${progress * 100}%` }]} />
        </View>
        <View
          pointerEvents="none"
          style={[
            styles.thumb,
            {
              width: thumb,
              height: thumb,
              borderRadius: thumb / 2,
              top: (TOUCH - thumb) / 2,
              left: `${progress * 100}%`,
              marginLeft: -thumb / 2,
            },
          ]}
        />
      </View>
      <View style={styles.times}>
        <Text style={styles.time}>{formatTime(shown)}</Text>
        <Text style={styles.time}>-{formatTime(Math.max(0, duration - shown))}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignSelf: 'stretch' },
  // zone tactile haute (44 px) autour d'une piste fine
  touch: { height: TOUCH, justifyContent: 'center' },
  track: { height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.22)', overflow: 'hidden' },
  fill: { height: 4, backgroundColor: Colors.text },
  thumb: { position: 'absolute', backgroundColor: Colors.text },
  times: { flexDirection: 'row', justifyContent: 'space-between', marginTop: -Spacing.sm },
  time: { color: Colors.textSecondary, ...Type.caption, fontSize: 12, fontVariant: ['tabular-nums'] },
});
