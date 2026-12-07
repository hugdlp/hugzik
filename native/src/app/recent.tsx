import { IconArt } from '@/components/library-art';
import { TrackListScreen } from '@/components/track-list-screen';
import { cover } from '@/lib/api';
import { recentTracks } from '@/lib/brain';

export default function RecentScreen() {
  return (
    <TrackListScreen
      title="Écoutés récemment"
      kicker="Historique"
      art={<IconArt icon="clock.fill" size={232} hero />}
      // la pochette du dernier titre ecoute, floutee, en fond de l'en-tete
      heroOf={(_, tracks) => ({ image: tracks[0] ? cover(tracks[0]) : null })}
      queryKey={['brain', 'recent']}
      load={recentTracks}
      empty="Tes derniers titres écoutés apparaîtront ici."
    />
  );
}
