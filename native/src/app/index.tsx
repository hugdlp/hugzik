// Ecran principal : recherche (la page « pour toi » viendra avec la brique reco).
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ArtistBubble } from '@/components/cards';
import { ForYou } from '@/components/for-you';
import { MiniPlayer } from '@/components/mini-player';
import { Shelf } from '@/components/shelf';
import { TrackRow } from '@/components/track-row';
import { Colors, Radius } from '@/constants/theme';
import { hasMusicAccess, searchArtists, searchTracks } from '@/lib/api';
import { useLibrary } from '@/lib/library';
import { usePlayer } from '@/lib/player';

function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setV(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return v;
}

export default function SearchScreen() {
  const [text, setText] = useState('');
  const q = useDebounced(text.trim(), 350);
  const { playList, current } = usePlayer();
  const { user, ready } = useLibrary();

  const search = useQuery({
    queryKey: ['search', q],
    queryFn: ({ signal }) => searchTracks(q, signal),
    enabled: q.length >= 2,
  });
  const artists = useQuery({
    queryKey: ['search-artists', q],
    queryFn: () => searchArtists(q),
    enabled: q.length >= 2,
  });

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <View style={styles.top}>
        <Text style={styles.heading}>hugzik</Text>
        {user && (
          <>
            <Pressable onPress={() => router.push('/friends')} hitSlop={10} accessibilityLabel="Les potes">
              <SymbolView name="person.2" tintColor={Colors.text} size={22} />
            </Pressable>
            <Pressable onPress={() => router.push('/explore')} hitSlop={10} accessibilityLabel="Explorer les genres">
              <SymbolView name="safari" tintColor={Colors.text} size={22} />
            </Pressable>
            <Pressable onPress={() => router.push('/likes')} hitSlop={10} accessibilityLabel="Titres likés">
              <SymbolView name="heart" tintColor={Colors.text} size={22} />
            </Pressable>
            <Pressable onPress={() => router.push('/recent')} hitSlop={10} accessibilityLabel="Écoutés récemment">
              <SymbolView name="clock.arrow.circlepath" tintColor={Colors.text} size={22} />
            </Pressable>
          </>
        )}
        <Pressable onPress={() => router.push('/settings')} hitSlop={10} accessibilityLabel="Réglages">
          <SymbolView
            name={user ? 'person.crop.circle' : 'person.crop.circle.badge.plus'}
            tintColor={Colors.text}
            size={24}
          />
        </Pressable>
      </View>
      <TextInput
        value={text}
        onChangeText={setText}
        placeholder="Titres, artistes…"
        placeholderTextColor={Colors.textSecondary}
        style={styles.input}
        returnKeyType="search"
        autoCorrect={false}
        clearButtonMode="while-editing"
      />
      <View style={styles.list}>
        {search.isFetching && !search.data ? (
          <ActivityIndicator style={styles.center} color={Colors.textSecondary} />
        ) : search.isError ? (
          <Text style={[styles.center, styles.error]}>Recherche impossible : {String(search.error.message)}</Text>
        ) : q.length < 2 ? (
          user ? (
            <ForYou />
          ) : hasMusicAccess() || !ready ? (
            <Text style={[styles.center, styles.hint]}>Cherche un titre pour lancer la musique.</Text>
          ) : (
            // build des potes : rien ne marche sans le jeton de l'invitation
            <View style={styles.welcome}>
              <Text style={styles.welcomeTitle}>Bienvenue sur hugzik</Text>
              <Text style={styles.hint}>
                Ouvre le lien d’invitation que t’a envoyé Hugo, ou colle ton jeton dans les réglages.
              </Text>
              <Pressable style={styles.welcomeButton} onPress={() => router.push('/settings')}>
                <Text style={styles.welcomeButtonText}>Coller mon jeton</Text>
              </Pressable>
            </View>
          )
        ) : (
          <FlatList
            data={search.data ?? []}
            keyExtractor={(t) => t.id}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            ListHeaderComponent={
              artists.data?.length ? (
                <View style={styles.artists}>
                  <Shelf title="Artistes">
                    {artists.data.slice(0, 8).map((a) => (
                      <ArtistBubble
                        key={a.id}
                        name={a.name}
                        image={a.thumb || a.art}
                        onPress={() => router.push({ pathname: '/artist/[id]', params: { id: a.id } })}
                      />
                    ))}
                  </Shelf>
                  <Text style={styles.sectionTitle}>Titres</Text>
                </View>
              ) : undefined
            }
            renderItem={({ item, index }) => (
              <TrackRow
                track={item}
                active={item.id === current?.id}
                // un titre de la recherche lance ce titre puis sa radio (pas le reste des resultats)
                onPress={() => playList([item], 0)}
              />
            )}
            ListEmptyComponent={<Text style={[styles.center, styles.hint]}>Aucun résultat.</Text>}
          />
        )}
      </View>
      <MiniPlayer />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Colors.background },
  top: { flexDirection: 'row', alignItems: 'center', gap: 20, paddingHorizontal: 16, paddingTop: 8 },
  heading: { flex: 1, color: Colors.text, fontSize: 28, fontWeight: '800' },
  welcome: { margin: 24, marginTop: 48, gap: 12 },
  welcomeTitle: { color: Colors.text, fontSize: 24, fontWeight: '800' },
  welcomeButton: {
    marginTop: 8,
    paddingVertical: 13,
    borderRadius: 999,
    backgroundColor: Colors.accent,
    alignItems: 'center',
  },
  welcomeButtonText: { color: Colors.onAccent, fontWeight: '800' },
  input: {
    marginHorizontal: 16,
    marginVertical: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: Radius.md,
    backgroundColor: Colors.surfaceHigh,
    color: Colors.text,
    fontSize: 16,
  },
  list: { flex: 1 },
  artists: { marginTop: -24 },
  sectionTitle: {
    color: Colors.text,
    fontSize: 20,
    fontWeight: '800',
    paddingHorizontal: 16,
    marginTop: 20,
    marginBottom: 4,
  },
  center: { marginTop: 40, alignSelf: 'center', textAlign: 'center', paddingHorizontal: 24 },
  hint: { color: Colors.textSecondary },
  error: { color: Colors.danger },
});
