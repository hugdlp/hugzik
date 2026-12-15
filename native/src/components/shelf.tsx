// Rayon horizontal avec titre de section (accueil, pages artiste / genre, fil des potes).
import type { ReactNode } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import { SectionHeader } from '@/components/ui';
import { Spacing } from '@/constants/theme';

export function Shelf({
  title,
  subtitle,
  children,
  action,
  tight,
}: {
  title: string;
  subtitle?: string;
  children: ReactNode;
  action?: ReactNode;
  /** premier element d'un bloc deja titre : moins d'espace au-dessus */
  tight?: boolean;
}) {
  return (
    <View style={tight ? styles.tight : styles.wrap}>
      <SectionHeader title={title} subtitle={subtitle} action={action} />
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        decelerationRate="fast"
        contentContainerStyle={styles.row}
      >
        {children}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginTop: Spacing.xxl },
  tight: { marginTop: Spacing.xs },
  row: { paddingHorizontal: Spacing.lg, gap: Spacing.lg },
});
