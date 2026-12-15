// Accueil en trois blocs : reprendre la ou on en etait, une vibe connue tout de suite (sans reflechir), et du neuf
// (sorties, decouvertes). Les cartes viennent de /brain/home (rapide) ; les titres d'un mix se chargent a son
// ouverture. Tous les mix (par artiste, par genre, Connu / Melange / Inconnu) sont dans Rechercher.
// Peu d'historique : on propose (une fois d'office) de choisir ses artistes.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useQuery } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import type { ReactNode } from 'react';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';

import { TrackCard } from '@/components/cards';
import { QuickTiles } from '@/components/home-quick';
import { MixCard } from '@/components/mix-card';
import { RecordTile } from '@/components/rym';
import { Shelf } from '@/components/shelf';
import { useChromeInset } from '@/components/ui';
import { Colors, Radius, Spacing, tintGradient, Type } from '@/constants/theme';
import { artistLine, cover, formatTime } from '@/lib/api';
import { daylist, home, recentTracks, type TasteArtist } from '@/lib/brain';
import { loadSavedSession, usePlayer, type SavedSession } from '@/lib/player';

const TASTE_ASKED = 'hugzik.tasteAsked';

/** Un des trois blocs de l'accueil, avec ou sans grand titre. */
function Block({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <View style={styles.block}>
      {title ? <Text style={styles.blockTitle}>{title}</Text> : null}
      {children}
    </View>
  );
}

// image provisoire en tete de l'accueil (a remplacer par le vrai visuel, meme ratio 5:2)
const BANNER = require('../../assets/images/home-banner.png');

/** Carte « Dis-nous ce que tu aimes » : tant que l'accueil n'a pas de quoi se remplir. */
function TasteCard({ artists }: { artists: TasteArtist[] }) {
  const faces = artists.filter((a) => a.thumb).slice(0, 3);
  return (
    <Pressable
      onPress={() => router.push('/taste')}
      style={({ pressed }) => [
        styles.taste,
        { experimental_backgroundImage: tintGradient(Colors.accent, 0.7) },
        pressed && styles.pressed,
      ]}
    >
      <View style={styles.flex}>
        <Text style={styles.tasteTitle}>Dis-nous ce que tu aimes</Text>
        <Text style={styles.tasteText}>
          Choisis quelques artistes : Daily Mix, mix par artiste et par genre arrivent tout de suite.
        </Text>
      </View>
      {faces.length ? (
        <View style={styles.faces}>
          {faces.map((a, i) => (
            <Image
              key={a.name}
              source={a.thumb}
              style={[styles.face, { marginLeft: i ? -14 : 0 }]}
              contentFit="cover"
            />
          ))}
        </View>
      ) : (
        <SymbolView name="chevron.right" tintColor={Colors.text} size={16} />
      )}
    </Pressable>
  );
}

/** Reprendre la derniere ecoute (file et position gardees sur le telephone), tant que rien n'est charge. */
function ResumeCard({ saved }: { saved: SavedSession }) {
  const { playList } = usePlayer();
  const t = saved.tracks[0];
  const more = saved.tracks.length - 1;
  return (
    <Pressable
      onPress={() => playList(saved.tracks, 0, saved.position)}
      accessibilityLabel={`Reprendre ${t.title}`}
      style={({ pressed }) => [styles.resume, pressed && styles.pressed]}
    >
      <Image source={cover(t)} style={styles.resumeCover} contentFit="cover" transition={150} />
      <View style={styles.flex}>
        <Text style={styles.resumeKicker}>
          Reprendre à {formatTime(saved.position)}
          {more > 0 ? ` · ${more} ${more > 1 ? 'titres' : 'titre'} ensuite` : ''}
        </Text>
        <Text numberOfLines={1} style={styles.resumeTitle}>
          {t.title}
        </Text>
        <Text numberOfLines={1} style={styles.resumeArtist}>
          {artistLine(t)}
        </Text>
      </View>
      <View style={styles.resumePlay}>
        <SymbolView name="play.fill" tintColor={Colors.onAccent} size={18} />
      </View>
    </Pressable>
  );
}

/** `header` : en-tete et lueur, rendus dans le defilement (ils montent avec le contenu). */
export function ForYou({ header }: { header?: ReactNode }) {
  const [refreshing, setRefreshing] = useState(false);
  const { playList, current } = usePlayer();
  const bottom = useChromeInset();
  // cartes de l'accueil : construites en fond par le cerveau la premiere fois, on redemande tant que ca chauffe
  const homeQ = useQuery({
    queryKey: ['brain', 'home'],
    queryFn: home,
    staleTime: 10 * 60_000,
    refetchInterval: (query) => (query.state.data?.status === 'building' ? 4000 : false),
  });
  const dayQ = useQuery({
    queryKey: ['brain', 'daylist'],
    queryFn: daylist,
    staleTime: 15 * 60_000,
    refetchInterval: (query) => (query.state.data?.status === 'building' ? 5000 : false),
  });
  // meme cle que l'ecran « Écoutés récemment »
  const recentQ = useQuery({ queryKey: ['brain', 'recent'], queryFn: recentTracks, staleTime: 5 * 60_000 });
  // relue a chaque retour sur l'accueil (la reprise change a chaque ecoute)
  const savedQ = useQuery({ queryKey: ['saved-session'], queryFn: loadSavedSession, staleTime: 0 });
  const h = homeQ.data;
  const day = dayQ.data?.daylist;
  const recent = recentQ.data ?? [];
  const saved = current ? null : savedQ.data;

  // premiere fois sans gouts ni historique : l'ecran des artistes s'ouvre une fois tout seul, comme sur Spotify
  const needsTaste = !!h?.needsTaste;
  useEffect(() => {
    if (!needsTaste) return;
    void AsyncStorage.getItem(TASTE_ASKED).then((asked) => {
      if (asked) return;
      void AsyncStorage.setItem(TASTE_ASKED, '1');
      router.push('/taste');
    });
  }, [needsTaste]);

  const refresh = async () => {
    setRefreshing(true);
    try {
      await Promise.all([homeQ.refetch(), dayQ.refetch(), recentQ.refetch(), savedQ.refetch()]);
    } finally {
      setRefreshing(false);
    }
  };

  // tout de suite : tes mix « Connu » puis tes Daily Mix, en tuiles
  const quickMixes = [...(h?.personal?.known ?? []), ...(h?.dailyMixes ?? [])];
  const unknown = h?.personal?.unknown ?? [];

  return (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{ paddingBottom: bottom }}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={Colors.textSecondary} />}
    >
      {header}
      <Image source={BANNER} style={styles.banner} contentFit="cover" />

      {needsTaste && <TasteCard artists={h?.artists ?? []} />}
      {h?.status === 'building' && (
        <View style={styles.building}>
          <ActivityIndicator color={Colors.textSecondary} />
          <Text style={styles.hint}>On prépare ton accueil (une dizaine de secondes la première fois)…</Text>
        </View>
      )}
      {h?.status === 'error' && (
        <Text style={[styles.error, styles.pad]}>Accueil indisponible, tire pour réessayer.</Text>
      )}

      {(saved || recent.length > 0) && (
        <Block>
          {saved && <ResumeCard saved={saved} />}
          {recent.length > 0 && (
            <Shelf
              tight={!saved}
              title="Écoutés récemment"
              action={
                <Pressable onPress={() => router.push('/recent')} hitSlop={8}>
                  <Text style={styles.more}>Tout afficher</Text>
                </Pressable>
              }
            >
              {recent.slice(0, 15).map((t, i) => (
                <TrackCard key={t.id} track={t} active={t.id === current?.id} onPress={() => playList(recent, i)} />
              ))}
            </Shelf>
          )}
        </Block>
      )}

      <Block title="Tout de suite">
        <QuickTiles daylist={day} mixes={quickMixes} recent={[]} />
      </Block>

      {(!!h?.releases?.length || unknown.length > 0) && (
        <Block>
          {!!h?.releases?.length && (
            <Shelf tight title="Sorties récentes" subtitle="Tes artistes, leurs proches et du neuf dans tes genres">
              {h.releases.map((a) => (
                <RecordTile key={a.mbid} album={a} width={150} />
              ))}
            </Shelf>
          )}
          {unknown.length > 0 && (
            <Shelf tight={!h?.releases?.length} title="À découvrir" subtitle="Que des artistes que tu n’écoutes pas">
              {unknown.map((m) => (
                <MixCard key={m.id} mix={m} />
              ))}
            </Shelf>
          )}
        </Block>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  pressed: { opacity: 0.85, transform: [{ scale: 0.98 }] },
  block: { marginTop: Spacing.xxl },
  banner: {
    marginHorizontal: Spacing.lg,
    marginTop: Spacing.md,
    aspectRatio: 5 / 2,
    borderRadius: Radius.md,
    backgroundColor: Colors.surface,
  },
  blockTitle: { color: Colors.text, ...Type.title, paddingHorizontal: Spacing.lg, marginBottom: Spacing.md },
  building: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    paddingHorizontal: Spacing.lg,
    marginTop: Spacing.xl,
  },
  hint: { color: Colors.textSecondary, ...Type.caption, lineHeight: 19, flex: 1 },
  error: { color: Colors.danger, ...Type.caption },
  pad: { paddingHorizontal: Spacing.lg, marginTop: Spacing.xl },
  more: { color: Colors.textSecondary, ...Type.caption, fontWeight: '700' },
  taste: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    marginHorizontal: Spacing.lg,
    marginBottom: Spacing.lg,
    padding: Spacing.lg,
    borderRadius: Radius.md,
    backgroundColor: Colors.surfaceHigh,
  },
  tasteTitle: { color: Colors.text, ...Type.headline },
  tasteText: { color: Colors.textSecondary, ...Type.caption, lineHeight: 18, marginTop: 4 },
  faces: { flexDirection: 'row' },
  face: { width: 40, height: 40, borderRadius: 20, borderWidth: 2, borderColor: Colors.background },
  resume: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    marginHorizontal: Spacing.lg,
    padding: Spacing.sm,
    paddingRight: Spacing.md,
    borderRadius: Radius.md,
    backgroundColor: Colors.surfaceHigh,
  },
  resumeCover: { width: 64, height: 64, borderRadius: Radius.sm, backgroundColor: Colors.surface },
  resumeKicker: { color: Colors.accent, ...Type.caption, fontWeight: '700' },
  resumeTitle: { color: Colors.text, ...Type.body, fontWeight: '700', marginTop: 2 },
  resumeArtist: { color: Colors.textSecondary, ...Type.caption },
  resumePlay: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: Colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
