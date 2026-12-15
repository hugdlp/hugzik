// Onglet Explorer : la carte des genres. Continents de genres, zoom aux doigts, brouillard sur ce que tu n'as pas
// encore explore (un genre ouvert ou ecoute en sort), curseur des epoques qui fait naitre les genres, filtre par pays.
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { openRadio } from '@/components/discovery';
import { SearchField, titleCase } from '@/components/explore-ui';
import { GenreMapView, type GenreMapHandle } from '@/components/genre-map';
import { EmptyState, Loading, useChromeInset } from '@/components/ui';
import { Colors, Radius, Spacing, Type } from '@/constants/theme';
import { genreMap, mapExplored, searchGenres, visitGenre, type GenreMap, type MapGenre } from '@/lib/brain';
import { useLibrary } from '@/lib/library';

const FIRST_YEAR = 1900;
const LAST_YEAR = 2026;

const plain = (s: string) =>
  s
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
const flag = (code: string) => String.fromCodePoint(...[...code].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65));

export default function ExploreScreen() {
  const { user } = useLibrary();
  const mapQ = useQuery({
    queryKey: ['brain', 'genre-map'],
    queryFn: genreMap,
    staleTime: 24 * 3600_000,
    enabled: !!user,
  });
  const meQ = useQuery({ queryKey: ['brain', 'map-me'], queryFn: mapExplored, staleTime: 5 * 60_000, enabled: !!user });
  const insets = useSafeAreaInsets();
  const bottom = useChromeInset();

  if (!mapQ.data) {
    return (
      <View style={[styles.screen, { paddingTop: insets.top + Spacing.xxl }]}>
        {mapQ.isError ? (
          <EmptyState icon="exclamationmark.triangle" title="Carte indisponible" text={String(mapQ.error.message)} />
        ) : (
          <Loading label="On déplie la carte des genres…" />
        )}
      </View>
    );
  }
  return <MapScreen data={mapQ.data} explored={meQ.data} top={insets.top} bottom={bottom} />;
}

function MapScreen({
  data,
  explored: exploredList,
  top,
  bottom,
}: {
  data: GenreMap;
  explored?: string[];
  top: number;
  bottom: number;
}) {
  const map = useRef<GenreMapHandle>(null);
  const qc = useQueryClient();
  const [selected, setSelected] = useState<MapGenre | null>(null);
  const [year, setYear] = useState<number | null>(null);
  const [country, setCountry] = useState<string | null>(null);
  const [text, setText] = useState('');
  const explored = useMemo(() => new Set(exploredList ?? []), [exploredList]);
  const byId = useMemo(() => new Map(data.genres.map((g) => [g.m, g])), [data]);
  const continent = useMemo(() => new Map(data.continents.map((c) => [c.id, c])), [data]);
  const found = data.genres.reduce((n, g) => n + (explored.has(g.m) ? 1 : 0), 0);

  // pays : ceux qui ont le plus de genres d'abord
  const countries = useMemo(() => {
    const n = new Map<string, number>();
    for (const g of data.genres) for (const c of g.cc) n.set(c, (n.get(c) ?? 0) + 1);
    return [...n.entries()].sort((a, b) => b[1] - a[1]).slice(0, 30);
  }, [data]);

  // recherche : sur la carte (nom), puis les autres noms connus du cerveau (« J-Funk », « dnb »)
  const q = plain(text);
  const aliasQ = useQuery({
    queryKey: ['brain', 'genre-search', text.trim()],
    queryFn: () => searchGenres(text.trim()),
    enabled: q.length >= 2,
    staleTime: 3600_000,
  });
  const results = useMemo(() => {
    if (q.length < 2) return [];
    const local = data.genres
      .filter((g) => plain(g.n).includes(q))
      .sort((a, b) => Number(!plain(a.n).startsWith(q)) - Number(!plain(b.n).startsWith(q)) || a.t - b.t);
    const extra = (aliasQ.data ?? []).map((g) => byId.get(g.mbid)).filter((g): g is MapGenre => !!g);
    const seen = new Set<string>();
    return [...extra, ...local].filter((g) => !seen.has(g.m) && !!seen.add(g.m)).slice(0, 6);
  }, [q, data, aliasQ.data, byId]);

  const go = (g: MapGenre) => {
    setText('');
    setSelected(g);
    map.current?.flyTo(g.m);
  };

  const discover = (g: MapGenre) => {
    void visitGenre(g.m).then(() => qc.invalidateQueries({ queryKey: ['brain', 'map-me'] }));
  };

  return (
    <View style={styles.screen}>
      <GenreMapView
        ref={map}
        data={data}
        explored={explored}
        year={year}
        country={country}
        selected={selected?.m ?? null}
        onSelect={setSelected}
      />

      <View style={[styles.top, { paddingTop: top + Spacing.sm }]} pointerEvents="box-none">
        <View style={styles.titleRow}>
          <Text style={styles.title}>Explorer</Text>
          <Pressable onPress={() => router.push('/charts')} hitSlop={10} style={styles.roundBtn}>
            <SymbolView name="trophy.fill" tintColor={Colors.accent} size={17} />
          </Pressable>
        </View>
        <View style={styles.progress}>
          <View style={styles.progressTrack}>
            <View style={[styles.progressFill, { width: `${(100 * found) / data.genres.length}%` }]} />
          </View>
          <Text style={styles.progressText}>
            {found} / {data.genres.length.toLocaleString('fr-FR')} genres explorés
          </Text>
        </View>
        <SearchField
          value={text}
          onChangeText={setText}
          placeholder="Aller à un genre : shoegaze, J-Funk…"
          autoCapitalize="none"
          style={styles.search}
        />
        {results.length > 0 && (
          <View style={styles.results}>
            {results.map((g) => (
              <Pressable
                key={g.m}
                onPress={() => go(g)}
                style={({ pressed }) => [styles.result, pressed && styles.pressed]}
              >
                <View style={[styles.dot, { backgroundColor: continent.get(g.c)?.color }]} />
                <Text style={styles.resultText} numberOfLines={1}>
                  {titleCase(g.n)}
                </Text>
                <Text style={styles.resultSub} numberOfLines={1}>
                  {continent.get(g.c)?.name}
                </Text>
              </Pressable>
            ))}
          </View>
        )}
      </View>

      <View style={[styles.bottom, { paddingBottom: bottom }]} pointerEvents="box-none">
        {selected ? (
          <GenreSheet
            g={selected}
            data={data}
            byId={byId}
            explored={explored.has(selected.m)}
            onClose={() => setSelected(null)}
            onGo={go}
            onListen={() => {
              discover(selected);
              openRadio(`tag:(${selected.n})`, titleCase(selected.n), 'Radio du genre');
            }}
            onOpen={() => router.push({ pathname: '/genre/[mbid]', params: { mbid: selected.m } })}
          />
        ) : (
          <View style={styles.filters}>
            <YearSlider value={year} onChange={setYear} />
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
              <Chip label="Tous les pays" on={!country} onPress={() => setCountry(null)} />
              {countries.map(([c]) => (
                <Chip
                  key={c}
                  label={`${flag(c)} ${data.countries[c] ?? c}`}
                  on={country === c}
                  onPress={() => setCountry(country === c ? null : c)}
                />
              ))}
            </ScrollView>
          </View>
        )}
      </View>
    </View>
  );
}

function Chip({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={[styles.chip, on && styles.chipOn]}>
      <Text style={[styles.chipText, on && styles.chipTextOn]}>{label}</Text>
    </Pressable>
  );
}

/** Curseur des epoques : les genres naissent a leur annee ; ▶ fait defiler le siecle. Tout a droite : toutes. */
function YearSlider({ value, onChange }: { value: number | null; onChange: (y: number | null) => void }) {
  const [w, setW] = useState(0);
  // annee de depart du defilement (null : arrete)
  const [playFrom, setPlayFrom] = useState<number | null>(null);
  const playing = playFrom != null;

  useEffect(() => {
    if (playFrom == null) return;
    let y = playFrom;
    const id = setInterval(() => {
      y += 1;
      if (y >= LAST_YEAR) {
        onChange(null);
        setPlayFrom(null);
      } else onChange(y);
    }, 70);
    return () => clearInterval(id);
  }, [playFrom, onChange]);

  const stop = () => setPlayFrom(null);
  const play = () => {
    if (playing) return stop();
    const y = value == null || value >= LAST_YEAR - 1 ? FIRST_YEAR : value;
    onChange(y);
    setPlayFrom(y);
  };

  const at = (x: number) => {
    const y = Math.round(FIRST_YEAR + (Math.min(Math.max(x, 0), w) / Math.max(w, 1)) * (LAST_YEAR - FIRST_YEAR));
    onChange(y >= LAST_YEAR ? null : y);
  };
  const drag = Gesture.Pan()
    .runOnJS(true)
    .minDistance(0)
    .onBegin((e) => {
      stop();
      at(e.x);
    })
    .onChange((e) => at(e.x));

  const shown = value ?? LAST_YEAR;
  const pos = ((shown - FIRST_YEAR) / (LAST_YEAR - FIRST_YEAR)) * w;
  return (
    <View style={styles.yearRow}>
      <Pressable onPress={play} hitSlop={8} style={styles.playBtn}>
        <SymbolView name={playing ? 'pause.fill' : 'play.fill'} tintColor={Colors.onAccent} size={14} />
      </Pressable>
      <GestureDetector gesture={drag}>
        <View style={styles.track} onLayout={(e: LayoutChangeEvent) => setW(e.nativeEvent.layout.width)}>
          <View style={styles.trackLine} />
          <View style={[styles.trackFill, { width: pos }]} />
          <View style={[styles.knob, { left: pos - 9 }]} />
        </View>
      </GestureDetector>
      <Text style={styles.yearText}>{value == null ? 'Toutes les époques' : value}</Text>
    </View>
  );
}

function GenreSheet({
  g,
  data,
  byId,
  explored,
  onClose,
  onGo,
  onListen,
  onOpen,
}: {
  g: MapGenre;
  data: GenreMap;
  byId: Map<string, MapGenre>;
  explored: boolean;
  onClose: () => void;
  onGo: (g: MapGenre) => void;
  onListen: () => void;
  onOpen: () => void;
}) {
  const c = data.continents.find((x) => x.id === g.c);
  const parent = g.p ? byId.get(g.p) : undefined;
  const kids = useMemo(() => data.genres.filter((x) => x.p === g.m).sort((a, b) => b.s - a.s), [data, g.m]);
  const facts = [
    g.yr ? `Né vers ${g.yr}` : null,
    g.cc.length
      ? g.cc
          .slice(0, 3)
          .map((cc) => `${flag(cc)} ${data.countries[cc] ?? cc}`)
          .join(', ')
      : null,
  ].filter(Boolean);
  return (
    <View style={styles.sheet}>
      <View style={styles.sheetHead}>
        <View style={styles.sheetTitles}>
          <View style={styles.sheetKicker}>
            <View style={[styles.dot, { backgroundColor: c?.color }]} />
            <Text style={styles.sheetContinent}>{c?.name}</Text>
            {!explored && <Text style={styles.sheetNew}>· pas encore exploré</Text>}
          </View>
          <Text style={styles.sheetTitle} numberOfLines={2}>
            {titleCase(g.n)}
          </Text>
          {facts.length > 0 && <Text style={styles.sheetFacts}>{facts.join(' · ')}</Text>}
        </View>
        <Pressable onPress={onClose} hitSlop={12} style={styles.roundBtn}>
          <SymbolView name="xmark" tintColor={Colors.textSecondary} size={14} />
        </Pressable>
      </View>
      {(parent || kids.length > 0) && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
          {parent && <Chip label={`↑ ${titleCase(parent.n)}`} on={false} onPress={() => onGo(parent)} />}
          {kids.slice(0, 12).map((k) => (
            <Chip key={k.m} label={titleCase(k.n)} on={false} onPress={() => onGo(k)} />
          ))}
        </ScrollView>
      )}
      <View style={styles.sheetActions}>
        <Pressable onPress={onListen} style={({ pressed }) => [styles.primary, pressed && styles.pressedBtn]}>
          <SymbolView name="play.fill" tintColor={Colors.onAccent} size={15} />
          <Text style={styles.primaryText}>Écouter</Text>
        </Pressable>
        <Pressable onPress={onOpen} style={({ pressed }) => [styles.secondary, pressed && styles.pressedBtn]}>
          <Text style={styles.secondaryText}>Ouvrir la page</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Colors.background },
  top: { position: 'absolute', left: 0, right: 0, top: 0, paddingHorizontal: Spacing.lg, gap: Spacing.sm },
  titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { color: Colors.text, ...Type.title },
  roundBtn: {
    width: 34,
    height: 34,
    borderRadius: Radius.pill,
    backgroundColor: Colors.surfaceHigh,
    alignItems: 'center',
    justifyContent: 'center',
  },
  progress: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  progressTrack: { width: 70, height: 4, borderRadius: 2, backgroundColor: Colors.surfaceHigher, overflow: 'hidden' },
  progressFill: { height: 4, backgroundColor: Colors.accent },
  progressText: { color: Colors.textSecondary, ...Type.caption },
  search: { marginTop: Spacing.xs },
  results: { backgroundColor: Colors.surface, borderRadius: Radius.md, overflow: 'hidden' },
  result: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, paddingHorizontal: Spacing.md, height: 44 },
  pressed: { backgroundColor: Colors.surfaceHigh },
  resultText: { flex: 1, color: Colors.text, ...Type.body },
  resultSub: { color: Colors.textMuted, ...Type.caption, maxWidth: 140 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  bottom: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  filters: {
    marginHorizontal: Spacing.md,
    paddingVertical: Spacing.md,
    gap: Spacing.md,
    borderRadius: Radius.lg,
    backgroundColor: 'rgba(22, 22, 26, 0.92)',
  },
  yearRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, paddingHorizontal: Spacing.md },
  playBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: Colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  track: { flex: 1, height: 32, justifyContent: 'center' },
  trackLine: { height: 4, borderRadius: 2, backgroundColor: Colors.surfaceHigher },
  trackFill: { position: 'absolute', left: 0, height: 4, borderRadius: 2, backgroundColor: Colors.accent },
  knob: {
    position: 'absolute',
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: Colors.text,
  },
  yearText: { color: Colors.text, ...Type.caption, fontWeight: '700', width: 64, textAlign: 'right' },
  chips: { gap: Spacing.sm, paddingHorizontal: Spacing.md },
  chip: {
    paddingHorizontal: Spacing.md,
    height: 32,
    borderRadius: Radius.pill,
    backgroundColor: Colors.surfaceHigh,
    justifyContent: 'center',
  },
  chipOn: { backgroundColor: Colors.text },
  chipText: { color: Colors.text, ...Type.caption, fontWeight: '600' },
  chipTextOn: { color: Colors.background },
  sheet: {
    marginHorizontal: Spacing.md,
    paddingVertical: Spacing.lg,
    gap: Spacing.md,
    borderRadius: Radius.lg,
    backgroundColor: 'rgba(22, 22, 26, 0.96)',
  },
  sheetHead: { flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.md, paddingHorizontal: Spacing.lg },
  sheetTitles: { flex: 1, gap: 2 },
  sheetKicker: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  sheetContinent: { color: Colors.textSecondary, ...Type.caption, fontWeight: '700' },
  sheetNew: { color: Colors.textMuted, ...Type.caption },
  sheetTitle: { color: Colors.text, ...Type.section },
  sheetFacts: { color: Colors.textSecondary, ...Type.caption },
  sheetActions: { flexDirection: 'row', gap: Spacing.sm, paddingHorizontal: Spacing.lg },
  primary: {
    flex: 1,
    height: 44,
    borderRadius: Radius.pill,
    backgroundColor: Colors.accent,
    flexDirection: 'row',
    gap: Spacing.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryText: { color: Colors.onAccent, ...Type.headline },
  secondary: {
    flex: 1,
    height: 44,
    borderRadius: Radius.pill,
    backgroundColor: Colors.surfaceHigh,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryText: { color: Colors.text, ...Type.headline },
  pressedBtn: { opacity: 0.85 },
});
