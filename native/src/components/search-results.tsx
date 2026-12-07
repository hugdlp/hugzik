// Resultats de l'onglet Rechercher : meilleur resultat (artiste ou titre), rayon d'artistes ronds, puis les titres.
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { ArtistBubble } from '@/components/cards';
import { Shelf } from '@/components/shelf';
import { PlayButton, SectionHeader } from '@/components/ui';
import { Colors, Radius, Spacing, Type } from '@/constants/theme';
import { artistLine, cover, type ArtistCard, type Track } from '@/lib/api';

const BEST_ART = 92;

export function openArtist(a: ArtistCard) {
  router.push({ pathname: '/artist/[id]', params: { id: a.id } });
}

/** Grande carte du meilleur resultat : l'artiste trouve en premier, sinon le premier titre. */
export function BestResult({
  artist,
  track,
  onPlay,
}: {
  artist?: ArtistCard;
  track?: Track;
  onPlay: (t: Track) => void;
}) {
  if (!artist && !track) return null;
  return (
    <View style={styles.wrap}>
      <SectionHeader title="Meilleur résultat" />
      {artist ? (
        <Pressable onPress={() => openArtist(artist)} style={({ pressed }) => [styles.card, pressed && styles.pressed]}>
          {artist.thumb || artist.art ? (
            <Image source={artist.thumb || artist.art} style={[styles.art, styles.round]} contentFit="cover" />
          ) : (
            <View style={[styles.art, styles.round, styles.placeholder]}>
              <Text style={styles.initial}>{artist.name.slice(0, 1).toUpperCase()}</Text>
            </View>
          )}
          <Text numberOfLines={2} style={styles.name}>
            {artist.name}
          </Text>
          <View style={styles.kindRow}>
            <Text style={styles.kind}>Artiste</Text>
            {artist.info ? (
              <Text numberOfLines={1} style={styles.meta}>
                · {artist.info}
              </Text>
            ) : null}
          </View>
          <View style={styles.go}>
            <SymbolView name="chevron.right" tintColor={Colors.textSecondary} size={16} />
          </View>
        </Pressable>
      ) : track ? (
        <Pressable onPress={() => onPlay(track)} style={({ pressed }) => [styles.card, pressed && styles.pressed]}>
          <Image source={cover(track)} style={styles.art} contentFit="cover" transition={150} />
          <Text numberOfLines={2} style={styles.name}>
            {track.title}
          </Text>
          <View style={styles.kindRow}>
            <Text style={styles.kind}>Titre</Text>
            <Text numberOfLines={1} style={styles.meta}>
              · {artistLine(track)}
            </Text>
          </View>
          <View style={styles.go}>
            <PlayButton size={48} onPress={() => onPlay(track)} />
          </View>
        </Pressable>
      ) : null}
    </View>
  );
}

/** Rayon d'artistes ronds (hors meilleur resultat). */
export function ArtistShelf({ artists }: { artists: ArtistCard[] }) {
  if (!artists.length) return null;
  return (
    <Shelf title="Artistes">
      {artists.map((a) => (
        <ArtistBubble key={a.id} name={a.name} image={a.thumb || a.art} onPress={() => openArtist(a)} />
      ))}
    </Shelf>
  );
}

const styles = StyleSheet.create({
  wrap: { marginTop: Spacing.lg },
  card: {
    marginHorizontal: Spacing.lg,
    padding: Spacing.lg,
    gap: Spacing.sm,
    borderRadius: Radius.md,
    backgroundColor: Colors.surface,
  },
  pressed: { backgroundColor: Colors.surfaceHigh, transform: [{ scale: 0.98 }] },
  art: {
    width: BEST_ART,
    height: BEST_ART,
    borderRadius: Radius.sm,
    backgroundColor: Colors.surfaceHigh,
    marginBottom: Spacing.sm,
  },
  round: { borderRadius: BEST_ART / 2 },
  placeholder: { alignItems: 'center', justifyContent: 'center' },
  initial: { color: Colors.text, ...Type.display },
  name: { color: Colors.text, ...Type.title, paddingRight: 56 },
  kindRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.xs, paddingRight: 56 },
  kind: {
    color: Colors.text,
    ...Type.micro,
    backgroundColor: Colors.surfaceHigher,
    paddingHorizontal: Spacing.sm,
    paddingVertical: 3,
    borderRadius: Radius.pill,
    overflow: 'hidden',
  },
  meta: { flexShrink: 1, color: Colors.textSecondary, ...Type.caption },
  go: { position: 'absolute', right: Spacing.lg, bottom: Spacing.lg },
});
