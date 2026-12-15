// Page de liste de titres (likes, recents, mix) : en-tete plein bord, actions (aleatoire, lecture), lignes de titres.
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { FlatList, RefreshControl, StyleSheet, View } from 'react-native';

import { TrackRow } from '@/components/track-row';
import { EmptyState, HeroHeader, IconButton, ListPlayButton, Loading, Screen, useChromeInset } from '@/components/ui';
import { Colors, Spacing } from '@/constants/theme';
import type { Track } from '@/lib/api';
import { usePlayer } from '@/lib/player';

/** Ce que l'en-tete affiche, eventuellement tire des donnees chargees (ex. la mosaique d'un mix). */
export type TrackListHero = {
  /** image floutee en fond de l'en-tete (et pochette si pas d'`art`) */
  image?: string | null;
  /** couleur de fond quand il n'y a pas d'image */
  tint?: string;
  kicker?: string;
  /** ligne sous le titre, avant le compteur de titres */
  meta?: string;
  /** remplace la pochette (tuile degradee, mosaique...) */
  art?: ReactNode;
};

type Props<T> = TrackListHero & {
  title: string;
  queryKey: readonly unknown[];
  load: () => Promise<T>;
  empty: string;
  /** titres des donnees chargees ; par defaut les donnees sont deja la liste */
  tracksOf?: (data: T) => Track[];
  /** complete l'en-tete a partir des donnees chargees */
  heroOf?: (data: T | undefined, tracks: Track[]) => TrackListHero;
  /** sous l'en-tete, avant les titres (ex. le choix Connu / Melange / Inconnu d'une radio) */
  below?: ReactNode;
  /** a la place de la liste vide pendant une construction cote cerveau */
  pending?: (data: T | undefined) => string | null;
};

function shuffled<X>(list: X[]): X[] {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function TrackListScreen<T = Track[]>({
  title,
  queryKey,
  load,
  empty,
  tracksOf,
  heroOf,
  below,
  pending,
  ...fixed
}: Props<T>) {
  const { playList, current } = usePlayer();
  const inset = useChromeInset();
  const q = useQuery({ queryKey, queryFn: load, staleTime: 0 });
  const tracks: Track[] = q.data === undefined ? [] : tracksOf ? tracksOf(q.data) : (q.data as unknown as Track[]);
  const hero = { ...fixed, ...heroOf?.(q.data, tracks) };
  const ids = tracks.map((t) => t.id);
  const count = tracks.length ? `${tracks.length} ${tracks.length > 1 ? 'titres' : 'titre'}` : undefined;
  const meta = [hero.meta, count].filter(Boolean).join(' · ') || undefined;

  const waiting = pending?.(q.data) ?? null;
  const header = (
    <>
      <HeroHeader image={hero.image} tint={hero.tint} kicker={hero.kicker} art={hero.art} title={title} meta={meta}>
        {tracks.length > 0 ? (
          <>
            <IconButton
              name="shuffle"
              size={24}
              color={Colors.textSecondary}
              label="Lecture aléatoire"
              onPress={() => playList(shuffled(tracks), 0)}
            />
            <View style={styles.flex} />
            <ListPlayButton ids={ids} onPlay={() => playList(tracks, 0)} />
          </>
        ) : null}
      </HeroHeader>
      {below}
    </>
  );

  return (
    <Screen top={false}>
      <FlatList
        data={q.isLoading || q.isError ? [] : tracks}
        keyExtractor={(t, i) => `${t.id}-${i}`}
        contentContainerStyle={{ paddingBottom: inset }}
        refreshControl={
          <RefreshControl
            refreshing={q.isRefetching}
            onRefresh={() => void q.refetch()}
            tintColor={Colors.textSecondary}
          />
        }
        ListHeaderComponent={header}
        renderItem={({ item, index }) => (
          // comme une playlist : on joue ce titre puis la suite de la liste
          <TrackRow track={item} active={item.id === current?.id} onPress={() => playList(tracks, index)} />
        )}
        ListEmptyComponent={
          q.isLoading ? (
            <Loading />
          ) : waiting ? (
            <Loading label={waiting} />
          ) : q.isError ? (
            <EmptyState icon="exclamationmark.triangle" text={`Impossible de charger : ${q.error.message}`} />
          ) : (
            <EmptyState icon="music.note" text={empty} />
          )
        }
        ListFooterComponent={<View style={styles.footer} />}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  footer: { height: Spacing.lg },
});
