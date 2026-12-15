// Onglet Accueil : salutation, champ de recherche, puis « Pour toi » ; des 2 lettres tapees, les resultats a la place.
import { router } from 'expo-router';
import { useState } from 'react';
import { SymbolView } from 'expo-symbols';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { ForYou } from '@/components/for-you';
import { HomeGlow, HomeHeader } from '@/components/home-header';
import { SearchField, SearchResults, useDebounced } from '@/components/search-panel';
import { Screen, useChromeInset } from '@/components/ui';
import { Colors, Radius, Spacing, Type } from '@/constants/theme';
import { hasMusicAccess } from '@/lib/api';
import { useLibrary } from '@/lib/library';

export default function HomeScreen() {
  const { user, ready } = useLibrary();
  const bottom = useChromeInset();
  const [text, setText] = useState('');
  const q = useDebounced(text.trim(), 350);

  // en-tete et champ fixes (le champ garde le clavier quand les resultats remplacent l'accueil)
  const top = (
    <>
      <HomeGlow />
      <HomeHeader />
      <SearchField value={text} onChange={setText} />
    </>
  );
  if (q.length >= 2) {
    return (
      <Screen top={false}>
        {top}
        <SearchResults q={q} />
      </Screen>
    );
  }
  if (user) {
    return (
      <Screen top={false}>
        {top}
        <ForYou />
      </Screen>
    );
  }

  // pas de compte : la recherche marche si le serveur de musique est ouvert, sinon il faut le jeton d'invitation
  const canListen = hasMusicAccess() || !ready;
  return (
    <Screen top={false}>
      {top}
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: bottom }}>
        <View style={styles.welcome}>
          <View style={styles.badge}>
            <SymbolView name={canListen ? 'music.note' : 'envelope.open.fill'} tintColor={Colors.onAccent} size={30} />
          </View>
          <Text style={styles.title}>{canListen ? 'Lance la musique' : 'Bienvenue sur hugzik'}</Text>
          <Text style={styles.text}>
            {canListen
              ? 'Cherche un titre ou un artiste ci-dessus pour lancer la musique. Connecte-toi pour tes mixes, ta daylist et tes recos.'
              : 'Ouvre le lien d’invitation que t’a envoyé Hugo, ou colle ton jeton dans les réglages.'}
          </Text>
          <Pressable
            style={({ pressed }) => [canListen ? styles.ghost : styles.button, pressed && styles.pressed]}
            onPress={() => router.push('/settings')}
          >
            <Text style={canListen ? styles.ghostText : styles.buttonText}>
              {canListen ? 'Se connecter' : 'Coller mon jeton'}
            </Text>
          </Pressable>
        </View>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  welcome: { marginHorizontal: Spacing.xl, marginTop: Spacing.xxl, gap: Spacing.md },
  badge: {
    width: 64,
    height: 64,
    borderRadius: Radius.pill,
    backgroundColor: Colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: Spacing.sm,
  },
  title: { color: Colors.text, ...Type.display },
  text: { color: Colors.textSecondary, ...Type.body, lineHeight: 22 },
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.sm,
    height: 48,
    marginTop: Spacing.sm,
    borderRadius: Radius.pill,
    backgroundColor: Colors.accent,
  },
  buttonText: { color: Colors.onAccent, ...Type.headline, fontWeight: '800' },
  ghost: {
    alignItems: 'center',
    justifyContent: 'center',
    height: 48,
    borderRadius: Radius.pill,
    borderWidth: 1,
    borderColor: Colors.textMuted,
  },
  ghostText: { color: Colors.text, ...Type.headline },
  pressed: { opacity: 0.7, transform: [{ scale: 0.98 }] },
});
