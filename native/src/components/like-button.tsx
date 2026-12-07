// Coeur : ajoute / retire le titre des titres likes (cache si personne n'est connecte).
import { SymbolView } from 'expo-symbols';
import { Pressable } from 'react-native';

import { Colors } from '@/constants/theme';
import type { Track } from '@/lib/api';
import { useLibrary } from '@/lib/library';

export function LikeButton({ track, size = 24 }: { track: Track; size?: number }) {
  const { user, isLiked, toggleLike } = useLibrary();
  if (!user) return null;
  const liked = isLiked(track.id);
  return (
    <Pressable onPress={() => toggleLike(track)} hitSlop={10} accessibilityLabel={liked ? 'Retirer des titres likés' : 'Liker'}>
      <SymbolView name={liked ? 'heart.fill' : 'heart'} tintColor={liked ? Colors.accent : Colors.text} size={size} />
    </Pressable>
  );
}
