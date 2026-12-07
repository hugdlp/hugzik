import { useLocalSearchParams } from 'expo-router';

import { MixArt } from '@/components/library-art';
import { TrackListScreen } from '@/components/track-list-screen';
import { tileColor } from '@/constants/theme';
import { cover } from '@/lib/api';
import { mixById } from '@/lib/brain';

export default function MixScreen() {
  const { id, title } = useLocalSearchParams<{ id: string; title?: string }>();
  return (
    <TrackListScreen
      title={title ?? 'Mix'}
      kicker="Mix"
      tint={tileColor(id)}
      queryKey={['brain', 'mix', id]}
      load={() => mixById(id)}
      tracksOf={(mix) => mix?.tracks ?? []}
      // sa mosaique de pochettes (ou sa couleur), la premiere pochette floutee en fond
      heroOf={(mix, tracks) =>
        mix
          ? {
              meta: mix.subtitle,
              art: <MixArt mix={mix} size={232} hero />,
              image: tracks[0] ? cover(tracks[0]) : null,
            }
          : {}
      }
      empty="Ce mix n’existe plus : il est renouvelé chaque jour."
    />
  );
}
