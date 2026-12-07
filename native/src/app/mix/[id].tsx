import { useLocalSearchParams } from 'expo-router';

import { TrackListScreen } from '@/components/track-list-screen';
import { mixById } from '@/lib/brain';

export default function MixScreen() {
  const { id, title } = useLocalSearchParams<{ id: string; title?: string }>();
  return (
    <TrackListScreen
      title={title ?? 'Mix'}
      queryKey={['brain', 'mix', id]}
      load={async () => (await mixById(id))?.tracks ?? []}
      empty="Ce mix n’existe plus : il est renouvelé chaque jour."
    />
  );
}
