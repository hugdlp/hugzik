// Coeur : ajoute / retire le titre des titres likes (cache si personne n'est connecte).
import * as Haptics from 'expo-haptics';
import { SymbolView } from 'expo-symbols';
import { Pressable, StyleSheet } from 'react-native';

import { Colors } from '@/constants/theme';
import type { Track } from '@/lib/api';
import { useLibrary } from '@/lib/library';

export function LikeButton({ track, size = 24 }: { track: Track; size?: number }) {
  const { user, isLiked, toggleLike } = useLibrary();
  if (!user) return null;
  const liked = isLiked(track.id);
  return (
    <Pressable
      onPress={() => {
        // petit retour au doigt, comme les grands lecteurs
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
        toggleLike(track);
      }}
      hitSlop={10}
      accessibilityRole="button"
      accessibilityLabel={liked ? 'Retirer des titres likés' : 'Liker'}
      style={({ pressed }) => [styles.button, pressed && styles.pressed]}
    >
      <SymbolView name={liked ? 'heart.fill' : 'heart'} tintColor={liked ? Colors.accent : Colors.text} size={size} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: { minWidth: 32, minHeight: 32, alignItems: 'center', justifyContent: 'center' },
  pressed: { transform: [{ scale: 0.85 }], opacity: 0.8 },
});
