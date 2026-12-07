// « Choisis des artistes que tu aimes » (comme a l'arrivee sur Spotify) : bulles rondes sur 3 colonnes, recherche en
// haut. Toucher un artiste le choisit et glisse juste apres lui quelques artistes qui lui ressemblent. Les choix
// nourrissent l'accueil (Daily Mix, mix par artiste et par genre) tant que l'historique d'ecoute est mince.
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BackButton, Loading } from '@/components/ui';
import { Colors, Radius, Spacing, Type } from '@/constants/theme';
import { searchArtists } from '@/lib/api';
import { setTaste, taste, tasteSuggestions, type TasteArtist } from '@/lib/brain';

const COLUMNS = 3;
const MIN = 3;
const key = (name: string) => name.trim().toLowerCase();

function Bubble({
  artist,
  size,
  selected,
  loading,
  onPress,
}: {
  artist: TasteArtist;
  size: number;
  selected: boolean;
  loading?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: selected }}
      accessibilityLabel={artist.name}
      style={({ pressed }) => [styles.bubble, { width: size }, pressed && styles.pressed]}
    >
      <View style={[styles.round, { width: size - 12, height: size - 12, borderRadius: (size - 12) / 2 }]}>
        {artist.thumb ? (
          <Image source={artist.thumb} style={StyleSheet.absoluteFill} contentFit="cover" transition={150} />
        ) : (
          <Text style={styles.initial}>{artist.name.slice(0, 1).toUpperCase()}</Text>
        )}
        {selected && <View style={styles.dim} />}
        {loading && <ActivityIndicator color={Colors.text} />}
      </View>
      {selected && (
        <View style={styles.check}>
          <SymbolView name="checkmark" tintColor={Colors.onAccent} size={14} weight="bold" />
        </View>
      )}
      <Text numberOfLines={2} style={[styles.name, selected && styles.nameOn]}>
        {artist.name}
      </Text>
    </Pressable>
  );
}

export default function TasteScreen() {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const size = Math.floor((width - Spacing.lg * 2) / COLUMNS);
  const queryClient = useQueryClient();

  const saved = useQuery({ queryKey: ['brain', 'taste'], queryFn: taste });
  const starters = useQuery({
    queryKey: ['brain', 'taste-starters'],
    queryFn: () => tasteSuggestions(null, []),
    staleTime: 24 * 3600_000,
  });

  // la grille : choix deja faits d'abord, puis les portes d'entree ; les similaires s'inserent apres leur artiste
  const [grid, setGrid] = useState<TasteArtist[]>([]);
  const [picked, setPicked] = useState<Map<string, TasteArtist>>(new Map());
  const [expanding, setExpanding] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const expanded = useRef(new Set<string>());

  // premier rendu avec les donnees : on remplit la grille (mise a jour pendant le rendu, motif React autorise)
  const [ready, setReady] = useState(false);
  if (!ready && saved.data && starters.data) {
    const mine = saved.data.artists;
    const seen = new Set(mine.map((a) => key(a.name)));
    setReady(true);
    setPicked(new Map(mine.map((a) => [key(a.name), a])));
    setGrid([...mine, ...starters.data.filter((a) => !seen.has(key(a.name)))]);
  }

  const search = useQuery({
    queryKey: ['taste-search', q.trim()],
    queryFn: async () => {
      const found = await searchArtists(q.trim());
      return found.slice(0, 12).map((a): TasteArtist => ({ name: a.name, artistId: a.id, thumb: a.thumb || null }));
    },
    enabled: q.trim().length >= 2,
    staleTime: 10 * 60_000,
  });

  const toggle = async (a: TasteArtist) => {
    const k = key(a.name);
    const next = new Map(picked);
    if (next.has(k)) {
      next.delete(k);
      setPicked(next);
      return;
    }
    next.set(k, a);
    setPicked(next);
    // choisi depuis la recherche : il rejoint la grille, en tete
    setGrid((g) => (g.some((x) => key(x.name) === k) ? g : [a, ...g]));
    if (q) setQ('');
    if (expanded.current.has(k)) return;
    expanded.current.add(k);
    setExpanding(k);
    try {
      const similar = await tasteSuggestions(a.name, [...grid.map((x) => x.name), a.name]);
      setGrid((g) => {
        const seen = new Set(g.map((x) => key(x.name)));
        const fresh = similar.filter((x) => !seen.has(key(x.name))).slice(0, COLUMNS * 2);
        const at = g.findIndex((x) => key(x.name) === k);
        return [...g.slice(0, at + 1), ...fresh, ...g.slice(at + 1)];
      });
    } catch {
      // pas de similaires : la grille reste telle quelle
    } finally {
      setExpanding(null);
    }
  };

  const done = async () => {
    setSaving(true);
    setError(null);
    try {
      await setTaste([...picked.values()]);
      await queryClient.invalidateQueries({ queryKey: ['brain'] });
      if (router.canGoBack()) router.back();
      else router.replace('/');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  const shown = useMemo(() => (q.trim().length >= 2 ? (search.data ?? []) : grid), [q, search.data, grid]);
  const count = picked.size;
  const loading = saved.isLoading || starters.isLoading;

  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      <View style={styles.top}>{router.canGoBack() ? <BackButton /> : <View />}</View>
      <Text style={styles.title}>Choisis des artistes que tu aimes</Text>
      <Text style={styles.subtitle}>
        Au moins {MIN}. On en tire tes Daily Mix, un mix par artiste et par genre ; tes écoutes prendront le relais.
      </Text>
      <View style={styles.searchBox}>
        <SymbolView name="magnifyingglass" tintColor={Colors.onAccent} size={18} />
        <TextInput
          value={q}
          onChangeText={setQ}
          placeholder="Rechercher un artiste"
          placeholderTextColor="rgba(11, 11, 13, 0.55)"
          style={styles.searchInput}
          autoCorrect={false}
          returnKeyType="search"
        />
      </View>

      <ScrollView
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={[styles.grid, { paddingBottom: insets.bottom + 120 }]}
      >
        {loading || (q.trim().length >= 2 && search.isLoading) ? (
          <View style={styles.full}>
            <Loading />
          </View>
        ) : shown.length === 0 ? (
          <Text style={styles.none}>
            {q ? 'Aucun artiste trouvé.' : 'Suggestions indisponibles : cherche un artiste.'}
          </Text>
        ) : (
          shown.map((a) => (
            <Bubble
              key={key(a.name)}
              artist={a}
              size={size}
              selected={picked.has(key(a.name))}
              loading={expanding === key(a.name)}
              onPress={() => void toggle(a)}
            />
          ))
        )}
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: insets.bottom + Spacing.md }]} pointerEvents="box-none">
        {error ? <Text style={styles.error}>{error}</Text> : null}
        <Pressable
          disabled={count < MIN || saving}
          onPress={() => void done()}
          style={({ pressed }) => [styles.done, count < MIN && styles.doneOff, pressed && styles.pressed]}
        >
          {saving ? (
            <ActivityIndicator color={Colors.onAccent} />
          ) : (
            <Text style={[styles.doneText, count < MIN && styles.doneTextOff]}>
              {count < MIN ? `Encore ${MIN - count}` : `Terminé (${count})`}
            </Text>
          )}
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Colors.background },
  top: { height: 44, justifyContent: 'center', paddingHorizontal: Spacing.lg },
  title: { color: Colors.text, ...Type.title, paddingHorizontal: Spacing.lg },
  subtitle: {
    color: Colors.textSecondary,
    ...Type.caption,
    lineHeight: 19,
    paddingHorizontal: Spacing.lg,
    marginTop: 6,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    marginHorizontal: Spacing.lg,
    marginTop: Spacing.lg,
    marginBottom: Spacing.md,
    paddingHorizontal: Spacing.md,
    height: 44,
    borderRadius: Radius.sm,
    backgroundColor: Colors.text,
  },
  searchInput: { flex: 1, color: Colors.onAccent, fontSize: 15, fontWeight: '600' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: Spacing.lg, rowGap: Spacing.lg },
  full: { width: '100%' },
  none: { color: Colors.textSecondary, ...Type.caption, padding: Spacing.lg },
  bubble: { alignItems: 'center' },
  pressed: { opacity: 0.8, transform: [{ scale: 0.97 }] },
  round: {
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.surfaceHigh,
  },
  dim: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(0,0,0,0.25)' },
  initial: { color: Colors.textSecondary, fontSize: 28, fontWeight: '800' },
  check: {
    position: 'absolute',
    top: 2,
    right: 10,
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.accent,
    borderWidth: 2,
    borderColor: Colors.background,
  },
  name: { color: Colors.textSecondary, fontSize: 13, fontWeight: '600', textAlign: 'center', marginTop: 6 },
  nameOn: { color: Colors.text },
  footer: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    paddingTop: Spacing.xl,
    experimental_backgroundImage: 'linear-gradient(180deg, rgba(11,11,13,0) 0%, rgba(11,11,13,0.95) 40%)',
  },
  error: { color: Colors.danger, ...Type.caption, marginBottom: Spacing.sm },
  done: {
    minWidth: 180,
    height: 50,
    paddingHorizontal: Spacing.xl,
    borderRadius: Radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.text,
  },
  doneOff: { backgroundColor: Colors.surfaceHigher },
  doneText: { color: Colors.onAccent, fontSize: 16, fontWeight: '800' },
  doneTextOff: { color: Colors.textMuted },
});
