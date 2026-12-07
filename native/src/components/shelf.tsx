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
}: {
  title: string;
  subtitle?: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <View style={styles.wrap}>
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
  row: { paddingHorizontal: Spacing.lg, gap: Spacing.lg },
});
