// Radio d'un artiste ou d'un genre, comme un mix : la liste des titres d'abord, on lance quand on veut. Le choix
// Connu / Melange / Inconnu refait la liste (chaque mode est garde 6 h par le cerveau).
import { useLocalSearchParams } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { DiscoverySlider, useDiscoveryMode } from '@/components/discovery';
import { TrackListScreen } from '@/components/track-list-screen';
import { Spacing, tileColor } from '@/constants/theme';
import { cover } from '@/lib/api';
import { radioMix } from '@/lib/brain';

const MODE_TEXT = {
  easy: 'Que du connu',
  medium: 'Du connu et du neuf',
  hard: 'Que des artistes que tu n’écoutes pas',
};

export default function RadioScreen() {
  const { prompt, title, kicker } = useLocalSearchParams<{ prompt: string; title?: string; kicker?: string }>();
  const [mode] = useDiscoveryMode();
  return (
    <TrackListScreen
      title={title ?? 'Radio'}
      kicker={kicker ?? 'Radio'}
      tint={tileColor(prompt)}
      queryKey={['brain', 'radio-mix', prompt, mode]}
      load={() => radioMix(prompt, mode)}
      heroOf={(_, tracks) => ({ meta: MODE_TEXT[mode], image: tracks[0] ? cover(tracks[0]) : null })}
      below={
        <View style={styles.modes}>
          <DiscoverySlider />
        </View>
      }
      empty="Rien trouvé pour cette radio."
    />
  );
}

const styles = StyleSheet.create({
  modes: { paddingHorizontal: Spacing.lg, paddingBottom: Spacing.md },
});
