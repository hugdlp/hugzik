// Briques visuelles de l'exploration facon Rate Your Music : etoiles 1/2 a 5, puces de genre, tuiles d'album.
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Colors, Radius } from '@/constants/theme';
import type { AlbumRef, GenreRef } from '@/lib/brain';

/** Note en demi-etoiles (1 a 10) affichee sur 5. */
export const stars = (half: number) => (half / 2).toLocaleString('fr-FR', { maximumFractionDigits: 1 });

export function formatListeners(n: number | undefined): string {
  if (!n) return 'personne sur ListenBrainz';
  if (n >= 1000) return `${(n / 1000).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} k auditeurs`;
  return `${n} auditeur${n > 1 ? 's' : ''}`;
}

/** Etoiles a toucher : moitie gauche = demi-etoile. Toucher la note actuelle la retire. */
export function StarRating({ value, onChange, size = 30 }: { value: number | null; onChange?: (v: number | null) => void; size?: number }) {
  return (
    <View style={styles.stars}>
      {[1, 2, 3, 4, 5].map((i) => {
        const full = (value ?? 0) >= i * 2;
        const half = !full && (value ?? 0) === i * 2 - 1;
        return (
          <View key={i} style={{ width: size, height: size }}>
            <SymbolView
              name={full ? 'star.fill' : half ? 'star.leadinghalf.filled' : 'star'}
              tintColor={full || half ? Colors.accent : Colors.textSecondary}
              size={size}
            />
            {onChange && (
              <View style={styles.halves}>
                <Pressable style={styles.half} onPress={() => onChange(value === i * 2 - 1 ? null : i * 2 - 1)} />
                <Pressable style={styles.half} onPress={() => onChange(value === i * 2 ? null : i * 2)} />
              </View>
            )}
          </View>
        );
      })}
    </View>
  );
}

export function GenreChips({ genres }: { genres: GenreRef[] }) {
  return (
    <View style={styles.chips}>
      {genres.map((g) => (
        <Pressable
          key={g.mbid}
          style={styles.chip}
          onPress={() => router.push({ pathname: '/genre/[mbid]', params: { mbid: g.mbid } })}>
          <Text style={styles.chipText}>{g.name}</Text>
        </Pressable>
      ))}
    </View>
  );
}

export function openRecord(mbid: string) {
  router.push({ pathname: '/record/[mbid]', params: { mbid } });
}

/** Tuile d'album MusicBrainz (pochette Cover Art Archive), avec le « pourquoi » des terriers. */
export function RecordTile({ album, width = 140, showListeners }: { album: AlbumRef; width?: number; showListeners?: boolean }) {
  return (
    <Pressable onPress={() => openRecord(album.mbid)} style={{ width }}>
      <View style={[styles.cover, { width, height: width }]}>
        <Text style={styles.coverFallback} numberOfLines={3}>
          {album.title}
        </Text>
        <Image source={album.cover} style={StyleSheet.absoluteFill} contentFit="cover" transition={150} />
      </View>
      <Text numberOfLines={1} style={styles.title}>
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
        <Text numberOfLines={1} style={styles.why}>
          {formatListeners(album.listeners)}
        </Text>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  stars: { flexDirection: 'row', gap: 6 },
  halves: { ...StyleSheet.absoluteFill, flexDirection: 'row' },
  half: { flex: 1 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999, backgroundColor: Colors.surfaceHigh },
  chipText: { color: Colors.text, fontWeight: '600', fontSize: 13 },
  cover: {
    borderRadius: Radius.md,
    backgroundColor: Colors.surfaceHigh,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 10,
  },
  coverFallback: { color: Colors.textSecondary, fontWeight: '700', textAlign: 'center' },
  title: { color: Colors.text, fontSize: 14, fontWeight: '600', marginTop: 8 },
  subtitle: { color: Colors.textSecondary, fontSize: 12, marginTop: 2 },
  why: { color: Colors.accent, fontSize: 12, marginTop: 3 },
});
