// Accueil « Pour toi » : radio a curseur de decouverte, mixes et recos ListenBrainz, tes artistes.
import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useState } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { ArtistBubble, TrackCard } from '@/components/cards';
import { MixCard, openMix } from '@/components/mix-card';
import { DiscoverySlider, useRadio } from '@/components/discovery';
import { Shelf } from '@/components/shelf';
import { Colors, Radius } from '@/constants/theme';
import { artistPrompt, daylist, forYou, mixes } from '@/lib/brain';
import { openArtistByName } from '@/lib/navigation';
import { usePlayer } from '@/lib/player';

function promptOf(text: string): string {
  const t = text.trim();
  // « #shoegaze » = un genre (tag MusicBrainz), sinon un artiste
  return t.startsWith('#') ? `tag:(${t.slice(1).trim()})` : artistPrompt(t);
}

export function ForYou() {
  const q = useQuery({ queryKey: ['brain', 'for-you'], queryFn: () => forYou(), staleTime: 10 * 60_000 });
  const [refreshing, setRefreshing] = useState(false);
  const [text, setText] = useState('');
  const [opening, setOpening] = useState<string | null>(null);
  const { playList, current } = usePlayer();
  const radio = useRadio();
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
  const day = dayQ.data?.daylist;
  const lbUser = q.data?.listenbrainz;

  const refresh = async () => {
    setRefreshing(true);
    try {
      await q.refetch();
      // reconstruit cote serveur (nouveaux mixes ListenBrainz)
      await forYou(true).then(() => q.refetch());
      await Promise.all([mixQ.refetch(), dayQ.refetch()]);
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
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={Colors.textSecondary} />}>
      {day && (
        <Pressable style={styles.daylist} onPress={() => openMix(day)}>
          <View style={styles.daylistTexts}>
            <Text style={styles.daylistKicker}>
              Ta daylist · jusqu’à {day.endsAt ? new Date(day.endsAt).getHours() : ''} h
            </Text>
            <Text style={styles.daylistTitle}>{day.title}</Text>
            <Text style={styles.hint}>{day.tracks.length} titres</Text>
          </View>
          <Pressable style={styles.daylistPlay} onPress={() => playList(day.tracks, 0)} accessibilityLabel="Lire la daylist">
            <SymbolView name="play.fill" tintColor={Colors.onAccent} size={22} />
          </Pressable>
        </Pressable>
      )}
      {(mixQ.data?.status === 'building' || dayQ.data?.status === 'building') && (
        <View style={[styles.row, styles.pad, styles.building]}>
          <ActivityIndicator color={Colors.textSecondary} />
          <Text style={styles.hint}>On prépare tes mixes du jour…</Text>
        </View>
      )}
      {!!mixQ.data?.mixes?.length && (
        <Shelf title="Tes mixes" subtitle="Renouvelés chaque jour : tes titres et un peu de neuf">
          {mixQ.data.mixes.map((m) => (
            <MixCard key={m.id} mix={m} />
          ))}
        </Shelf>
      )}

      <View style={[styles.card, styles.spaced]}>
        <Text style={styles.cardTitle}>Radio découverte</Text>
        <DiscoverySlider />
        {lbUser ? (
          <>
            <View style={styles.row}>
              <Pressable style={styles.pill} onPress={() => radio.start(`stats:${lbUser}`)}>
                <Text style={styles.pillText}>Ma radio</Text>
              </Pressable>
              <Pressable style={styles.pill} onPress={() => radio.start(`recs:${lbUser}`)}>
                <Text style={styles.pillText}>Mes recos</Text>
              </Pressable>
            </View>
            <TextInput
              value={text}
              onChangeText={setText}
              placeholder="Un artiste, ou #shoegaze pour un genre"
              placeholderTextColor={Colors.textSecondary}
              style={styles.input}
              returnKeyType="go"
              autoCorrect={false}
              onSubmitEditing={() => text.trim() && radio.start(promptOf(text))}
            />
            {radio.loading && (
              <View style={styles.row}>
                <ActivityIndicator color={Colors.textSecondary} />
                <Text style={styles.hint}>On prépare ta radio…</Text>
              </View>
            )}
            {radio.error && <Text style={styles.error}>{radio.error}</Text>}
          </>
        ) : (
          <>
            <Text style={styles.hint}>
              Relie ton compte ListenBrainz pour la radio, tes mixes de la semaine et tes recos.
            </Text>
            <Pressable style={styles.pill} onPress={() => router.push('/settings')}>
              <Text style={styles.pillText}>Ouvrir les réglages</Text>
            </Pressable>
          </>
        )}
      </View>

      {q.isLoading && <ActivityIndicator style={styles.loading} color={Colors.textSecondary} />}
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
  content: { paddingBottom: 24 },
  daylist: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginHorizontal: 16,
    marginBottom: 4,
    padding: 18,
    borderRadius: Radius.lg,
    backgroundColor: Colors.accent + '26',
    borderWidth: 1,
    borderColor: Colors.accent + '66',
  },
  daylistTexts: { flex: 1, minWidth: 0, gap: 4 },
  daylistKicker: { color: Colors.accent, fontWeight: '800', fontSize: 12, textTransform: 'uppercase' },
  daylistTitle: { color: Colors.text, fontSize: 22, fontWeight: '900' },
  daylistPlay: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: Colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  building: { marginTop: 16 },
  spaced: { marginTop: 24 },
  card: { marginHorizontal: 16, padding: 16, borderRadius: Radius.lg, backgroundColor: Colors.surface, gap: 12 },
  cardTitle: { color: Colors.text, fontSize: 20, fontWeight: '800' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  pill: {
    flex: 1,
    paddingVertical: 11,
    borderRadius: 999,
    backgroundColor: Colors.accent,
    alignItems: 'center',
  },
  pillText: { color: Colors.onAccent, fontWeight: '700' },
  input: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: Radius.md,
    backgroundColor: Colors.surfaceHigh,
    color: Colors.text,
    fontSize: 15,
  },
  hint: { color: Colors.textSecondary, fontSize: 14, lineHeight: 20 },
  error: { color: Colors.danger },
  pad: { paddingHorizontal: 16, marginTop: 24 },
  loading: { marginTop: 32 },
});
