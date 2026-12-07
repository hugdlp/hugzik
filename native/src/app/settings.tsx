// Reglages : compte hugzik (jeton d'invitation), ListenBrainz, import de l'historique Spotify, a propos.
import Constants from 'expo-constants';
import * as Linking from 'expo-linking';
import { SymbolView } from 'expo-symbols';
import { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { PillButton, SettingsBlock, SettingsField, SettingsGroup, SettingsRow } from '@/components/explore-ui';
import { Screen, TopBar, useChromeInset } from '@/components/ui';
import { Colors, Radius, Spacing, Type } from '@/constants/theme';
import { importPageUrl, setListenBrainz, unsetListenBrainz } from '@/lib/brain';
import { useLibrary } from '@/lib/library';

export default function SettingsScreen() {
  const { user, signIn, signOut, refreshMe } = useLibrary();
  const [token, setToken] = useState('');
  const [lbToken, setLbToken] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null);
  const bottom = useChromeInset();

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
    <Screen>
      <TopBar title="Réglages" />
      <ScrollView
        contentContainerStyle={[styles.body, { paddingBottom: bottom }]}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
      >
        {message && (
          <View style={[styles.message, message.error && styles.messageError]}>
            <SymbolView
              name={message.error ? 'exclamationmark.triangle.fill' : 'checkmark.circle.fill'}
              tintColor={message.error ? Colors.danger : Colors.accent}
              size={16}
            />
            <Text style={[styles.messageText, message.error && styles.errorText]}>{message.text}</Text>
          </View>
        )}

        {!user ? (
          <SettingsGroup title="Compte">
            <SettingsBlock first>
              <Text style={styles.blockTitle}>Se connecter</Text>
              <Text style={styles.hint}>
                Ouvre le lien d’invitation reçu (hugzik://connexion?…) ou colle ici ton jeton. Il garde tes titres likés
                et tes écoutes.
              </Text>
              <SettingsField value={token} onChangeText={setToken} placeholder="Jeton" icon="key.fill" secure />
              <PillButton
                label="Se connecter"
                busy={busy === 'in'}
                disabled={!token.trim()}
                onPress={() => run('in', () => signIn(token))}
              />
            </SettingsBlock>
          </SettingsGroup>
        ) : (
          <>
            <SettingsGroup title="Compte">
              <View style={styles.profile}>
                <View style={styles.avatar}>
                  <Text style={styles.avatarLetter}>{user.name.charAt(0).toUpperCase()}</Text>
                </View>
                <View style={styles.flex}>
                  <Text style={styles.profileName} numberOfLines={1}>
                    {user.name}
                  </Text>
                  <Text style={styles.hint}>Connecté à hugzik</Text>
                </View>
              </View>
              <SettingsRow
                icon="rectangle.portrait.and.arrow.right"
                label="Se déconnecter"
                danger
                onPress={() => void signOut()}
              />
            </SettingsGroup>

            <SettingsGroup
              title="ListenBrainz"
              footer={
                user.listenbrainz
                  ? 'Tes écoutes partent sur ce compte : c’est ce qui nourrit tes recommandations.'
                  : undefined
              }
            >
              {user.listenbrainz ? (
                <>
                  <SettingsRow icon="waveform" label="Compte" value={user.listenbrainz} first />
                  <SettingsRow
                    icon="link"
                    label="Déconnecter ListenBrainz"
                    danger
                    busy={busy === 'lb'}
                    onPress={() => run('lb', async () => (await unsetListenBrainz(), refreshMe()))}
                  />
                </>
              ) : (
                <>
                  <SettingsBlock first>
                    <Text style={styles.hint}>
                      Crée un compte gratuit sur listenbrainz.org, puis colle ici ton jeton (Settings → User token).
                    </Text>
                    <SettingsField
                      value={lbToken}
                      onChangeText={setLbToken}
                      placeholder="Jeton ListenBrainz"
                      icon="key.fill"
                    />
                    <PillButton
                      label="Relier"
                      icon="link"
                      busy={busy === 'lb'}
                      disabled={!lbToken.trim()}
                      onPress={() =>
                        run(
                          'lb',
                          async () => (await setListenBrainz(lbToken.trim()), setLbToken(''), refreshMe()),
                          'ListenBrainz relié.',
                        )
                      }
                    />
                  </SettingsBlock>
                  <SettingsRow
                    icon="safari"
                    label="Ouvrir listenbrainz.org"
                    external
                    onPress={() => Linking.openURL('https://listenbrainz.org/settings/')}
                  />
                </>
              )}
            </SettingsGroup>

            <SettingsGroup
              title="Import Spotify"
              footer="Demande tes données « Historique de streaming étendu » à Spotify, puis dépose le zip sur la page d’import (ton jeton y est déjà rempli)."
            >
              <SettingsRow
                icon="square.and.arrow.down"
                label="Ouvrir la page d’import"
                external
                first
                onPress={() => Linking.openURL(importPageUrl())}
              />
            </SettingsGroup>
          </>
        )}

        <SettingsGroup title="À propos">
          <SettingsRow icon="music.note" label="hugzik" value={Constants.expoConfig?.version ?? ''} first />
          <SettingsRow icon="sparkles" label="Recommandations" value="ListenBrainz · MusicBrainz" />
        </SettingsGroup>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  body: { padding: Spacing.lg, gap: Spacing.xl },
  blockTitle: { color: Colors.text, ...Type.headline },
  hint: { color: Colors.textSecondary, ...Type.caption, lineHeight: 19 },
  profile: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, padding: Spacing.lg },
  avatar: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: Colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarLetter: { color: Colors.onAccent, ...Type.title },
  profileName: { color: Colors.text, ...Type.headline },
  message: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    padding: Spacing.md,
    borderRadius: Radius.md,
    backgroundColor: Colors.accentSoft,
  },
  messageError: { backgroundColor: Colors.surface, borderWidth: 1, borderColor: Colors.danger },
  messageText: { flex: 1, color: Colors.text, ...Type.caption },
  errorText: { color: Colors.danger },
});
