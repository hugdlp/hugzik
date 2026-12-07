// Lien d'invitation hugzik://connexion?token=... : connecte le pote puis revient a l'accueil.
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Colors } from '@/constants/theme';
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
    <SafeAreaView style={styles.screen}>
      {error ? (
        <>
          <Text style={styles.error}>{error}</Text>
          <Pressable onPress={() => router.replace('/')}>
            <Text style={styles.link}>Retour</Text>
          </Pressable>
        </>
      ) : (
        <>
          <ActivityIndicator color={Colors.textSecondary} />
          <Text style={styles.hint}>Connexion…</Text>
        </>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Colors.background, alignItems: 'center', justifyContent: 'center', gap: 16 },
  hint: { color: Colors.textSecondary },
  error: { color: Colors.danger, textAlign: 'center', paddingHorizontal: 24 },
  link: { color: Colors.accent, fontWeight: '700' },
});
