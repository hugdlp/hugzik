// Lecteur global : une seule AudioPlaylist native (boutons suivant / precedent de l'ecran verrouille),
// et la file des titres en miroir cote React, dans le meme ordre que les sources natives.
import {
  createAudioPlaylist,
  setAudioModeAsync,
  useAudioPlaylistStatus,
  type AudioPlaylist,
  type AudioPlaylistStatus,
} from 'expo-audio';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

import { artistLine, cover, prepare, radioFor, streamSource, type Track } from './api';

type PlayerContextValue = {
  queue: Track[];
  current: Track | null;
  status: AudioPlaylistStatus;
  /** Joue `tracks[index]` puis la suite de la liste, et complete par la radio du titre. */
  playList: (tracks: Track[], index: number) => void;
  toggle: () => void;
  next: () => void;
  previous: () => void;
  seekTo: (sec: number) => void;
  skipTo: (index: number) => void;
};

const PlayerContext = createContext<PlayerContextValue | null>(null);

// Quand il reste si peu de titres dans la file, on la rallonge avec la radio du titre en cours.
const RADIO_REFILL_THRESHOLD = 2;

let sharedPlaylist: AudioPlaylist | null = null;
function playlistInstance(): AudioPlaylist {
  if (!sharedPlaylist) sharedPlaylist = createAudioPlaylist({ sources: [], loop: 'none', updateInterval: 500 });
  return sharedPlaylist;
}

function metadataOf(t: Track) {
  return { title: t.title, artist: artistLine(t), albumTitle: t.album, artworkUrl: cover(t) ?? undefined };
}

export function PlayerProvider({ children }: { children: ReactNode }) {
  const playlist = playlistInstance();
  const status = useAudioPlaylistStatus(playlist);
  const [queue, setQueue] = useState<Track[]>([]);
  const queueRef = useRef<Track[]>([]);
  const refilling = useRef(false);
  const lockScreenActive = useRef(false);

  useEffect(() => {
    // doNotMix est exige par les controles de l'ecran verrouille
    setAudioModeAsync({ playsInSilentMode: true, shouldPlayInBackground: true, interruptionMode: 'doNotMix' }).catch(
      () => {},
    );
  }, []);

  const setQueueBoth = useCallback((q: Track[]) => {
    queueRef.current = q;
    setQueue(q);
  }, []);

  const refillFromRadio = useCallback(async () => {
    const q = queueRef.current;
    const seed = q[playlist.currentIndex] ?? q[q.length - 1];
    if (!seed || refilling.current) return;
    refilling.current = true;
    try {
      const known = new Set(queueRef.current.map((t) => t.id));
      const extra = (await radioFor(seed.id)).filter((t) => !known.has(t.id)).slice(0, 20);
      for (const t of extra) playlist.add(streamSource(t.id));
      setQueueBoth([...queueRef.current, ...extra]);
    } catch {
      // pas de radio : la lecture s'arretera en fin de file, sans casser le reste
    } finally {
      refilling.current = false;
    }
  }, [playlist, setQueueBoth]);

  // Changement de titre (fin naturelle, bouton suivant de l'ecran verrouille...) : metadonnees + recharge.
  useEffect(() => {
    const sub = playlist.addListener('trackChanged', ({ currentIndex }) => {
      const t = queueRef.current[currentIndex];
      if (t && lockScreenActive.current) playlist.updateLockScreenMetadata(metadataOf(t));
      const upcoming = queueRef.current[currentIndex + 1];
      if (upcoming) prepare(upcoming.id);
      if (queueRef.current.length - currentIndex <= RADIO_REFILL_THRESHOLD) void refillFromRadio();
    });
    return () => sub.remove();
  }, [playlist, refillFromRadio]);

  const playList = useCallback(
    (tracks: Track[], index: number) => {
      const q = tracks.slice(index);
      if (!q.length) return;
      playlist.pause();
      playlist.clear();
      for (const t of q) playlist.add(streamSource(t.id));
      setQueueBoth(q);
      playlist.skipTo(0);
      playlist.play();
      playlist.setActiveForLockScreen(true, metadataOf(q[0]), {
        showNextTrack: true,
        showPreviousTrack: true,
      });
      lockScreenActive.current = true;
      if (q[1]) prepare(q[1].id);
      if (q.length <= RADIO_REFILL_THRESHOLD) void refillFromRadio();
    },
    [playlist, refillFromRadio, setQueueBoth],
  );

  const value = useMemo<PlayerContextValue>(
    () => ({
      queue,
      current: queue[status.currentIndex] ?? null,
      status,
      playList,
      toggle: () => (status.playing ? playlist.pause() : playlist.play()),
      next: () => playlist.next(),
      // comme Spotify : au-dela de 3 s, "precedent" revient au debut du titre
      previous: () => (status.currentTime > 3 ? void playlist.seekTo(0) : playlist.previous()),
      seekTo: (sec: number) => void playlist.seekTo(sec),
      skipTo: (index: number) => {
        playlist.skipTo(index);
        playlist.play();
      },
    }),
    [queue, status, playList, playlist],
  );

  return <PlayerContext.Provider value={value}>{children}</PlayerContext.Provider>;
}

export function usePlayer(): PlayerContextValue {
  const ctx = useContext(PlayerContext);
  if (!ctx) throw new Error('usePlayer hors de PlayerProvider');
  return ctx;
}
