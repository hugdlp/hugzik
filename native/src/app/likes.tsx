import { LikedArt } from '@/components/library-art';
import { TrackListScreen } from '@/components/track-list-screen';
import { Colors } from '@/constants/theme';
import { likedTracks } from '@/lib/brain';

export default function LikesScreen() {
  return (
    <TrackListScreen
      title="Titres likés"
      kicker="Playlist"
      tint={Colors.accent}
      art={<LikedArt size={232} hero />}
      queryKey={['brain', 'likes']}
      load={likedTracks}
      empty="Touche le cœur d’un titre pour le retrouver ici."
    />
  );
}
