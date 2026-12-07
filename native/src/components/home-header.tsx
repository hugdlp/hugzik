// En-tete de l'accueil : lueur d'accent, salutation selon l'heure, avatar (reglages), potes et reglages.
import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { IconButton, TabHeader } from '@/components/ui';
import { Colors, Gradients, Radius, Type } from '@/constants/theme';
import { useLibrary } from '@/lib/library';

/** « Bonjour » de 5 h a 12 h, « Bon après-midi » jusqu'a 18 h, « Bonsoir » sinon. */
export function greeting(date = new Date()): string {
  const h = date.getHours();
  if (h >= 5 && h < 12) return 'Bonjour';
  if (h >= 12 && h < 18) return 'Bon après-midi';
  return 'Bonsoir';
}

const AVATAR = 32;
const GLOW = 300;

/** Lueur d'accent en haut de l'ecran (derriere l'en-tete, sous la barre d'etat). */
export function HomeGlow() {
  return <View pointerEvents="none" style={styles.glow} />;
}

export function HomeHeader() {
  const insets = useSafeAreaInsets();
  const { user } = useLibrary();
  const initial = user?.name && user.name !== '…' ? user.name.slice(0, 1).toUpperCase() : '';
  return (
    <View style={{ paddingTop: insets.top }}>
      <TabHeader
        title={greeting()}
        left={
          <Pressable
            onPress={() => router.push('/settings')}
            hitSlop={8}
            accessibilityLabel={user ? 'Mon compte' : 'Se connecter'}
            style={({ pressed }) => [styles.avatar, !user && styles.avatarGuest, pressed && styles.pressed]}
          >
            {initial ? (
              <Text style={styles.initial}>{initial}</Text>
            ) : (
              <SymbolView
                name={user ? 'person.fill' : 'person.crop.circle.badge.plus'}
                tintColor={user ? Colors.onAccent : Colors.text}
                size={18}
              />
            )}
          </Pressable>
        }
        right={
          <>
            {user && <IconButton name="person.2" label="Les potes" onPress={() => router.push('/friends')} />}
            <IconButton name="gearshape" label="Réglages" onPress={() => router.push('/settings')} />
          </>
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  glow: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: GLOW,
    experimental_backgroundImage: Gradients.homeGlow,
  },
  avatar: {
    width: AVATAR,
    height: AVATAR,
    borderRadius: Radius.pill,
    backgroundColor: Colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarGuest: { backgroundColor: Colors.surfaceHigh },
  pressed: { opacity: 0.6 },
  initial: { color: Colors.onAccent, ...Type.headline, fontWeight: '800' },
});
