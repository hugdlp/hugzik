// Brique 6 : le fil des potes (decouvertes, en boucle, likes, albums notes). Jamais ses propres ecoutes.
import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { TrackCard } from '@/components/cards';
import { MiniPlayer } from '@/components/mini-player';
import { RecordTile, stars } from '@/components/rym';
import { Shelf } from '@/components/shelf';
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
  const d = q.data;
  const empty = d && !d.discoveries.length && !d.loops.length && !d.likes.length && !d.ratings.length;

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <View style={styles.top}>
        <Pressable onPress={() => router.back()} hitSlop={12}>
          <SymbolView name="chevron.left" tintColor={Colors.text} size={22} />
        </Pressable>
        <Text style={styles.heading}>Les potes</Text>
      </View>
      {q.isLoading ? (
        <ActivityIndicator style={styles.loading} color={Colors.textSecondary} />
      ) : q.isError ? (
        <Text style={styles.empty}>Fil indisponible : {String(q.error.message)}</Text>
      ) : (
        <ScrollView
          contentContainerStyle={styles.content}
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
                title="Ce qu'ils découvrent"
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
                    />
                  ))}
                </Shelf>
              )}
              {empty && (
                <Text style={styles.empty}>
                  {d.friends === 0
                    ? 'Pas encore de potes sur hugzik : invite-les avec scripts\\invite.ps1.'
                    : 'Rien de neuf chez les potes pour l’instant. Leurs découvertes, titres en boucle, likes et notes apparaîtront ici.'}
                </Text>
              )}
            </>
          )}
        </ScrollView>
      )}
      <MiniPlayer />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Colors.background },
  top: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 16, paddingVertical: 8 },
  heading: { flex: 1, color: Colors.text, fontSize: 24, fontWeight: '800' },
  content: { paddingBottom: 24 },
  loading: { marginTop: 40 },
  empty: { color: Colors.textSecondary, textAlign: 'center', paddingHorizontal: 32, marginTop: 40, lineHeight: 20 },
});
