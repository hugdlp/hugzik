// Briques visuelles de l'exploration facon Rate Your Music : etoiles 1/2 a 5, puces de genre, tuiles d'album.
import { Image } from 'expo-image';
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Chip } from '@/components/ui';
import { Colors, Radius, Spacing, tileColor, Type } from '@/constants/theme';
import type { AlbumRef, GenreRef } from '@/lib/brain';

/** Note en demi-etoiles (1 a 10) affichee sur 5. */
export const stars = (half: number) => (half / 2).toLocaleString('fr-FR', { maximumFractionDigits: 1 });

export function formatListeners(n: number | undefined): string {
  if (!n) return 'personne sur ListenBrainz';
  if (n >= 1000) return `${(n / 1000).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} k auditeurs`;
  return `${n} auditeur${n > 1 ? 's' : ''}`;
}

/** Etoiles a toucher : moitie gauche = demi-etoile. Toucher la note actuelle la retire. */
export function StarRating({
  value,
  onChange,
  size = 32,
}: {
  value: number | null;
  onChange?: (v: number | null) => void;
  size?: number;
}) {
  const pick = (v: number) => {
    void Haptics.selectionAsync();
    onChange?.(value === v ? null : v);
  };
  return (
    <View style={[styles.stars, { gap: Math.round(size * 0.18) }]}>
      {[1, 2, 3, 4, 5].map((i) => {
        const full = (value ?? 0) >= i * 2;
        const half = !full && (value ?? 0) === i * 2 - 1;
        return (
          <View key={i} style={{ width: size, height: size }}>
            <SymbolView
              name={full ? 'star.fill' : half ? 'star.leadinghalf.filled' : 'star'}
              tintColor={full || half ? Colors.accent : Colors.textMuted}
              size={size}
            />
            {onChange && (
              <View style={styles.halves}>
                <Pressable
                  style={styles.half}
                  hitSlop={{ top: 8, bottom: 8 }}
                  accessibilityLabel={`${stars(i * 2 - 1)} étoile`}
                  onPress={() => pick(i * 2 - 1)}
                />
                <Pressable
                  style={styles.half}
                  hitSlop={{ top: 8, bottom: 8 }}
                  accessibilityLabel={`${i} étoile${i > 1 ? 's' : ''}`}
                  onPress={() => pick(i * 2)}
                />
              </View>
            )}
          </View>
        );
      })}
    </View>
  );
}

/**
 * Puces de genre sur UNE ligne qui defile (jamais sur plusieurs lignes). `small` : version compacte (origines,
 * descendants d'un genre), toujours cliquable. `label` : petit titre a gauche, dans la meme ligne.
 */
export function GenreChips({ genres, small, label }: { genres: GenreRef[]; small?: boolean; label?: string }) {
  const open = (g: GenreRef) => router.push({ pathname: '/genre/[mbid]', params: { mbid: g.mbid } });
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={styles.chipsBar}
      contentContainerStyle={styles.chips}
    >
      {label ? <Text style={styles.chipsLabel}>{label}</Text> : null}
      {genres.map((g) =>
        small ? (
          <Pressable
            key={g.mbid}
            onPress={() => open(g)}
            hitSlop={{ top: 8, bottom: 8 }}
            style={({ pressed }) => [styles.smallChip, pressed && styles.pressed]}
          >
            <View style={[styles.smallDot, { backgroundColor: tileColor(g.name) }]} />
            <Text style={styles.smallChipText}>{g.name}</Text>
          </Pressable>
        ) : (
          <Chip key={g.mbid} label={g.name} onPress={() => open(g)} />
        ),
      )}
    </ScrollView>
  );
}

export function openRecord(mbid: string) {
  router.push({ pathname: '/record/[mbid]', params: { mbid } });
}

/** Tuile d'album MusicBrainz (pochette Cover Art Archive), avec le « pourquoi » des terriers. */
export function RecordTile({
  album,
  width = 150,
  showListeners,
}: {
  album: AlbumRef;
  width?: number;
  showListeners?: boolean;
}) {
  return (
    <Pressable
      onPress={() => openRecord(album.mbid)}
      style={({ pressed }) => [{ width }, pressed && styles.pressed]}
      accessibilityLabel={`${album.title}, ${album.artist}`}
    >
      <View style={[styles.cover, { width, height: width }]}>
        <Text style={styles.coverFallback} numberOfLines={3}>
          {album.title}
        </Text>
        <Image source={album.cover} style={StyleSheet.absoluteFill} contentFit="cover" transition={150} />
      </View>
      <Text numberOfLines={2} style={styles.title}>
        {album.title}
      </Text>
      <Text numberOfLines={1} style={styles.subtitle}>
        {[album.artist, album.year].filter(Boolean).join(' · ')}
      </Text>
      {album.why ? (
        <Text numberOfLines={2} style={styles.why}>
          {album.why}
        </Text>
      ) : showListeners ? (
        <Text numberOfLines={1} style={styles.listeners}>
          {formatListeners(album.listeners)}
        </Text>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  stars: { flexDirection: 'row' },
  halves: { ...StyleSheet.absoluteFill, flexDirection: 'row' },
  half: { flex: 1 },
  chipsBar: { flexGrow: 0, marginHorizontal: -Spacing.lg },
  chips: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, paddingHorizontal: Spacing.lg },
  chipsLabel: { color: Colors.textMuted, ...Type.micro, marginRight: Spacing.xs },
  smallChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: Radius.pill,
    backgroundColor: Colors.surfaceHigh,
  },
  smallDot: { width: 8, height: 8, borderRadius: 4 },
  smallChipText: { color: Colors.text, fontSize: 12, fontWeight: '600' },
  pressed: { opacity: 0.7, transform: [{ scale: 0.97 }] },
  cover: {
    borderRadius: Radius.sm,
    backgroundColor: Colors.surfaceHigh,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    padding: Spacing.md,
  },
  coverFallback: { color: Colors.textSecondary, ...Type.caption, fontWeight: '700', textAlign: 'center' },
  title: { color: Colors.text, ...Type.caption, fontSize: 14, fontWeight: '700', marginTop: Spacing.sm },
  subtitle: { color: Colors.textSecondary, ...Type.caption, marginTop: 2 },
  why: { color: Colors.accent, ...Type.caption, fontSize: 12, fontWeight: '600', opacity: 0.85, marginTop: Spacing.xs },
  listeners: { color: Colors.textMuted, ...Type.caption, fontSize: 12, marginTop: Spacing.xs },
});
