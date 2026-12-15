// Haut de l'accueil : grille de raccourcis (titres likes, daylist, mixes, ecoutes recentes) et grande carte daylist.
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { SymbolView, type SymbolViewProps } from 'expo-symbols';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { MIX_PLACEHOLDER, MixMosaic, mixCovers, openMix } from '@/components/mix-card';
import { ListPlayButton } from '@/components/ui';
import { Colors, Radius, Spacing, tileColor, tintGradient, Type } from '@/constants/theme';
import { cover, type Track } from '@/lib/api';
import type { Mix } from '@/lib/brain';
import { usePlayer } from '@/lib/player';

const TILE = 56;
const MAX_TILES = 8;

type Quick = { key: string; title: string; art: ReactNode; onPress: () => void };

function IconArt({ icon, background }: { icon: SymbolViewProps['name']; background: string }) {
  return (
    <View style={[styles.iconArt, { experimental_backgroundImage: background }]}>
      <SymbolView name={icon} tintColor={Colors.text} size={22} />
    </View>
  );
}

function CoverArt({ uri }: { uri: string | null | undefined }) {
  return <Image source={uri ?? MIX_PLACEHOLDER} style={styles.cover} contentFit="cover" transition={150} />;
}

/** Grille 2 colonnes de tuiles compactes, seulement celles qui ont des donnees (8 max). */
export function QuickTiles({ daylist, mixes, recent }: { daylist?: Mix | null; mixes: Mix[]; recent: Track[] }) {
  const tiles: Quick[] = [
    {
      key: 'likes',
      title: 'Titres likés',
      art: (
        <IconArt
          icon="heart.fill"
          background={`linear-gradient(135deg, ${Colors.accent} 0%, ${tileColor('Titres likés')} 100%)`}
        />
      ),
      onPress: () => router.push('/likes'),
    },
  ];
  if (daylist?.tracks.length) {
    tiles.push({
      key: 'daylist',
      title: daylist.title,
      art: <CoverArt uri={mixCovers(daylist, 1)[0]} />,
      onPress: () => openMix(daylist),
    });
  }
  // une place pour « Écoutés récemment » en fin de grille
  const room = MAX_TILES - tiles.length - (recent.length ? 1 : 0);
  for (const m of mixes.slice(0, Math.max(0, room))) {
    tiles.push({ key: m.id, title: m.title, art: <MixMosaic mix={m} size={TILE} />, onPress: () => openMix(m) });
  }
  if (recent.length) {
    tiles.push({
      key: 'recent',
      title: 'Écoutés récemment',
      art: <CoverArt uri={cover(recent[0])} />,
      onPress: () => router.push('/recent'),
    });
  }

  const rows: Quick[][] = [];
  for (let i = 0; i < tiles.length; i += 2) rows.push(tiles.slice(i, i + 2));

  return (
    <View style={styles.grid}>
      {rows.map((row) => (
        <View key={row[0].key} style={styles.row}>
          {row.map((t) => (
            <Pressable
              key={t.key}
              onPress={t.onPress}
              accessibilityLabel={t.title}
              style={({ pressed }) => [styles.tile, pressed && styles.tilePressed]}
            >
              <View style={styles.tileArt}>{t.art}</View>
              <Text numberOfLines={2} style={styles.tileTitle}>
                {t.title}
              </Text>
            </Pressable>
          ))}
          {row.length === 1 && <View style={styles.tileSpacer} />}
        </View>
      ))}
    </View>
  );
}

/** Grande carte de la daylist : degrade de sa couleur, nom, heure de fin, bouton lecture accent. */
export function DaylistCard({ day }: { day: Mix }) {
  const { playList } = usePlayer();
  const color = tileColor(day.title);
  const until = day.endsAt ? new Date(day.endsAt).getHours() : null;
  return (
    <Pressable
      onPress={() => openMix(day)}
      style={({ pressed }) => [
        styles.daylist,
        { experimental_backgroundImage: tintGradient(color, 0.85) },
        pressed && styles.daylistPressed,
      ]}
    >
      <View style={styles.daylistTop}>
        <MixMosaic mix={day} size={96} radius={Radius.sm} />
        <View style={styles.daylistTexts}>
          <Text style={styles.daylistKicker}>Ta daylist{until != null ? ` · jusqu’à ${until} h` : ''}</Text>
          <Text numberOfLines={2} style={styles.daylistTitle}>
            {day.title}
          </Text>
          <Text numberOfLines={1} style={styles.daylistMeta}>
            {day.tracks.length} titres
          </Text>
        </View>
      </View>
      <View style={styles.daylistBottom}>
        <Text numberOfLines={2} style={styles.daylistSubtitle}>
          {day.subtitle}
        </Text>
        <ListPlayButton size={48} ids={day.tracks.map((t) => t.id)} onPlay={() => playList(day.tracks, 0)} />
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  grid: { paddingHorizontal: Spacing.lg, gap: Spacing.sm, marginTop: Spacing.xs },
  row: { flexDirection: 'row', gap: Spacing.sm },
  tile: {
    flex: 1,
    minWidth: 0,
    height: TILE,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    borderRadius: Radius.sm,
    backgroundColor: Colors.surfaceHigh,
    overflow: 'hidden',
  },
  tilePressed: { backgroundColor: Colors.surfaceHigher },
  tileSpacer: { flex: 1 },
  tileArt: { width: TILE, height: TILE, overflow: 'hidden' },
  tileTitle: { flex: 1, minWidth: 0, color: Colors.text, ...Type.caption, fontWeight: '700', paddingRight: Spacing.sm },
  iconArt: { width: TILE, height: TILE, alignItems: 'center', justifyContent: 'center' },
  cover: { width: TILE, height: TILE, backgroundColor: Colors.surface },
  daylist: {
    marginHorizontal: Spacing.lg,
    marginTop: Spacing.xxl,
    padding: Spacing.lg,
    gap: Spacing.lg,
    borderRadius: Radius.lg,
    backgroundColor: Colors.surface,
    overflow: 'hidden',
  },
  daylistPressed: { opacity: 0.85, transform: [{ scale: 0.98 }] },
  daylistTop: { flexDirection: 'row', alignItems: 'center', gap: Spacing.lg },
  daylistTexts: { flex: 1, minWidth: 0, gap: Spacing.xs },
  daylistKicker: { color: Colors.text, ...Type.micro },
  daylistTitle: { color: Colors.text, ...Type.title },
  daylistMeta: { color: Colors.textSecondary, ...Type.caption },
  daylistBottom: { flexDirection: 'row', alignItems: 'center', gap: Spacing.lg },
  daylistSubtitle: { flex: 1, minWidth: 0, color: Colors.textSecondary, ...Type.caption },
});
