// Onglet Accueil : salutation, raccourcis et « Pour toi » (la recherche vit dans l'onglet Rechercher).
import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { ForYou } from '@/components/for-you';
import { HomeGlow, HomeHeader } from '@/components/home-header';
import { Screen, useChromeInset } from '@/components/ui';
import { Colors, Radius, Spacing, Type } from '@/constants/theme';
import { hasMusicAccess } from '@/lib/api';
import { useLibrary } from '@/lib/library';

function Header() {
  return (
    <>
      <HomeGlow />
      <HomeHeader />
    </>
  );
}

export default function HomeScreen() {
  const { user, ready } = useLibrary();
  const bottom = useChromeInset();

  if (user) {
    return (
      <Screen top={false}>
        <ForYou header={<Header />} />
      </Screen>
    );
  }

  // pas de compte : la recherche marche si le serveur de musique est ouvert, sinon il faut le jeton d'invitation
  const canListen = hasMusicAccess() || !ready;
  return (
    <Screen top={false}>
      <ScrollView contentContainerStyle={{ paddingBottom: bottom }}>
        <Header />
        <View style={styles.welcome}>
          <View style={styles.badge}>
            <SymbolView name={canListen ? 'music.note' : 'envelope.open.fill'} tintColor={Colors.onAccent} size={30} />
          </View>
          <Text style={styles.title}>{canListen ? 'Lance la musique' : 'Bienvenue sur hugzik'}</Text>
          <Text style={styles.text}>
            {canListen
              ? 'Cherche un titre ou un artiste pour lancer la musique. Connecte-toi pour tes mixes, ta daylist et tes recos.'
              : 'Ouvre le lien d’invitation que t’a envoyé Hugo, ou colle ton jeton dans les réglages.'}
          </Text>
          {canListen ? (
            <Pressable
              style={({ pressed }) => [styles.button, pressed && styles.pressed]}
              onPress={() => router.push('/search')}
            >
              <SymbolView name="magnifyingglass" tintColor={Colors.onAccent} size={16} />
              <Text style={styles.buttonText}>Rechercher</Text>
            </Pressable>
          ) : null}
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
