// Radios de l'accueil : un rayon de stations a toucher (tes recos, tes artistes, tes genres, quelques portes
// d'entree), comme les « radios » d'un grand lecteur. Pas de champ a remplir : la radio d'un artiste ou d'un genre
// quelconque se lance depuis sa page. Le dosage Connu / Melange / Inconnu reste en petit sous le titre.
import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { SymbolView, type SymbolViewProps } from 'expo-symbols';
import { useMemo } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { useDiscoveryMode, useRadio } from '@/components/discovery';
import { SectionHeader } from '@/components/ui';
import { Colors, Radius, Spacing, tileColor, Type } from '@/constants/theme';
import { artistPrompt, genres, type DiscoveryMode } from '@/lib/brain';

const CARD = 140;
// portes d'entree quand on a encore peu d'historique
const STARTERS = ['french house', 'shoegaze', 'city pop', 'trip hop', 'afrobeat', 'dream pop', 'post-punk', 'neo-soul'];
const MODES: { mode: DiscoveryMode; label: string }[] = [
  { mode: 'easy', label: 'Connu' },
  { mode: 'medium', label: 'Mélange' },
  { mode: 'hard', label: 'Inconnu' },
];

type Station = { key: string; title: string; kind: string; prompt: string; icon: SymbolViewProps['name'] };

const cap = (s: string) => s.slice(0, 1).toUpperCase() + s.slice(1);

function ModePills() {
  const [mode, setMode] = useDiscoveryMode();
  return (
    <View style={styles.modes}>
      {MODES.map((m) => {
        const on = m.mode === mode;
        return (
          <Pressable
            key={m.mode}
            onPress={() => setMode(m.mode)}
            hitSlop={{ top: 8, bottom: 8 }}
            accessibilityState={{ selected: on }}
            style={[styles.mode, on && styles.modeOn]}
          >
            <Text style={[styles.modeText, on && styles.modeTextOn]}>{m.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function RadioStations({
  lbUser,
  artists,
  hasRecs,
}: {
  lbUser: string | null | undefined;
  artists: string[];
  /** ListenBrainz a deja des recos pour toi (sinon « Tes recos » serait vide) */
  hasRecs: boolean;
}) {
  const radio = useRadio();
  const mine = useQuery({
    queryKey: ['brain', 'genres'],
    queryFn: genres,
    staleTime: 24 * 3600_000,
    enabled: !!lbUser,
  });

  const stations = useMemo(() => {
    if (!lbUser) return [];
    const out: Station[] = [];
    if (hasRecs)
      out.push({ key: 'recs', title: 'Tes recos', kind: 'Radio perso', prompt: `recs:${lbUser}`, icon: 'sparkles' });
    // « Ma radio » a besoin d'un historique ListenBrainz : seulement si on a deja des artistes
    if (artists.length >= 3) {
      out.push({
        key: 'mine',
        title: 'Ma radio',
        kind: 'Tes écoutes',
        prompt: `stats:${lbUser}`,
        icon: 'person.wave.2',
      });
    }
    for (const a of artists.slice(0, 6)) {
      out.push({ key: `a:${a}`, title: a, kind: 'Radio de l’artiste', prompt: artistPrompt(a), icon: 'music.mic' });
    }
    const tags = [...(mine.data?.mine ?? []).map((g) => g.name), ...STARTERS];
    for (const t of [...new Set(tags)]) {
      if (out.length >= 12) break;
      out.push({ key: `t:${t}`, title: cap(t), kind: 'Radio du genre', prompt: `tag:(${t})`, icon: 'number' });
    }
    return out;
  }, [lbUser, hasRecs, artists, mine.data]);

  if (!lbUser) {
    return (
      <Pressable style={styles.link} onPress={() => router.push('/settings')}>
        <SymbolView name="dot.radiowaves.left.and.right" tintColor={Colors.accent} size={22} />
        <View style={styles.flex}>
          <Text style={styles.linkTitle}>Radios</Text>
          <Text style={styles.linkText}>
            Relie ton compte ListenBrainz pour lancer des radios d’artistes et de genres.
          </Text>
        </View>
        <SymbolView name="chevron.right" tintColor={Colors.textMuted} size={14} />
      </Pressable>
    );
  }

  return (
    <View style={styles.wrap}>
      <SectionHeader title="Radios" subtitle="Touche une station, elle démarre." />
      <ModePills />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
        {stations.map((s) => {
          const busy = radio.loading === s.prompt;
          return (
            <Pressable
              key={s.key}
              onPress={() => !radio.loading && radio.start(s.prompt)}
              accessibilityLabel={`${s.kind} ${s.title}`}
              style={({ pressed }) => [styles.card, pressed && styles.pressed]}
            >
              <View style={[styles.square, { backgroundColor: tileColor(s.title) }]}>
                <SymbolView name={s.icon} tintColor="rgba(255,255,255,0.9)" size={22} />
                <Text numberOfLines={3} style={styles.squareTitle}>
                  {s.title}
                </Text>
                <View style={styles.badge}>
                  <SymbolView name="dot.radiowaves.left.and.right" tintColor={Colors.text} size={11} />
                  <Text style={styles.badgeText}>RADIO</Text>
                </View>
                {busy && (
                  <View style={styles.overlay}>
                    <ActivityIndicator color={Colors.text} />
                  </View>
                )}
              </View>
              <Text numberOfLines={1} style={styles.kind}>
                {s.kind}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>
      {radio.error ? <Text style={styles.error}>{radio.error}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  wrap: { marginTop: Spacing.xxl },
  modes: {
    flexDirection: 'row',
    gap: Spacing.sm,
    paddingHorizontal: Spacing.lg,
    marginTop: -Spacing.xs,
    marginBottom: Spacing.md,
  },
  mode: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: Radius.pill, backgroundColor: Colors.surfaceHigh },
  modeOn: { backgroundColor: Colors.text },
  modeText: { color: Colors.textSecondary, fontSize: 12, fontWeight: '700' },
  modeTextOn: { color: Colors.background },
  row: { paddingHorizontal: Spacing.lg, gap: Spacing.lg },
  card: { width: CARD },
  pressed: { opacity: 0.85, transform: [{ scale: 0.97 }] },
  square: {
    width: CARD,
    height: CARD,
    borderRadius: Radius.sm,
    padding: Spacing.md,
    justifyContent: 'space-between',
    overflow: 'hidden',
  },
  squareTitle: { color: Colors.text, fontSize: 18, fontWeight: '900', letterSpacing: -0.3 },
  badge: {
    position: 'absolute',
    top: Spacing.md,
    right: Spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: Radius.pill,
    backgroundColor: 'rgba(0,0,0,0.35)',
  },
  badgeText: { color: Colors.text, fontSize: 9, fontWeight: '800', letterSpacing: 0.6 },
  overlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(0,0,0,0.45)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  kind: { color: Colors.textSecondary, ...Type.caption, fontSize: 12, marginTop: Spacing.sm },
  error: { color: Colors.danger, ...Type.caption, paddingHorizontal: Spacing.lg, marginTop: Spacing.md },
  link: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    marginHorizontal: Spacing.lg,
    marginTop: Spacing.xxl,
    padding: Spacing.lg,
    borderRadius: Radius.md,
    backgroundColor: Colors.surface,
  },
  linkTitle: { color: Colors.text, ...Type.headline },
  linkText: { color: Colors.textSecondary, ...Type.caption, marginTop: 2 },
});
