// Lien d'invitation hugzik://connexion?token=... : connecte le pote puis revient a l'accueil.
import { router, useLocalSearchParams } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { PillButton } from '@/components/explore-ui';
import { Screen } from '@/components/ui';
import { Colors, Gradients, Radius, Spacing, Type } from '@/constants/theme';
import { useLibrary } from '@/lib/library';

export default function ConnexionScreen() {
  const { token } = useLocalSearchParams<{ token?: string }>();
  const { signIn } = useLibrary();
  const [refused, setRefused] = useState<string | null>(null);
  const error = token ? refused : 'Lien incomplet : il manque le jeton.';

  useEffect(() => {
    if (!token) return;
    signIn(token)
      .then(() => router.replace('/'))
      .catch((e: Error) => setRefused(`Lien refusé (${e.message}).`));
  }, [token, signIn]);

  return (
    <Screen style={styles.screen}>
      <View style={[StyleSheet.absoluteFill, styles.glow]} pointerEvents="none" />
      <Text style={styles.brand}>
        hugzik<Text style={styles.dot}>.</Text>
      </Text>
      <Text style={styles.tagline}>Ta musique, tes potes, tes terriers.</Text>
      <View style={styles.card}>
        {error ? (
          <>
            <View style={styles.badge}>
              <SymbolView name="exclamationmark.triangle.fill" tintColor={Colors.danger} size={26} />
            </View>
            <Text style={styles.title}>Connexion impossible</Text>
            <Text style={styles.error}>{error}</Text>
            <PillButton label="Retour à l’accueil" icon="house.fill" onPress={() => router.replace('/')} />
          </>
        ) : (
          <>
            <ActivityIndicator size="large" color={Colors.accent} />
            <Text style={styles.title}>Connexion…</Text>
            <Text style={styles.hint}>On vérifie ton invitation.</Text>
          </>
        )}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  screen: { alignItems: 'center', justifyContent: 'center', paddingHorizontal: Spacing.xl },
  glow: { experimental_backgroundImage: Gradients.homeGlow },
  brand: { color: Colors.text, fontSize: Type.display.fontSize * 1.5, fontWeight: '900', letterSpacing: -2 },
  dot: { color: Colors.accent },
  tagline: { color: Colors.textSecondary, ...Type.body, marginTop: Spacing.xs },
  card: {
    alignSelf: 'stretch',
    alignItems: 'center',
    gap: Spacing.md,
    marginTop: Spacing.xxl,
    paddingVertical: Spacing.xl,
    paddingHorizontal: Spacing.lg,
    borderRadius: Radius.lg,
    backgroundColor: Colors.surface,
  },
  badge: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: Colors.surfaceHigh,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { color: Colors.text, ...Type.headline },
  hint: { color: Colors.textSecondary, ...Type.caption },
  error: { color: Colors.danger, ...Type.caption, textAlign: 'center', lineHeight: 19, marginBottom: Spacing.sm },
});
