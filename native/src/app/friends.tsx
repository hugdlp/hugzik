// Brique 6 : le fil des potes (decouvertes, en boucle, likes, albums notes). Jamais ses propres ecoutes.
import { useQuery } from '@tanstack/react-query';
import { RefreshControl, ScrollView } from 'react-native';

import { TrackCard } from '@/components/cards';
import { RecordTile, stars } from '@/components/rym';
import { Shelf } from '@/components/shelf';
import { EmptyState, Loading, Screen, TopBar, useChromeInset } from '@/components/ui';
import { Colors } from '@/constants/theme';
import { friendsFeed, type FeedTrack } from '@/lib/brain';
import { usePlayer } from '@/lib/player';

const day = (iso: string) => new Date(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });

function TrackShelf({
  title,
  subtitle,
  items,
  caption,
}: {
  title: string;
  subtitle: string;
  items: FeedTrack[];
  caption: (i: FeedTrack) => string;
}) {
  const { playList, current } = usePlayer();
  if (!items.length) return null;
  const tracks = items.map((i) => i.track);
  return (
    <Shelf title={title} subtitle={subtitle}>
      {items.map((it, i) => (
        <TrackCard
          key={`${it.who}-${it.track.id}`}
          track={it.track}
          caption={caption(it)}
          active={it.track.id === current?.id}
          onPress={() => playList(tracks, i)}
        />
      ))}
    </Shelf>
  );
}

export default function FriendsScreen() {
  const q = useQuery({ queryKey: ['brain', 'friends'], queryFn: friendsFeed, staleTime: 60_000 });
  const bottom = useChromeInset();
  const d = q.data;
  const empty = d && !d.discoveries.length && !d.loops.length && !d.likes.length && !d.ratings.length;

  return (
    <Screen>
      <TopBar title="Les potes" />
      {q.isLoading ? (
        <Loading />
      ) : q.isError ? (
        <EmptyState icon="exclamationmark.triangle" title="Fil indisponible" text={String(q.error.message)} />
      ) : (
        <ScrollView
          contentContainerStyle={{ paddingBottom: bottom }}
          refreshControl={
            <RefreshControl
              refreshing={q.isRefetching}
              onRefresh={() => void q.refetch()}
              tintColor={Colors.textSecondary}
            />
          }
        >
          {d && (
            <>
              <TrackShelf
                title="Ce qu’ils découvrent"
                subtitle="Un artiste écouté en entier pour la première fois cette semaine"
                items={d.discoveries}
                caption={(i) => `${i.who} · ${day(i.at)}`}
              />
              <TrackShelf
                title="En boucle"
                subtitle="Écoutés au moins 3 fois en 7 jours"
                items={d.loops}
                caption={(i) => `${i.who} · ${i.plays} écoutes`}
              />
              <TrackShelf
                title="Likés récemment"
                subtitle="Les cœurs des 30 derniers jours"
                items={d.likes}
                caption={(i) => `${i.who} · ${day(i.at)}`}
              />
              {!!d.ratings.length && (
                <Shelf title="Albums notés" subtitle="Leurs dernières notes">
                  {d.ratings.map((r) => (
                    <RecordTile
                      key={`${r.who}-${r.album.mbid}`}
                      album={{ ...r.album, why: `${r.who} · ${stars(r.rating)} ★` }}
                      width={150}
                    />
                  ))}
                </Shelf>
              )}
              {empty && (
                <EmptyState
                  icon="person.2"
                  title={d.friends === 0 ? 'Pas encore de potes' : 'Rien de neuf'}
                  text={
                    d.friends === 0
                      ? 'Pas encore de potes sur hugzik : invite-les avec scripts\\invite.ps1.'
                      : 'Rien de neuf chez les potes pour l’instant. Leurs découvertes, titres en boucle, likes et notes apparaîtront ici.'
                  }
                />
              )}
            </>
          )}
        </ScrollView>
      )}
    </Screen>
  );
}
