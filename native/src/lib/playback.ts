// Etat de lecture affiche par l'app : une seule source, ecrite par l'observateur du lecteur (player.tsx) et lue par
// les ecrans avec usePlayback(selecteur). Un ecran ne se redessine que si la valeur qu'il lit change : la position
// (toutes les 500 ms) ne redessine que la barre de progression.
import { useSyncExternalStore } from 'react';

import type { Track } from './api';

export type Playback = {
  queue: Track[];
  /** index du titre en cours dans la file (-1 : rien) ; la playlist native a les memes index */
  index: number;
  current: Track | null;
  /** intention de jouer : bouton « pause » et egaliseur du titre. Vrai aussi pendant un chargement. */
  playing: boolean;
  /** veut jouer mais le son ne sort pas encore (chargement, coupure reseau) */
  buffering: boolean;
  position: number;
  duration: number;
};

const EMPTY: Playback = {
  queue: [],
  index: -1,
  current: null,
  playing: false,
  buffering: false,
  position: 0,
  duration: 0,
};

let state: Playback = EMPTY;
const listeners = new Set<() => void>();

export const playback = {
  get: (): Playback => state,
  /** N'avertit les ecrans que si une valeur change vraiment. */
  set(patch: Partial<Playback>): void {
    const keys = Object.keys(patch) as (keyof Playback)[];
    if (keys.every((k) => Object.is(patch[k], state[k]))) return;
    state = { ...state, ...patch };
    listeners.forEach((l) => l());
  },
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};

/** Lit une valeur de l'etat de lecture. Le selecteur doit rendre une valeur simple ou une reference existante. */
export function usePlayback<T>(select: (s: Playback) => T): T {
  return useSyncExternalStore(playback.subscribe, () => select(state));
}

/** Position et duree du titre en cours (redessine toutes les 500 ms pendant la lecture). */
export function useProgress(): { position: number; duration: number } {
  const position = usePlayback((s) => s.position);
  const duration = usePlayback((s) => s.duration);
  return { position, duration };
}
