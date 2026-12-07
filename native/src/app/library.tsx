// Onglet Bibliotheque : titres likes, recents, mixes, potes, classements ; filtres Artistes et Albums.
import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text } from 'react-native';

import { IconArt, InitialArt, LikedArt, MixArt } from '@/components/library-art';
import { LIBRARY_ART, LibraryRow } from '@/components/library-row';
import { openMix } from '@/components/mix-card';
import { Chip, EmptyState, Loading, Screen, TabHeader, useChromeInset } from '@/components/ui';
import { Colors, Radius, Spacing, Type } from '@/constants/theme';
import { charts, forYou, likedTracks, mixes } from '@/lib/brain';
import { useLibrary } from '@/lib/library';
import { openArtistByName } from '@/lib/navigation';

type Filter = 'playlists' | 'artists' | 'albums';

const FILTERS: { key: Filter; label: string }[] = [
  { key: 'playlists', label: 'Playlists' },
  { key: 'artists', label: 'Artistes' },
  { key: 'albums', label: 'Albums' },
];

const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`;

/** Note en demi-etoiles (1 a 10) -> « ★ 4,5 ». */
const stars = (r: number) => `★ ${(r / 2).toLocaleString('fr-FR', { maximumFractionDigits: 1 })}`;

export default function LibraryTab() {
  const { ready, user } = useLibrary();
  const [filter, setFilter] = useState<Filter>('playlists');
  const inset = useChromeInset();

  const avatar = user ? (
    <Pressable
      onPress={() => router.push('/settings')}
      accessibilityLabel="Réglages du compte"
      hitSlop={8}
      style={({ pressed }) => pressed && styles.pressed}
    >
      <InitialArt name={user.name} size={32} />
    </Pressable>
  ) : undefined;

  return (
    <Screen>
      <TabHeader title="Bibliothèque" left={avatar} />
      {!ready ? (
        <Loading />
      ) : !user ? (
        <EmptyState
          icon="books.vertical"
          title="Ta bibliothèque t’attend"
          text="Connecte-toi pour retrouver tes titres likés, tes écoutes récentes, tes mixes et tes albums notés."
          action={
            <Pressable
              onPress={() => router.push('/settings')}
              style={({ pressed }) => [styles.cta, pressed && styles.pressed]}
            >
              <Text style={styles.ctaText}>Se connecter</Text>
            </Pressable>
          }
        />
      ) : (
        <>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.chipsBar}
            contentContainerStyle={styles.chips}
          >
            {FILTERS.map((f) => (
              <Chip key={f.key} label={f.label} active={filter === f.key} onPress={() => setFilter(f.key)} />
            ))}
          </ScrollView>
          {filter === 'playlists' ? (
            <Playlists inset={inset} />
          ) : filter === 'artists' ? (
            <Artists inset={inset} />
          ) : (
            <Albums inset={inset} />
          )}
        </>
      )}
    </Screen>
  );
}

function Playlists({ inset }: { inset: number }) {
  const likes = useQuery({ queryKey: ['brain', 'likes'], queryFn: likedTracks });
  // construits en tache de fond par le cerveau la premiere fois du jour : on redemande tant que ca chauffe
  const mixQ = useQuery({
    queryKey: ['brain', 'mixes'],
    queryFn: mixes,
    staleTime: 30 * 60_000,
    refetchInterval: (query) => (query.state.data?.status === 'building' ? 5000 : false),
  });
  const [refreshing, setRefreshing] = useState(false);
  const refresh = async () => {
    setRefreshing(true);
    try {
      await Promise.all([likes.refetch(), mixQ.refetch()]);
    } finally {
      setRefreshing(false);
    }
  };
  const mixList = mixQ.data?.mixes ?? [];
  const likedCount = likes.data?.length;

  return (
    <ScrollView
      contentContainerStyle={{ paddingBottom: inset }}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={Colors.textSecondary} />}
    >
      <LibraryRow
        title="Titres likés"
        subtitle={likedCount != null ? `Playlist · ${plural(likedCount, 'titre', 'titres')}` : 'Playlist'}
        art={<LikedArt size={LIBRARY_ART} />}
        onPress={() => router.push('/likes')}
      />
      <LibraryRow
        title="Écoutés récemment"
        subtitle="Playlist · ton historique"
        art={<IconArt icon="clock.fill" size={LIBRARY_ART} />}
        onPress={() => router.push('/recent')}
      />

      <Text style={styles.group}>Tes mixes</Text>
      {mixList.map((m) => (
        <LibraryRow
          key={m.id}
          title={m.title}
          subtitle={`Mix · ${m.subtitle}`}
          art={<MixArt mix={m} size={LIBRARY_ART} />}
          onPress={() => openMix(m)}
        />
      ))}
      {mixQ.isLoading || mixQ.data?.status === 'building' ? (
        <Text style={styles.note}>Tes mixes du jour se préparent…</Text>
      ) : mixQ.isError || mixQ.data?.status === 'error' ? (
        <Text style={styles.note}>Impossible de charger tes mixes pour l’instant.</Text>
      ) : mixList.length === 0 ? (
        <Text style={styles.note}>Écoute quelques titres : tes mixes apparaîtront ici.</Text>
      ) : null}

      <Text style={styles.group}>Explorer</Text>
      <LibraryRow
        title="Les potes"
        subtitle="Leurs découvertes, leurs boucles, leurs notes"
        art={<IconArt icon="person.2.fill" size={LIBRARY_ART} />}
        onPress={() => router.push('/friends')}
      />
      <LibraryRow
        title="Classements"
        subtitle="Les albums les mieux notés"
        art={<IconArt icon="chart.bar.fill" size={LIBRARY_ART} />}
        onPress={() => router.push('/charts')}
      />
      <LibraryRow
        title="Chemin entre deux titres"
        subtitle="Un fondu sonore d’un titre à l’autre"
        art={<IconArt icon="point.topleft.down.to.point.bottomright.curvepath" size={LIBRARY_ART} />}
        onPress={() => router.push('/path')}
      />
    </ScrollView>
  );
}

function Artists({ inset }: { inset: number }) {
  const q = useQuery({ queryKey: ['brain', 'for-you'], queryFn: () => forYou(), staleTime: 10 * 60_000 });
  const [opening, setOpening] = useState<string | null>(null);
  const open = async (name: string) => {
    setOpening(name);
    try {
      await openArtistByName(name);
    } finally {
      setOpening(null);
    }
  };
  const artists = q.data?.artists ?? [];

  return (
    <ScrollView
      contentContainerStyle={{ paddingBottom: inset }}
      refreshControl={
        <RefreshControl
          refreshing={q.isRefetching}
          onRefresh={() => void q.refetch()}
          tintColor={Colors.textSecondary}
        />
      }
    >
      {q.isLoading ? (
        <Loading />
      ) : q.isError ? (
        <EmptyState icon="exclamationmark.triangle" text={`Impossible de charger tes artistes : ${q.error.message}`} />
      ) : artists.length === 0 ? (
        <EmptyState icon="music.mic" text="Écoute quelques titres : tes artistes apparaîtront ici." />
      ) : (
        artists.map((a) => (
          <LibraryRow
            key={a.name}
            title={a.name}
            subtitle="Artiste"
            art={<InitialArt name={a.name} size={LIBRARY_ART} />}
            loading={opening === a.name}
            onPress={() => void open(a.name)}
          />
        ))
      )}
    </ScrollView>
  );
}

function Albums({ inset }: { inset: number }) {
  const q = useQuery({ queryKey: ['brain', 'charts', 'me'], queryFn: () => charts({ who: 'me' }) });
  const albums = q.data ?? [];

  return (
    <ScrollView
      contentContainerStyle={{ paddingBottom: inset }}
      refreshControl={
        <RefreshControl
          refreshing={q.isRefetching}
          onRefresh={() => void q.refetch()}
          tintColor={Colors.textSecondary}
        />
      }
    >
      {q.isLoading ? (
        <Loading />
      ) : q.isError ? (
        <EmptyState icon="exclamationmark.triangle" text={`Impossible de charger tes albums : ${q.error.message}`} />
      ) : albums.length === 0 ? (
        <EmptyState icon="star" text="Note un album depuis sa page : il rejoindra ta bibliothèque." />
      ) : (
        albums.map((a) => {
          const rating = a.myRating ?? null;
          const parts = ['Album', a.artist, a.year ? String(a.year) : null, rating ? stars(rating) : null];
          return (
            <LibraryRow
              key={a.mbid}
              title={a.title}
              subtitle={parts.filter(Boolean).join(' · ')}
              image={a.cover}
              onPress={() => router.push({ pathname: '/record/[mbid]', params: { mbid: a.mbid } })}
            />
          );
        })
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  pressed: { opacity: 0.6 },
  chipsBar: { flexGrow: 0 },
  chips: { gap: Spacing.sm, paddingHorizontal: Spacing.lg, paddingBottom: Spacing.md },
  group: {
    color: Colors.text,
    ...Type.section,
    paddingHorizontal: Spacing.lg,
    marginTop: Spacing.xl,
    marginBottom: Spacing.sm,
  },
  note: { color: Colors.textSecondary, ...Type.caption, paddingHorizontal: Spacing.lg, paddingVertical: Spacing.sm },
  cta: {
    marginTop: Spacing.sm,
    paddingHorizontal: Spacing.xl,
    paddingVertical: Spacing.md,
    borderRadius: Radius.pill,
    backgroundColor: Colors.accent,
  },
  ctaText: { color: Colors.onAccent, ...Type.headline },
});
