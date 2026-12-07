import { TrackListScreen } from '@/components/track-list-screen';
import { recentTracks } from '@/lib/brain';

export default function RecentScreen() {
  return (
    <TrackListScreen
      title="Écoutés récemment"
      queryKey={['brain', 'recent']}
      load={recentTracks}
      empty="Tes derniers titres écoutés apparaîtront ici."
    />
  );
}
