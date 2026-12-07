// Ouvrir un artiste connu seulement par son nom (ListenBrainz, tes artistes) : on cherche son id YouTube Music.
import { router } from 'expo-router';

import { searchArtists } from './api';

export async function openArtistByName(name: string): Promise<boolean> {
  const found = (await searchArtists(name).catch(() => []))[0];
  if (!found) return false;
  router.push({ pathname: '/artist/[id]', params: { id: found.id } });
  return true;
}
