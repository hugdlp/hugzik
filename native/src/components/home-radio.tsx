// Carte « Radio découverte » de l'accueil : curseur Connu / Mélange / Inconnu, radios ListenBrainz, artiste ou #genre.
import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TextInput, View } from 'react-native';

import { DiscoverySlider, useRadio } from '@/components/discovery';
import { Chip } from '@/components/ui';
import { Colors, Radius, Spacing, tintGradient, Type } from '@/constants/theme';
import { artistPrompt } from '@/lib/brain';

function promptOf(text: string): string {
  const t = text.trim();
  // « #shoegaze » = un genre (tag MusicBrainz), sinon un artiste
  return t.startsWith('#') ? `tag:(${t.slice(1).trim()})` : artistPrompt(t);
}

export function RadioCard({ lbUser }: { lbUser: string | null | undefined }) {
  const [text, setText] = useState('');
  const radio = useRadio();
  const mine = lbUser ? `stats:${lbUser}` : '';
  const recs = lbUser ? `recs:${lbUser}` : '';

  return (
    <View style={styles.card}>
      <View style={styles.head}>
        <View style={styles.headIcon}>
          <SymbolView name="dot.radiowaves.left.and.right" tintColor={Colors.onAccent} size={18} />
        </View>
        <View style={styles.flex}>
          <Text style={styles.title}>Radio découverte</Text>
          <Text style={styles.subtitle}>Choisis la part d’inconnu, on lance le reste.</Text>
        </View>
      </View>
      <DiscoverySlider />
      {lbUser ? (
        <>
          <View style={styles.chips}>
            <Chip
              label="Ma radio"
              icon="dot.radiowaves.right"
              active={radio.loading === mine}
              onPress={() => radio.start(mine)}
            />
            <Chip label="Mes recos" icon="sparkles" active={radio.loading === recs} onPress={() => radio.start(recs)} />
          </View>
          <View style={styles.inputWrap}>
            <SymbolView name="magnifyingglass" tintColor={Colors.textSecondary} size={16} />
            <TextInput
              value={text}
              onChangeText={setText}
              placeholder="Un artiste, ou #shoegaze pour un genre"
              placeholderTextColor={Colors.textMuted}
              style={styles.input}
              returnKeyType="go"
              autoCorrect={false}
              onSubmitEditing={() => text.trim() && radio.start(promptOf(text))}
            />
          </View>
          {radio.loading && (
            <View style={styles.status}>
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
          <View style={styles.chips}>
            <Chip label="Ouvrir les réglages" icon="gearshape" active onPress={() => router.push('/settings')} />
          </View>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    marginHorizontal: Spacing.lg,
    marginTop: Spacing.xxl,
    padding: Spacing.lg,
    gap: Spacing.lg,
    borderRadius: Radius.lg,
    backgroundColor: Colors.surface,
    experimental_backgroundImage: tintGradient(Colors.accent, 0.18),
    overflow: 'hidden',
  },
  head: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md },
  headIcon: {
    width: 40,
    height: 40,
    borderRadius: Radius.pill,
    backgroundColor: Colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  flex: { flex: 1, minWidth: 0 },
  title: { color: Colors.text, ...Type.section },
  subtitle: { color: Colors.textSecondary, ...Type.caption, marginTop: 2 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm },
  inputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    height: 44,
    paddingHorizontal: Spacing.md,
    borderRadius: Radius.sm,
    backgroundColor: Colors.surfaceHigh,
  },
  input: { flex: 1, height: 44, color: Colors.text, ...Type.body },
  status: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  hint: { color: Colors.textSecondary, ...Type.caption, lineHeight: 19 },
  error: { color: Colors.danger, ...Type.caption },
});
