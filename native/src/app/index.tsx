// Ecran principal : recherche (la page « pour toi » viendra avec la brique reco).
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { MiniPlayer } from '@/components/mini-player';
import { TrackRow } from '@/components/track-row';
import { Colors, Radius } from '@/constants/theme';
import { searchTracks } from '@/lib/api';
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

  const search = useQuery({
    queryKey: ['search', q],
    queryFn: ({ signal }) => searchTracks(q, signal),
    enabled: q.length >= 2,
  });

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <Text style={styles.heading}>hugzik</Text>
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
          <Text style={[styles.center, styles.hint]}>Cherche un titre pour lancer la musique.</Text>
        ) : (
          <FlatList
            data={search.data ?? []}
            keyExtractor={(t) => t.id}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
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
  heading: { color: Colors.text, fontSize: 28, fontWeight: '800', paddingHorizontal: 16, paddingTop: 8 },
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
  center: { marginTop: 40, alignSelf: 'center', textAlign: 'center', paddingHorizontal: 24 },
  hint: { color: Colors.textSecondary },
  error: { color: Colors.danger },
});
