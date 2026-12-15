// Client du « cerveau » (brain/ de ce depot, sur le VPS) : compte, likes, ecoutes, ListenBrainz.
// Le jeton du pote est garde dans AsyncStorage ; les ecoutes non envoyees (hors ligne) attendent dans une file.
import AsyncStorage from '@react-native-async-storage/async-storage';

import { BASE_URL, setUserToken, type Track } from './api';

const TOKEN_KEY = 'hugzik.brainToken';
const PENDING_KEY = 'hugzik.pendingListens';

let token: string | null = null;

export async function loadToken(): Promise<string | null> {
  token = await AsyncStorage.getItem(TOKEN_KEY);
  setUserToken(token);
  return token;
}

export async function saveToken(t: string | null): Promise<void> {
  token = t;
  setUserToken(t);
  if (t) await AsyncStorage.setItem(TOKEN_KEY, t);
  else await AsyncStorage.removeItem(TOKEN_KEY);
}

export function currentToken(): string | null {
  return token;
}

export class BrainError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

async function call<T>(path: string, init?: { method?: string; body?: unknown; tokenOverride?: string }): Promise<T> {
  const t = init?.tokenOverride ?? token;
  if (!t) throw new BrainError(401, 'pas connecte');
  const res = await fetch(`${BASE_URL}/brain${path}`, {
    method: init?.method ?? 'GET',
    headers: { authorization: `Bearer ${t}`, ...(init?.body ? { 'content-type': 'application/json' } : {}) },
    body: init?.body ? JSON.stringify(init.body) : undefined,
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new BrainError(res.status, body?.detail ?? `HTTP ${res.status}`);
  }
  return res.json() as Promise<T>;
}

export type Me = { name: string; listenbrainz: string | null };

export const me = (tokenOverride?: string) => call<Me>('/me', { tokenOverride });
export const setListenBrainz = (lbToken: string) =>
  call<{ listenbrainz: string }>('/me/listenbrainz', { method: 'PUT', body: { token: lbToken } });
export const unsetListenBrainz = () => call('/me/listenbrainz', { method: 'DELETE' });

export const likedTracks = async () => (await call<{ tracks: Track[] }>('/likes?limit=500')).tracks;
export const likedIds = async () => (await call<{ ids: string[] }>('/likes/ids')).ids;
export const like = (t: Track) => call(`/likes/${t.id}`, { method: 'PUT', body: t });
export const unlike = (id: string) => call(`/likes/${id}`, { method: 'DELETE' });
export const recentTracks = async () => (await call<{ tracks: Track[] }>('/recent?limit=100')).tracks;

export function importPageUrl(): string {
  return `${BASE_URL}/brain/import${token ? `#token=${encodeURIComponent(token)}` : ''}`;
}

// ---------- ecoutes ----------

export type Listen = { track: Track; started_at: string; played_ms: number; outcome: 'complete' | 'skip' };

export function nowPlaying(t: Track): void {
  if (token) void call('/now-playing', { method: 'POST', body: t }).catch(() => {});
}

let flushing = false;

/** Envoie l'ecoute ; si le reseau manque, elle est gardee et renvoyee avec la suivante. */
export async function recordListen(l: Listen): Promise<void> {
  if (!token) return;
  const pending: Listen[] = JSON.parse((await AsyncStorage.getItem(PENDING_KEY)) ?? '[]');
  pending.push(l);
  await AsyncStorage.setItem(PENDING_KEY, JSON.stringify(pending.slice(-500)));
  await flushListens();
}

export async function flushListens(): Promise<void> {
  if (!token || flushing) return;
  flushing = true;
  try {
    let pending: Listen[] = JSON.parse((await AsyncStorage.getItem(PENDING_KEY)) ?? '[]');
    while (pending.length) {
      try {
        await call('/listens', { method: 'POST', body: pending[0] });
      } catch (e) {
        // erreur de donnees (4xx hors 401) : on jette l'ecoute ; reseau / serveur : on reessaiera plus tard
        if (!(e instanceof BrainError) || e.status === 401 || e.status >= 500) break;
      }
      pending = pending.slice(1);
      await AsyncStorage.setItem(PENDING_KEY, JSON.stringify(pending));
    }
  } finally {
    flushing = false;
  }
}

// ---------- decouverte (brique 2) ----------

export type Section = { id: string; title: string; subtitle: string; tracks: Track[] };
export type ForYou = {
  listenbrainz: string | null;
  sections: Section[];
  artists: { name: string; score: number }[];
  builtAt: number;
};
/** easy = que du connu, hard = que de l'inconnu (modes de la radio ListenBrainz). */
export type DiscoveryMode = 'easy' | 'medium' | 'hard';

export const forYou = (refresh = false) => call<ForYou>(`/for-you${refresh ? '?refresh=true' : ''}`);
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** La radio d'un artiste ou d'un genre, comme un mix a ouvrir (gardee 6 h par le cerveau). */
export async function radioMix(prompt: string, mode: DiscoveryMode): Promise<Track[]> {
  const path = `/radio/mix?prompt=${encodeURIComponent(prompt)}&mode=${mode}`;
  // premiere ouverture : la radio se cherche (quelques secondes), on redemande
  for (let i = 0; i < 20; i++) {
    const r = await call<Building & { tracks: Track[] }>(path);
    if (r.status === 'ready') return r.tracks;
    if (r.status === 'error') throw new BrainError(503, 'radio indisponible, réessaie dans un moment');
    await wait(3000);
  }
  throw new BrainError(504, 'la radio met trop de temps à se préparer');
}
/** Genres par nom ou autre nom (« DnB », « J-Funk »...) ; `alias` : le nom qui a repondu, s'il n'est pas le nom. */
export const searchGenres = async (q: string) =>
  (await call<{ genres: (GenreRef & { alias: string | null })[] }>(`/genres/search?q=${encodeURIComponent(q)}`)).genres;
export async function similarArtists(name: string): Promise<{ name: string; mbid: string }[]> {
  return (
    await call<{ artists: { name: string; mbid: string }[] }>(`/similar-artists?name=${encodeURIComponent(name)}`)
  ).artists;
}

/** Prompt LB Radio pour un artiste (les parentheses delimitent le nom). */
export const artistPrompt = (name: string) => `artist:(${name.replace(/[()]/g, ' ').trim()})`;

// ---------- exploration facon Rate Your Music (brique 3) ----------

export type GenreRef = { mbid: string; name: string };
export type AlbumRef = {
  mbid: string;
  title: string;
  artist: string;
  year: number | null;
  cover: string;
  listeners?: number;
  /** pourquoi on te le propose (terriers) */
  why?: string;
};
export type GenrePage = GenreRef & {
  description: string;
  parents: GenreRef[];
  children: GenreRef[];
  albums: AlbumRef[];
  deeper: AlbumRef[];
  artists: string[];
  /** building : page partielle, le reste arrive (redemander toutes les 2-3 s) */
  status?: 'ready' | 'building';
};
export type FriendRating = { name: string; rating: number };
export type Ratings = { myRating: number | null; average: number | null; friends: FriendRating[] };
export type RecordPage = AlbumRef &
  Ratings & {
    artistMbid: string | null;
    type: string;
    genres: GenreRef[];
    label: string | null;
    country: string | null;
    listeners: number;
    holes: { title: string; items: AlbumRef[] }[];
    /** building : les « terriers » (holes) arrivent encore */
    status?: 'ready' | 'building';
  };
export type ChartEntry = AlbumRef & {
  average: number;
  votes: number;
  myRating: number | null;
  ratings: FriendRating[];
};

export const genres = () => call<{ genres: GenreRef[]; mine: GenreRef[] }>('/genres');
export const genrePage = (mbid: string) => call<GenrePage>(`/genres/${mbid}`);
export const recordPage = (mbid: string) => call<RecordPage>(`/albums/${mbid}`);
export const recordYoutubeAlbum = async (mbid: string) =>
  (await call<{ album: string | null }>(`/albums/${mbid}/youtube`)).album;
/** Titres de l'album un par un (tracklist MusicBrainz), quand YouTube Music n'a pas l'album entier. */
export const recordTracks = async (mbid: string) => (await call<{ tracks: Track[] }>(`/albums/${mbid}/tracks`)).tracks;
/** `rating` en demi-etoiles (1 a 10), null pour retirer la note. */
export const rateRecord = (mbid: string, rating: number | null) =>
  call<Ratings>(`/albums/${mbid}/rating`, { method: 'PUT', body: { rating } });
export async function charts(params: {
  who: 'friends' | 'me';
  decade?: number;
  genre?: string;
}): Promise<ChartEntry[]> {
  const q = new URLSearchParams({ who: params.who });
  if (params.decade) q.set('decade', String(params.decade));
  if (params.genre) q.set('genre', params.genre);
  return (await call<{ albums: ChartEntry[] }>(`/charts?${q}`)).albums;
}

// ---------- mixes et daylist (brique 4) ----------

export type Mix = {
  id: string;
  title: string;
  subtitle: string;
  tags?: string[];
  tracks: Track[];
  endsAt?: string;
  /** mix de l'accueil : sorte, artistes, photo de l'artiste en tete et des suivants (avant d'avoir les titres) */
  kind?: 'daily' | 'artist' | 'genre' | 'personal';
  /** mix personnalise : son onglet */
  family?: MixFamily;
  artists?: string[];
  image?: string | null;
  covers?: string[];
};
type Building = { status: 'ready' | 'building' | 'error'; reason?: string };

export const mixes = () => call<Building & { mixes?: Mix[] }>('/mixes');
export function daylist() {
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Paris';
  return call<Building & { daylist?: Mix | null }>(`/daylist?tz=${encodeURIComponent(tz)}`);
}

// ---------- accueil facon Spotify : tes gouts, Daily Mix, mix par artiste et par genre ----------

export type TasteArtist = { name: string; artistId: string | null; thumb: string | null };
/** Onglets des mix personnalises : que du connu, moitie-moitie, que de l'inconnu. */
export type MixFamily = 'known' | 'mixed' | 'unknown';

export type Home = Building & {
  /** peu d'ecoutes et moins de 3 artistes choisis : on propose l'ecran « Tes artistes » */
  needsTaste: boolean;
  taste: number;
  history: number;
  dailyMixes?: Mix[];
  artistMixes?: Mix[];
  genreMixes?: Mix[];
  personal?: Record<MixFamily, Mix[]>;
  artists?: TasteArtist[];
  /** sorties du mois : tes artistes, leurs proches, du neuf dans tes genres (en alternance) */
  releases?: (AlbumRef & { date?: string; type?: string })[];
};

const withoutTracks = (m: Mix): Mix => ({ ...m, tracks: m.tracks ?? [] });

export async function home(): Promise<Home> {
  const h = await call<Home>('/home');
  return {
    ...h,
    dailyMixes: h.dailyMixes?.map(withoutTracks),
    artistMixes: h.artistMixes?.map(withoutTracks),
    genreMixes: h.genreMixes?.map(withoutTracks),
    personal: h.personal && {
      known: h.personal.known.map(withoutTracks),
      mixed: h.personal.mixed.map(withoutTracks),
      unknown: h.personal.unknown.map(withoutTracks),
    },
  };
}
export const homeMix = (id: string) => call<Building & { mix?: Mix | null }>(`/home/mixes/${encodeURIComponent(id)}`);
export const taste = () => call<{ artists: TasteArtist[]; min: number }>('/taste');
export const setTaste = (artists: TasteArtist[]) =>
  call<{ artists: TasteArtist[] }>('/taste', { method: 'PUT', body: { artists } });
export async function tasteSuggestions(seed: string | null, exclude: string[]): Promise<TasteArtist[]> {
  const q = new URLSearchParams({ exclude: exclude.join('|') });
  if (seed) q.set('seed', seed);
  return (await call<{ artists: TasteArtist[] }>(`/taste/suggestions?${q}`)).artists;
}

const isHomeMix = (id: string) => /^(daily|artist|genre|p)-/.test(id);

/** Un mix (ou la daylist) par son id, pour sa page. Les mix de l'accueil se construisent a l'ouverture. */
export async function mixById(id: string): Promise<Mix | null> {
  if (id === 'daylist') return (await daylist()).daylist ?? null;
  if (isHomeMix(id)) {
    // premiere ouverture du jour : le cerveau cherche les titres (quelques secondes), on redemande
    for (let i = 0; i < 20; i++) {
      const r = await homeMix(id);
      if (r.status === 'ready') return r.mix ?? null;
      if (r.status === 'error') throw new BrainError(503, 'mix indisponible, réessaie dans un moment');
      await wait(3000);
    }
    throw new BrainError(504, 'le mix met trop de temps à se préparer');
  }
  return (await mixes()).mixes?.find((m) => m.id === id) ?? null;
}

// ---------- le son (brique 5 : vecteurs bliss calcules sur le Pi) ----------

export type SoundPending = { status: 'pending'; analyzed: number; pending: number; failed: number };
export type SoundSimilar = SoundPending | { status: 'ready'; seed: Track; tracks: Track[]; pool: number };
export type SoundPath = SoundPending | { status: 'ready'; tracks: Track[]; pool: number };

export const soundSimilar = (id: string) => call<SoundSimilar>(`/sound/similar/${encodeURIComponent(id)}`);
export const soundPath = (start: string, end: string, steps = 12) =>
  call<SoundPath>(`/sound/path?start=${encodeURIComponent(start)}&end=${encodeURIComponent(end)}&steps=${steps}`);

// ---------- brique 6 : le fil des potes ----------

export type FeedTrack = { who: string; at: string; track: Track; plays?: number };
export type FeedRating = { who: string; at: string; rating: number; album: AlbumRef };
export type FriendsFeed = {
  friends: number;
  discoveries: FeedTrack[];
  loops: FeedTrack[];
  likes: FeedTrack[];
  ratings: FeedRating[];
};

export const friendsFeed = () => call<FriendsFeed>('/friends/feed');

// ---------- carte des genres (onglet Explorer) ----------

/** land : par niveau (cote, puis lignes de relief) les contours [x0, y0, x1, y1, ...] ; lx, ly : ou ecrire son nom */
export type MapContinent = {
  id: string;
  name: string;
  color: string;
  x: number;
  y: number;
  r: number;
  root: string;
  land?: number[][][];
  lx?: number;
  ly?: number;
};
/** m mbid, n nom, c continent, t niveau de zoom (0 phare -> 3), s rayon, p parent, yr annee, cc pays */
export type MapGenre = {
  m: string;
  n: string;
  x: number;
  y: number;
  c: string;
  t: number;
  s: number;
  p: string | null;
  yr: number | null;
  cc: string[];
};
export type GenreMap = {
  version: string;
  continents: MapContinent[];
  genres: MapGenre[];
  countries: Record<string, string>;
};

const MAP_KEY = 'hugzik.genreMap';

/** La carte : la copie du telephone si le cerveau dit qu'elle n'a pas change, sinon la nouvelle (gardee). */
export async function genreMap(): Promise<GenreMap> {
  const saved = await AsyncStorage.getItem(MAP_KEY)
    .then((s) => (s ? (JSON.parse(s) as GenreMap) : null))
    .catch(() => null);
  try {
    const r = await call<GenreMap | { same: true }>(`/explore/map?v=${saved?.version ?? ''}`);
    if ('same' in r) return saved as GenreMap;
    void AsyncStorage.setItem(MAP_KEY, JSON.stringify(r)).catch(() => {});
    return r;
  } catch (e) {
    if (saved) return saved; // hors ligne : la carte gardee
    throw e;
  }
}

export const mapExplored = async () => (await call<{ explored: string[] }>('/explore/map/me')).explored;
export const visitGenre = (mbid: string) =>
  call(`/explore/map/visit/${mbid}`, { method: 'POST' }).catch(() => undefined);
