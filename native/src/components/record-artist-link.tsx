// Lien vers l'artiste dans la rangee d'actions des pages album / fiche album (pilule qui se tronque).
import { SymbolView } from 'expo-symbols';
import { Pressable, StyleSheet, Text } from 'react-native';

import { Colors, Radius, Spacing, Type } from '@/constants/theme';

export function RecordArtistLink({ name, onPress }: { name: string; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      hitSlop={{ top: 6, bottom: 6 }}
      accessibilityLabel={`Voir l’artiste ${name}`}
      style={({ pressed }) => [styles.link, pressed && styles.pressed]}
    >
      <SymbolView name="person.fill" tintColor={Colors.text} size={13} />
      <Text numberOfLines={1} style={styles.text}>
        {name}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  link: {
    flexShrink: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 34,
    paddingHorizontal: Spacing.md,
    borderRadius: Radius.pill,
    backgroundColor: Colors.surfaceHigh,
  },
  pressed: { opacity: 0.6 },
  text: { flexShrink: 1, color: Colors.text, ...Type.caption, fontWeight: '700' },
});
