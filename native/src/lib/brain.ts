// Client du « cerveau » (brain/ de ce depot, sur le VPS) : compte, likes, ecoutes, ListenBrainz.
// Le jeton du pote est garde dans AsyncStorage ; les ecoutes non envoyees (hors ligne) attendent dans une file.
import AsyncStorage from '@react-native-async-storage/async-storage';

import { BASE_URL, type Track } from './api';

const TOKEN_KEY = 'hugzik.brainToken';
const PENDING_KEY = 'hugzik.pendingListens';

let token: string | null = null;

export async function loadToken(): Promise<string | null> {
  token = await AsyncStorage.getItem(TOKEN_KEY);
  return token;
}

export async function saveToken(t: string | null): Promise<void> {
  token = t;
  if (t) await AsyncStorage.setItem(TOKEN_KEY, t);
  else await AsyncStorage.removeItem(TOKEN_KEY);
}

export function currentToken(): string | null {
  return token;
}

export class BrainError extends Error {
  constructor(public status: number, message: string) {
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
export async function radio(prompt: string, mode: DiscoveryMode): Promise<Track[]> {
  return (await call<{ tracks: Track[] }>(`/radio?prompt=${encodeURIComponent(prompt)}&mode=${mode}`)).tracks;
}
export async function similarArtists(name: string): Promise<{ name: string; mbid: string }[]> {
  return (await call<{ artists: { name: string; mbid: string }[] }>(`/similar-artists?name=${encodeURIComponent(name)}`)).artists;
}

/** Prompt LB Radio pour un artiste (les parentheses delimitent le nom). */
export const artistPrompt = (name: string) => `artist:(${name.replace(/[()]/g, ' ').trim()})`;
