// Client de l'API du serveur musike (server/ de ce depot), qui tourne sur le Raspberry Pi.
// Meme format de titre que server/src/types.ts.
export type Track = {
  id: string;
  title: string;
  artist: string;
  album?: string;
  artistId?: string;
  duration: number;
  thumb: string;
  art: string;
  kind: 'song' | 'video';
};

export const BASE_URL = (process.env.EXPO_PUBLIC_HUGZIK_URL ?? 'http://localhost:4180').replace(/\/$/, '');
// Jeton maitre (build de dev de Hugo seulement). Les potes ecoutent avec le jeton de leur invitation,
// que musike verifie aupres du cerveau : on ne distribue jamais le jeton maitre.
const MASTER = process.env.EXPO_PUBLIC_HUGZIK_TOKEN ?? '';
let userToken: string | null = null;

/** Appele par brain.ts quand le pote se connecte ou se deconnecte. */
export function setUserToken(t: string | null): void {
  userToken = t;
}

/** Peut-on ecouter (jeton perso ou jeton maitre) ? */
export function hasMusicAccess(): boolean {
  return !!(userToken || MASTER);
}

const token = () => userToken || MASTER;
// langue des textes renvoyes par le serveur (musike : en ou pt-BR)
const LANG = 'en';

function headers(): Record<string, string> {
  const h: Record<string, string> = { 'accept-language': LANG };
  if (token()) h.Authorization = `Bearer ${token()}`;
  return h;
}

async function request<T>(path: string, init?: { method?: string; signal?: AbortSignal }): Promise<T> {
  const res = await fetch(`${BASE_URL}/api${path}`, { method: init?.method, headers: headers(), signal: init?.signal });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body?.error ?? `HTTP ${res.status}`);
  }
  return res.json() as Promise<T>;
}

export async function searchTracks(q: string, signal?: AbortSignal): Promise<Track[]> {
  return (await request<{ tracks: Track[] }>(`/search?q=${encodeURIComponent(q)}`, { signal })).tracks;
}

export async function radioFor(id: string): Promise<Track[]> {
  return (await request<{ tracks: Track[] }>(`/radio/${id}`)).tracks;
}

// Titres deja prepares recemment : le serveur garde le debut du fichier 10 min, inutile de redemander avant.
const PREPARE_MEMO_MS = 5 * 60_000;
const prepared = new Map<string, number>();

/**
 * Fait resoudre le flux a l'avance par le serveur (URL YouTube + debut du fichier en memoire sur le Pi) : le titre
 * demarre sans attendre YouTube. Sans effet si le titre a deja ete prepare il y a moins de 5 min.
 */
export function prepare(id: string): void {
  const at = prepared.get(id);
  if (at && Date.now() - at < PREPARE_MEMO_MS) return;
  if (prepared.size > 300) prepared.clear();
  prepared.set(id, Date.now());
  void request(`/prepare/${id}`, { method: 'POST' }).catch(() => prepared.delete(id));
}

/** Prepare les `max` premiers titres d'une liste (ex. ceux visibles a l'ecran), pour un demarrage immediat. */
export function prepareMany(ids: string[], max = 4): void {
  for (const id of ids.slice(0, max)) prepare(id);
}

// Le jeton passe aussi dans l'URL : le lecteur natif ne renvoie pas toujours les en-tetes sur chaque requete Range.
export function streamUrl(id: string): string {
  const t = token();
  return `${BASE_URL}/api/stream/${id}/audio${t ? `?t=${encodeURIComponent(t)}` : ''}`;
}

/**
 * Source pour la playlist native d'expo-audio. Toujours un objet : `AudioPlaylist.add()` refuse une simple
 * chaine sur iOS (« cannot be cast to type AudioSource »), meme si le type TypeScript l'accepte.
 */
export function streamSource(id: string): { uri: string; headers?: Record<string, string> } {
  const t = token();
  return { uri: streamUrl(id), headers: t ? { Authorization: `Bearer ${t}` } : undefined };
}

export function artistLine(t: Track): string {
  return t.artist || 'Artiste inconnu';
}

export function cover(t: Track): string | null {
  return t.art || t.thumb || null;
}

export function formatTime(sec: number | null | undefined): string {
  if (!sec || !Number.isFinite(sec) || sec < 0) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

// ---------- pages artiste / album (musike) ----------

export type AlbumCard = { id: string; title: string; artist: string; year: string; thumb: string; art: string };
export type ArtistCard = { id: string; name: string; info: string; thumb: string; art: string };
export type ArtistPage = {
  id: string;
  name: string;
  description: string;
  banner: string;
  tracks: Track[];
  albums: AlbumCard[];
  singles: AlbumCard[];
  /** « Les fans aiment aussi » de YouTube Music (ajout hugzik dans server/). */
  related?: ArtistCard[];
};
export type AlbumPage = {
  id: string;
  title: string;
  artist: string;
  artistId: string | null;
  kind: string;
  info: string;
  thumb: string;
  art: string;
  tracks: Track[];
};

export const artistPage = (id: string) => request<ArtistPage>(`/artists/${encodeURIComponent(id)}`);
export const albumPage = (id: string) => request<AlbumPage>(`/albums/${encodeURIComponent(id)}`);
export async function searchArtists(q: string): Promise<ArtistCard[]> {
  return (await request<{ artists: ArtistCard[] }>(`/search/artists?q=${encodeURIComponent(q)}`)).artists;
}
