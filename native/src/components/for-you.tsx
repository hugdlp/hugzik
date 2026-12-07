// Accueil facon Spotify : raccourcis, ecoutes recentes, Daily Mix, daylist, mix par artiste, mix par genre, radios,
// rayons ListenBrainz et tes artistes. Les cartes viennent de /brain/home (rapide) ; les titres d'un mix se
// chargent a son ouverture. Peu d'historique : on propose (une fois d'office) de choisir ses artistes.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useQuery } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import type { ReactNode } from 'react';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';

import { ArtistBubble, TrackCard } from '@/components/cards';
import { DaylistCard, QuickTiles } from '@/components/home-quick';
import { RadioStations } from '@/components/home-radio';
import { RecordTile } from '@/components/rym';
import { MixCard } from '@/components/mix-card';
import { Shelf } from '@/components/shelf';
import { useChromeInset } from '@/components/ui';
import { Colors, Radius, Spacing, tintGradient, Type } from '@/constants/theme';
import { daylist, forYou, home, recentTracks, type Mix, type TasteArtist } from '@/lib/brain';
import { openArtistByName } from '@/lib/navigation';
import { usePlayer } from '@/lib/player';

const TASTE_ASKED = 'hugzik.tasteAsked';

function MixShelf({ title, subtitle, mixes }: { title: string; subtitle?: string; mixes?: Mix[] }) {
  if (!mixes?.length) return null;
  return (
    <Shelf title={title} subtitle={subtitle}>
      {mixes.map((m) => (
        <MixCard key={m.id} mix={m} />
      ))}
    </Shelf>
  );
}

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

/** `header` : en-tete et lueur, rendus dans le defilement (ils montent avec le contenu). */
export function ForYou({ header }: { header?: ReactNode }) {
  const q = useQuery({ queryKey: ['brain', 'for-you'], queryFn: () => forYou(), staleTime: 10 * 60_000 });
  const [refreshing, setRefreshing] = useState(false);
  const [opening, setOpening] = useState<string | null>(null);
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
  const h = homeQ.data;
  const day = dayQ.data?.daylist;
  const recent = recentQ.data ?? [];
  const lbUser = q.data?.listenbrainz;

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
      await forYou(true);
      await Promise.all([q.refetch(), homeQ.refetch(), dayQ.refetch(), recentQ.refetch()]);
    } finally {
      setRefreshing(false);
    }
  };

  const openArtist = async (a: TasteArtist) => {
    if (a.artistId) {
      router.push({ pathname: '/artist/[id]', params: { id: a.artistId } });
      return;
    }
    setOpening(a.name);
    await openArtistByName(a.name);
    setOpening(null);
  };

  const quickMixes = [...(h?.dailyMixes ?? []), ...(h?.artistMixes ?? [])];
  const artists = h?.artists?.length
    ? h.artists
    : (q.data?.artists ?? []).map((a): TasteArtist => ({ name: a.name, artistId: null, thumb: null }));

  return (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{ paddingBottom: bottom }}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={Colors.textSecondary} />}
    >
      {header}

      {needsTaste && <TasteCard artists={h?.artists ?? []} />}

      <QuickTiles daylist={day} mixes={quickMixes} recent={recent} />

      {h?.status === 'building' && (
        <View style={styles.building}>
          <ActivityIndicator color={Colors.textSecondary} />
          <Text style={styles.hint}>On prépare ton accueil (une dizaine de secondes la première fois)…</Text>
        </View>
      )}
      {h?.status === 'error' && (
        <Text style={[styles.error, styles.pad]}>Accueil indisponible, tire pour réessayer.</Text>
      )}

      {recent.length > 0 && (
        <Shelf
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

      <MixShelf
        title="Tes Daily Mix"
        subtitle="Tes artistes groupés par genre, et un peu de neuf"
        mixes={h?.dailyMixes}
      />

      {day && <DaylistCard day={day} />}

      {!!h?.releases?.length && (
        <Shelf title="Sorties récentes" subtitle="Tes artistes, leurs proches et du neuf dans tes genres">
          {h.releases.map((a) => (
            <RecordTile key={a.mbid} album={a} width={150} />
          ))}
        </Shelf>
      )}

      <MixShelf
        title="Mix par artiste"
        subtitle="Un artiste que tu écoutes et ceux qui lui ressemblent"
        mixes={h?.artistMixes}
      />
      <MixShelf title="Mix par genre" subtitle="Les genres qui reviennent dans tes écoutes" mixes={h?.genreMixes} />

      <RadioStations lbUser={lbUser} artists={artists.map((a) => a.name)} hasRecs={!!q.data?.sections.length} />

      {q.data?.sections.map((s) => (
        <Shelf key={s.id} title={s.title} subtitle={s.subtitle}>
          {s.tracks.map((t, i) => (
            <TrackCard key={t.id} track={t} active={t.id === current?.id} onPress={() => playList(s.tracks, i)} />
          ))}
        </Shelf>
      ))}

      {artists.length > 0 && (
        <Shelf
          title="Tes artistes"
          action={
            <Pressable onPress={() => router.push('/taste')} hitSlop={8}>
              <Text style={styles.more}>Modifier</Text>
            </Pressable>
          }
        >
          {artists.map((a) => (
            <ArtistBubble
              key={a.name}
              name={a.name}
              image={a.thumb ?? undefined}
              loading={opening === a.name}
              onPress={() => void openArtist(a)}
            />
          ))}
        </Shelf>
      )}
      {q.isError && <Text style={[styles.error, styles.pad]}>Pour toi indisponible : {String(q.error.message)}</Text>}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  pressed: { opacity: 0.85, transform: [{ scale: 0.98 }] },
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
});
