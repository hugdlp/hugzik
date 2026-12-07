// Curseur de decouverte (que du connu -> que de l'inconnu) et lancement des radios ListenBrainz.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Colors, Radius, Spacing, Type } from '@/constants/theme';
import { radio, type DiscoveryMode } from '@/lib/brain';
import { usePlayer } from '@/lib/player';

const KEY = 'hugzik.discoveryMode';
const MODES: { mode: DiscoveryMode; label: string }[] = [
  { mode: 'easy', label: 'Connu' },
  { mode: 'medium', label: 'Mélange' },
  { mode: 'hard', label: 'Inconnu' },
];

let shared: DiscoveryMode = 'medium';
const listeners = new Set<(m: DiscoveryMode) => void>();
void AsyncStorage.getItem(KEY).then((m) => {
  if (m === 'easy' || m === 'medium' || m === 'hard') {
    shared = m;
    listeners.forEach((l) => l(m));
  }
});

/** Reglage partage par tous les ecrans et garde entre deux lancements. */
export function useDiscoveryMode(): [DiscoveryMode, (m: DiscoveryMode) => void] {
  const [mode, setLocal] = useState(shared);
  useEffect(() => {
    listeners.add(setLocal);
    return () => void listeners.delete(setLocal);
  }, []);
  const set = useCallback((m: DiscoveryMode) => {
    shared = m;
    listeners.forEach((l) => l(m));
    void AsyncStorage.setItem(KEY, m);
  }, []);
  return [mode, set];
}

export function DiscoverySlider() {
  const [mode, setMode] = useDiscoveryMode();
  return (
    <View style={styles.segment}>
      {MODES.map((m) => (
        <Pressable
          key={m.mode}
          onPress={() => setMode(m.mode)}
          accessibilityRole="button"
          accessibilityState={{ selected: mode === m.mode }}
          style={({ pressed }) => [styles.option, mode === m.mode && styles.selected, pressed && styles.pressed]}
        >
          <Text style={[styles.optionText, mode === m.mode && styles.selectedText]}>{m.label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

/** Lance une radio LB : `start(prompt)` charge les titres puis joue. `loading` = prompt en cours. */
export function useRadio() {
  const [mode] = useDiscoveryMode();
  const { playList } = usePlayer();
  const [loading, setLoading] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const start = useCallback(
    async (prompt: string) => {
      setLoading(prompt);
      setError(null);
      try {
        const tracks = await radio(prompt, mode);
        if (tracks.length) playList(tracks, 0);
        else setError('Rien trouvé pour cette radio.');
      } catch (e) {
        setError((e as Error).message);
      } finally {
        setLoading(null);
      }
    },
    [mode, playList],
  );
  return { start, loading, error };
}

const styles = StyleSheet.create({
  segment: {
    flexDirection: 'row',
    backgroundColor: Colors.surfaceHigh,
    borderRadius: Radius.pill,
    padding: Spacing.xs,
  },
  option: { flex: 1, height: 36, borderRadius: Radius.pill, alignItems: 'center', justifyContent: 'center' },
  selected: { backgroundColor: Colors.text },
  pressed: { opacity: 0.7 },
  optionText: { color: Colors.textSecondary, ...Type.caption, fontWeight: '700' },
  selectedText: { color: Colors.background },
});
