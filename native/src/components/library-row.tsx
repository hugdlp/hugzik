// Ligne de la bibliotheque : vignette 64 px a gauche, titre gras, sous-titre gris (facon bibliotheque de streaming).
import { Image } from 'expo-image';
import { SymbolView } from 'expo-symbols';
import type { ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { Colors, Radius, Spacing, Type } from '@/constants/theme';

export const LIBRARY_ART = 64;

export function LibraryRow({
  title,
  subtitle,
  art,
  image,
  round,
  loading,
  onPress,
}: {
  title: string;
  subtitle?: string;
  /** vignette personnalisee (tuile, mosaique) */
  art?: ReactNode;
  /** sinon une image */
  image?: string | null;
  round?: boolean;
  /** ouverture en cours (artiste cherche par son nom) */
  loading?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
    >
      {art ?? (
        <Image source={image} style={[styles.image, round && styles.round]} contentFit="cover" transition={150} />
      )}
      <View style={styles.texts}>
        <Text numberOfLines={1} style={styles.title}>
          {title}
        </Text>
        {subtitle ? (
          <Text numberOfLines={1} style={styles.subtitle}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {loading ? (
        <ActivityIndicator color={Colors.textSecondary} />
      ) : (
        <SymbolView name="chevron.right" tintColor={Colors.textMuted} size={14} />
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.sm,
  },
  pressed: { backgroundColor: Colors.surface },
  image: { width: LIBRARY_ART, height: LIBRARY_ART, borderRadius: Radius.sm, backgroundColor: Colors.surfaceHigh },
  round: { borderRadius: LIBRARY_ART / 2 },
  texts: { flex: 1, minWidth: 0, gap: 3 },
  title: { color: Colors.text, ...Type.headline },
  subtitle: { color: Colors.textSecondary, ...Type.caption },
});
