import { TrackListScreen } from '@/components/track-list-screen';
import { likedTracks } from '@/lib/brain';

export default function LikesScreen() {
  return (
    <TrackListScreen
      title="Titres likés"
      queryKey={['brain', 'likes']}
      load={likedTracks}
      empty="Touche le cœur d'un titre pour le retrouver ici."
    />
  );
}
