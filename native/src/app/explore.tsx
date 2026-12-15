// Onglet Explorer : la carte des genres. Continents de genres, zoom aux doigts, brouillard sur ce que tu n'as pas
// encore explore (un genre ouvert en sort), curseur des epoques qui fait naitre les genres, avec le bouton du mix de
// l'annee ; la fiche d'un genre (fleche vers sa page) montre ses pays, chacun ouvre le mix de son pays.
import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { openRadio } from '@/components/discovery';
import { titleCase } from '@/components/explore-ui';
import { GenreMapView, NOW_YEAR, type GenreMapHandle } from '@/components/genre-map';
import { EmptyState, Loading, useChromeInset } from '@/components/ui';
import { Colors, Radius, Spacing, Type } from '@/constants/theme';
import { genreMap, mapExplored, type GenreMap, type MapGenre } from '@/lib/brain';
import { useLibrary } from '@/lib/library';

const FIRST_YEAR = 1900;
const LAST_YEAR = NOW_YEAR;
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
  const [selected, setSelected] = useState<MapGenre | null>(null);
  const [year, setYear] = useState(LAST_YEAR);
  const explored = useMemo(() => new Set(exploredList ?? []), [exploredList]);
  const byId = useMemo(() => new Map(data.genres.map((g) => [g.m, g])), [data]);
  const found = data.genres.reduce((n, g) => n + (explored.has(g.m) ? 1 : 0), 0);

  const go = (g: MapGenre) => {
    setSelected(g);
    map.current?.flyTo(g.m);
  };

  return (
    <View style={styles.screen}>
      <GenreMapView
        ref={map}
        data={data}
        explored={explored}
        year={year}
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
            onOpen={() => router.push({ pathname: '/genre/[mbid]', params: { mbid: selected.m } })}
            onCountry={(cc) => openRadio(`country:${cc}`, data.countries[cc] ?? cc, `Mix ${flag(cc)}`)}
          />
        ) : (
          <View style={styles.filters}>
            <YearSlider
              value={year}
              onChange={setYear}
              onMix={() => openRadio(`year:${year}`, `Mix ${year}`, 'Mix de l’année')}
            />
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

/** Curseur des epoques (les genres naissent a leur annee ; tout a droite : toute la carte) et bouton du mix de
 * l'annee choisie. */
function YearSlider({ value, onChange, onMix }: { value: number; onChange: (y: number) => void; onMix: () => void }) {
  const [w, setW] = useState(0);
  const at = (x: number) => {
    const y = Math.round(FIRST_YEAR + (Math.min(Math.max(x, 0), w) / Math.max(w, 1)) * (LAST_YEAR - FIRST_YEAR));
    onChange(Math.min(y, LAST_YEAR));
  };
  const drag = Gesture.Pan()
    .runOnJS(true)
    .minDistance(0)
    .onBegin((e) => at(e.x))
    .onChange((e) => at(e.x));

  const pos = ((value - FIRST_YEAR) / (LAST_YEAR - FIRST_YEAR)) * w;
  return (
    <View style={styles.yearRow}>
      <GestureDetector gesture={drag}>
        <View style={styles.track} onLayout={(e: LayoutChangeEvent) => setW(e.nativeEvent.layout.width)}>
          <View style={styles.trackLine} />
          <View style={[styles.trackFill, { width: pos }]} />
          <View style={[styles.knob, { left: pos - 9 }]} />
        </View>
      </GestureDetector>
      <Pressable
        onPress={onMix}
        hitSlop={8}
        accessibilityLabel={`Mix ${value}`}
        style={({ pressed }) => [styles.mixBtn, pressed && styles.pressedBtn]}
      >
        <SymbolView name="square.stack.fill" tintColor={Colors.onAccent} size={15} />
        <Text style={styles.mixBtnText}>{value}</Text>
      </Pressable>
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
  onOpen,
  onCountry,
}: {
  g: MapGenre;
  data: GenreMap;
  byId: Map<string, MapGenre>;
  explored: boolean;
  onClose: () => void;
  onGo: (g: MapGenre) => void;
  onOpen: () => void;
  onCountry: (cc: string) => void;
}) {
  const c = data.continents.find((x) => x.id === g.c);
  const parent = g.p ? byId.get(g.p) : undefined;
  const kids = useMemo(() => data.genres.filter((x) => x.p === g.m).sort((a, b) => b.s - a.s), [data, g.m]);
  const facts = [g.yr ? `Né vers ${g.yr}` : null].filter(Boolean);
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
        <Pressable onPress={onOpen} hitSlop={10} accessibilityLabel="Ouvrir la page du genre" style={styles.openBtn}>
          <SymbolView name="arrow.right" tintColor={Colors.onAccent} size={15} />
        </Pressable>
        <Pressable onPress={onClose} hitSlop={12} style={styles.roundBtn}>
          <SymbolView name="xmark" tintColor={Colors.textSecondary} size={14} />
        </Pressable>
      </View>
      {g.cc.length > 0 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
          {g.cc.slice(0, 4).map((cc) => (
            <Pressable
              key={cc}
              onPress={() => onCountry(cc)}
              style={({ pressed }) => [styles.country, pressed && styles.pressedBtn]}
            >
              <Text style={styles.countryText}>
                {flag(cc)} {data.countries[cc] ?? cc}
              </Text>
              <SymbolView name="play.fill" tintColor={Colors.textSecondary} size={10} />
            </Pressable>
          ))}
        </ScrollView>
      )}
      {(parent || kids.length > 0) && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
          {parent && <Chip label={`↑ ${titleCase(parent.n)}`} on={false} onPress={() => onGo(parent)} />}
          {kids.slice(0, 12).map((k) => (
            <Chip key={k.m} label={titleCase(k.n)} on={false} onPress={() => onGo(k)} />
          ))}
        </ScrollView>
      )}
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
  dot: { width: 10, height: 10, borderRadius: 5 },
  bottom: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  filters: {
    marginHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    gap: Spacing.md,
    borderRadius: Radius.lg,
    backgroundColor: 'rgba(22, 22, 26, 0.92)',
  },
  yearRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, paddingHorizontal: Spacing.md },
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
  chips: { gap: Spacing.sm, paddingHorizontal: Spacing.md },
  chip: {
    paddingHorizontal: Spacing.md,
    height: 32,
    borderRadius: Radius.pill,
    backgroundColor: Colors.surfaceHigh,
    justifyContent: 'center',
  },
  chipOn: { backgroundColor: Colors.text },
  country: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: Spacing.md,
    height: 32,
    borderRadius: Radius.pill,
    borderWidth: 1,
    borderColor: Colors.surfaceHigher,
  },
  countryText: { color: Colors.text, ...Type.caption, fontWeight: '600' },
  chipText: { color: Colors.text, ...Type.caption, fontWeight: '600' },
  chipTextOn: { color: Colors.background },
  sheet: {
    marginHorizontal: Spacing.md,
    paddingVertical: Spacing.md,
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
  pressedBtn: { opacity: 0.85 },
  mixBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 36,
    paddingHorizontal: Spacing.md,
    borderRadius: Radius.pill,
    backgroundColor: Colors.accent,
  },
  mixBtnText: { color: Colors.onAccent, ...Type.caption, fontWeight: '800', fontVariant: ['tabular-nums'] },
  openBtn: {
    width: 34,
    height: 34,
    borderRadius: Radius.pill,
    backgroundColor: Colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
