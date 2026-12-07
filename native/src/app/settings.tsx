// Reglages : compte hugzik (jeton d'invitation), ListenBrainz, import de l'historique Spotify.
import { router } from 'expo-router';
import * as Linking from 'expo-linking';
import { SymbolView } from 'expo-symbols';
import { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Colors, Radius } from '@/constants/theme';
import { importPageUrl, setListenBrainz, unsetListenBrainz } from '@/lib/brain';
import { useLibrary } from '@/lib/library';

function Button({ label, onPress, busy, kind = 'primary' }: { label: string; onPress: () => void; busy?: boolean; kind?: 'primary' | 'ghost' }) {
  return (
    <Pressable onPress={onPress} disabled={busy} style={[styles.button, kind === 'ghost' && styles.ghost]}>
      {busy ? (
        <ActivityIndicator color={kind === 'ghost' ? Colors.text : Colors.onAccent} />
      ) : (
        <Text style={[styles.buttonText, kind === 'ghost' && styles.ghostText]}>{label}</Text>
      )}
    </Pressable>
  );
}

export default function SettingsScreen() {
  const { user, signIn, signOut, refreshMe } = useLibrary();
  const [token, setToken] = useState('');
  const [lbToken, setLbToken] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null);

  const run = async (key: string, fn: () => Promise<unknown>, ok?: string) => {
    setBusy(key);
    setMessage(null);
    try {
      await fn();
      if (ok) setMessage({ text: ok });
    } catch (e) {
      setMessage({ text: (e as Error).message, error: true });
    } finally {
      setBusy(null);
    }
  };

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'bottom']}>
      <View style={styles.top}>
        <Pressable onPress={() => router.back()} hitSlop={12}>
          <SymbolView name="chevron.left" tintColor={Colors.text} size={22} />
        </Pressable>
        <Text style={styles.heading}>Réglages</Text>
      </View>
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        {!user ? (
          <View style={styles.card}>
            <Text style={styles.title}>Se connecter</Text>
            <Text style={styles.hint}>
              Ouvre le lien d’invitation reçu (hugzik://connexion?…) ou colle ici ton jeton. Il garde tes titres likés et
              tes écoutes.
            </Text>
            <TextInput
              value={token}
              onChangeText={setToken}
              placeholder="Jeton"
              placeholderTextColor={Colors.textSecondary}
              autoCapitalize="none"
              autoCorrect={false}
              secureTextEntry
              style={styles.input}
            />
            <Button label="Se connecter" busy={busy === 'in'} onPress={() => run('in', () => signIn(token))} />
          </View>
        ) : (
          <>
            <View style={styles.card}>
              <Text style={styles.title}>Connecté : {user.name}</Text>
              <Button label="Se déconnecter" kind="ghost" onPress={() => void signOut()} />
            </View>

            <View style={styles.card}>
              <Text style={styles.title}>ListenBrainz</Text>
              {user.listenbrainz ? (
                <>
                  <Text style={styles.hint}>
                    Tes écoutes partent sur le compte {user.listenbrainz} : c’est ce qui nourrira tes recommandations.
                  </Text>
                  <Button
                    label="Déconnecter ListenBrainz"
                    kind="ghost"
                    busy={busy === 'lb'}
                    onPress={() => run('lb', async () => (await unsetListenBrainz(), refreshMe()))}
                  />
                </>
              ) : (
                <>
                  <Text style={styles.hint}>
                    Crée un compte gratuit sur listenbrainz.org, puis colle ici ton jeton (Settings → User token).
                  </Text>
                  <Pressable onPress={() => Linking.openURL('https://listenbrainz.org/settings/')}>
                    <Text style={styles.link}>Ouvrir listenbrainz.org</Text>
                  </Pressable>
                  <TextInput
                    value={lbToken}
                    onChangeText={setLbToken}
                    placeholder="Jeton ListenBrainz"
                    placeholderTextColor={Colors.textSecondary}
                    autoCapitalize="none"
                    autoCorrect={false}
                    style={styles.input}
                  />
                  <Button
                    label="Relier"
                    busy={busy === 'lb'}
                    onPress={() => run('lb', async () => (await setListenBrainz(lbToken.trim()), setLbToken(''), refreshMe()), 'ListenBrainz relié.')}
                  />
                </>
              )}
            </View>

            <View style={styles.card}>
              <Text style={styles.title}>Historique Spotify</Text>
              <Text style={styles.hint}>
                Demande tes données « Historique de streaming étendu » à Spotify, puis dépose le zip sur la page
                d’import (ton jeton y est déjà rempli).
              </Text>
              <Button label="Ouvrir la page d'import" kind="ghost" onPress={() => Linking.openURL(importPageUrl())} />
            </View>
          </>
        )}
        {message && <Text style={[styles.message, message.error && styles.error]}>{message.text}</Text>}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Colors.background },
  top: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 16, paddingVertical: 8 },
  heading: { flex: 1, color: Colors.text, fontSize: 24, fontWeight: '800' },
  body: { padding: 16, gap: 16 },
  card: { backgroundColor: Colors.surface, borderRadius: Radius.lg, padding: 16, gap: 12 },
  title: { color: Colors.text, fontSize: 17, fontWeight: '700' },
  hint: { color: Colors.textSecondary, fontSize: 14, lineHeight: 20 },
  link: { color: Colors.accent, fontWeight: '600' },
  input: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: Radius.md,
    backgroundColor: Colors.surfaceHigh,
    color: Colors.text,
    fontSize: 16,
  },
  button: { backgroundColor: Colors.accent, borderRadius: 999, paddingVertical: 12, alignItems: 'center' },
  buttonText: { color: Colors.onAccent, fontWeight: '700', fontSize: 15 },
  ghost: { backgroundColor: 'transparent', borderWidth: 1, borderColor: Colors.border },
  ghostText: { color: Colors.text },
  message: { color: Colors.textSecondary, textAlign: 'center' },
  error: { color: Colors.danger },
});
