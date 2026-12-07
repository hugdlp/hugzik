// Accueil « Pour toi » : raccourcis, daylist, mixes du jour, radio decouverte, rayons ListenBrainz, tes artistes.
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';

import { ArtistBubble, TrackCard } from '@/components/cards';
import { DaylistCard, QuickTiles } from '@/components/home-quick';
import { RadioCard } from '@/components/home-radio';
import { MixCard } from '@/components/mix-card';
import { Shelf } from '@/components/shelf';
import { Loading, useChromeInset } from '@/components/ui';
import { Colors, Spacing, Type } from '@/constants/theme';
import { daylist, forYou, mixes, recentTracks } from '@/lib/brain';
import { openArtistByName } from '@/lib/navigation';
import { usePlayer } from '@/lib/player';

/** `header` : en-tete et lueur, rendus dans le defilement (ils montent avec le contenu). */
export function ForYou({ header }: { header?: ReactNode }) {
  const q = useQuery({ queryKey: ['brain', 'for-you'], queryFn: () => forYou(), staleTime: 10 * 60_000 });
  const [refreshing, setRefreshing] = useState(false);
  const [opening, setOpening] = useState<string | null>(null);
  const { playList, current } = usePlayer();
  const bottom = useChromeInset();
  // construits en tache de fond par le cerveau la premiere fois du jour : on redemande tant que ca chauffe
  const mixQ = useQuery({
    queryKey: ['brain', 'mixes'],
    queryFn: mixes,
    staleTime: 30 * 60_000,
    refetchInterval: (query) => (query.state.data?.status === 'building' ? 5000 : false),
  });
  const dayQ = useQuery({
    queryKey: ['brain', 'daylist'],
    queryFn: daylist,
    staleTime: 15 * 60_000,
    refetchInterval: (query) => (query.state.data?.status === 'building' ? 5000 : false),
  });
  // meme cle que l'ecran « Écoutés récemment » : la tuile n'apparait que s'il y a des ecoutes
  const recentQ = useQuery({ queryKey: ['brain', 'recent'], queryFn: recentTracks, staleTime: 5 * 60_000 });
  const day = dayQ.data?.daylist;
  const mixList = mixQ.data?.mixes ?? [];
  const lbUser = q.data?.listenbrainz;

  const refresh = async () => {
    setRefreshing(true);
    try {
      await q.refetch();
      // reconstruit cote serveur (nouveaux mixes ListenBrainz)
      await forYou(true).then(() => q.refetch());
      await Promise.all([mixQ.refetch(), dayQ.refetch(), recentQ.refetch()]);
    } finally {
      setRefreshing(false);
    }
  };

  const openArtist = async (name: string) => {
    setOpening(name);
    await openArtistByName(name);
    setOpening(null);
  };

  return (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      contentContainerStyle={{ paddingBottom: bottom }}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={Colors.textSecondary} />}
    >
      {header}

      <QuickTiles daylist={day} mixes={mixList} recent={recentQ.data ?? []} />

      {day && <DaylistCard day={day} />}

      {(mixQ.data?.status === 'building' || dayQ.data?.status === 'building') && (
        <View style={styles.building}>
          <ActivityIndicator color={Colors.textSecondary} />
          <Text style={styles.hint}>On prépare tes mixes du jour…</Text>
        </View>
      )}
      {!!mixList.length && (
        <Shelf title="Tes mixes" subtitle="Renouvelés chaque jour : tes titres et un peu de neuf">
          {mixList.map((m) => (
            <MixCard key={m.id} mix={m} />
          ))}
        </Shelf>
      )}

      <RadioCard lbUser={lbUser} />

      {q.isLoading && <Loading />}
      {q.isError && <Text style={[styles.error, styles.pad]}>Pour toi indisponible : {String(q.error.message)}</Text>}

      {q.data?.sections.map((s) => (
        <Shelf key={s.id} title={s.title} subtitle={s.subtitle}>
          {s.tracks.map((t, i) => (
            <TrackCard key={t.id} track={t} active={t.id === current?.id} onPress={() => playList(s.tracks, i)} />
          ))}
        </Shelf>
      ))}

      {lbUser && q.data && q.data.sections.length === 0 && (
        <Text style={[styles.hint, styles.pad]}>
          ListenBrainz calcule tes mixes à partir de tes écoutes (Daily Jams chaque jour, Weekly le lundi). Importe ton
          historique Spotify dans les réglages pour qu’ils arrivent plus vite.
        </Text>
      )}

      {!!q.data?.artists.length && (
        <Shelf title="Tes artistes" subtitle="D’après tes écoutes et tes likes">
          {q.data.artists.map((a) => (
            <ArtistBubble key={a.name} name={a.name} loading={opening === a.name} onPress={() => openArtist(a.name)} />
          ))}
        </Shelf>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  building: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    paddingHorizontal: Spacing.lg,
    marginTop: Spacing.xl,
  },
  hint: { color: Colors.textSecondary, ...Type.caption, lineHeight: 19 },
  error: { color: Colors.danger, ...Type.caption },
  pad: { paddingHorizontal: Spacing.lg, marginTop: Spacing.xl },
});
