// Lecteur global : une seule AudioPlaylist native (boutons suivant / precedent de l'ecran verrouille),
// et la file des titres cote React. La playlist native ne porte qu'un debut de la file (meme ordre, memes index) :
// le titre en cours et les NATIVE_AHEAD suivants, rallonges au fil de l'ecoute. Sur iOS chaque source ajoutee
// cree un AVPlayerItem qui charge tout de suite son flux : une liste de 50 titres lancait 50 flux sur le Pi en meme
// temps que le premier titre.
import {
  createAudioPlaylist,
  setAudioModeAsync,
  useAudioPlaylistStatus,
  type AudioPlaylist,
  type AudioPlaylistStatus,
} from 'expo-audio';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Platform } from 'react-native';

import { artistLine, cover, prepareMany, radioFor, streamSource, type Track } from './api';
import { nowPlaying, recordListen } from './brain';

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
// Titres suivants deja dans la playlist native (enchainement sans attente, bouton suivant de l'ecran verrouille).
const NATIVE_AHEAD = 2;
// Titres suivants que le serveur prepare d'avance (URL + debut du fichier en memoire sur le Pi).
const PREPARE_AHEAD = 3;
// Filet : si le statut 'joue' n'arrive jamais, la suite entre quand meme dans la playlist native apres ce delai.
const EXTEND_FALLBACK_MS = 8000;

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
  // nombre de titres de la file deja ajoutes a la playlist native (toujours un debut de la file)
  const nativeCount = useRef(0);
  const extendTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lockScreenActive = useRef(false);
  // ecoute en cours, pour l'historique : titre, debut, derniere position vue
  const session = useRef<{ track: Track; index: number; startedAt: Date; lastTime: number } | null>(null);

  useEffect(() => {
    const s = session.current;
    // la position n'est prise que pour le titre suivi (le statut du titre suivant peut arriver avant trackChanged)
    if (s && status.currentIndex === s.index && status.currentTime > 0) s.lastTime = status.currentTime;
  }, [status.currentIndex, status.currentTime]);

  /** Clot l'ecoute en cours (fin ou saut) puis commence celle de `track`. */
  const switchSession = useCallback((track: Track | undefined, index: number) => {
    const s = session.current;
    if (s && s.track.id === track?.id && s.index === index) return;
    if (s && s.lastTime >= 1) {
      const duration = s.track.duration || 0;
      const complete = duration > 0 && s.lastTime >= duration - 5;
      void recordListen({
        track: s.track,
        started_at: s.startedAt.toISOString(),
        played_ms: Math.round(s.lastTime * 1000),
        outcome: complete ? 'complete' : 'skip',
      });
    }
    session.current = track ? { track, index, startedAt: new Date(), lastTime: 0 } : null;
    if (track) nowPlaying(track);
  }, []);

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

  /** Ajoute a la playlist native les titres de la file jusqu'a l'index `upTo` compris. */
  const extendNative = useCallback(
    (upTo: number) => {
      const q = queueRef.current;
      const last = Math.min(upTo, q.length - 1);
      while (nativeCount.current <= last) {
        playlist.add(streamSource(q[nativeCount.current].id));
        nativeCount.current += 1;
      }
    },
    [playlist],
  );

  /** Fait preparer par le serveur les titres qui suivent `index`. */
  const prepareAfter = useCallback((index: number) => {
    prepareMany(
      queueRef.current.slice(index + 1, index + 1 + PREPARE_AHEAD).map((t) => t.id),
      PREPARE_AHEAD,
    );
  }, []);

  const refillFromRadio = useCallback(async () => {
    const q = queueRef.current;
    const seed = q[playlist.currentIndex] ?? q[q.length - 1];
    if (!seed || refilling.current) return;
    refilling.current = true;
    try {
      const known = new Set(queueRef.current.map((t) => t.id));
      const extra = (await radioFor(seed.id)).filter((t) => !known.has(t.id)).slice(0, 20);
      setQueueBoth([...queueRef.current, ...extra]);
      // seulement la fenetre native ; le reste entre au fil de l'ecoute
      extendNative(playlist.currentIndex + NATIVE_AHEAD);
      prepareAfter(playlist.currentIndex);
    } catch {
      // pas de radio : la lecture s'arretera en fin de file, sans casser le reste
    } finally {
      refilling.current = false;
    }
  }, [playlist, setQueueBoth, extendNative, prepareAfter]);

  // Le titre lance par playList() joue vraiment : la suite entre dans la playlist native. Juste apres playList(), le
  // statut decrit encore l'ancienne file (lecture, position, index) : on attend qu'il soit repasse par un etat
  // « pas en lecture » ou un debut de titre, puis que le temps avance. Sinon la suite partait avec le premier titre
  // (iOS la chargeait, et l'enchainait si le premier echouait).
  const awaitingStart = useRef(false);
  const sawReset = useRef(false);
  useEffect(() => {
    if (!awaitingStart.current) {
      if (status.playing && status.currentTime > 0.5) extendNative(status.currentIndex + NATIVE_AHEAD);
      return;
    }
    if (!status.playing || status.currentTime < 0.5) sawReset.current = true;
    else if (sawReset.current && status.currentIndex < nativeCount.current) {
      awaitingStart.current = false;
      extendNative(status.currentIndex + NATIVE_AHEAD);
    }
  }, [status.playing, status.currentTime, status.currentIndex, extendNative]);

  useEffect(
    () => () => {
      if (extendTimer.current) clearTimeout(extendTimer.current);
    },
    [],
  );

  // Changement de titre (fin naturelle, bouton suivant de l'ecran verrouille...) : metadonnees + recharge.
  useEffect(() => {
    const sub = playlist.addListener('trackChanged', ({ currentIndex }) => {
      const t = queueRef.current[currentIndex];
      switchSession(t, currentIndex);
      if (t && lockScreenActive.current) playlist.updateLockScreenMetadata(metadataOf(t));
      // file toute neuve : la suite attend que le premier titre joue (effet ci-dessus)
      if (!awaitingStart.current) extendNative(currentIndex + NATIVE_AHEAD);
      prepareAfter(currentIndex);
      if (queueRef.current.length - currentIndex <= RADIO_REFILL_THRESHOLD) void refillFromRadio();
    });
    return () => sub.remove();
  }, [playlist, refillFromRadio, switchSession, extendNative, prepareAfter]);

  const playList = useCallback(
    (tracks: Track[], index: number) => {
      const q = tracks.slice(index);
      if (!q.length) return;
      playlist.pause();
      if (session.current) session.current.index = -1; // la file change : l'ancien index ne veut plus rien dire
      switchSession(q[0], 0);
      playlist.clear();
      nativeCount.current = 0;
      awaitingStart.current = true;
      sawReset.current = false;
      setQueueBoth(q);
      // Le premier titre seul d'abord : il demarre sans partager le reseau ni le Pi avec la suite.
      extendNative(0);
      // Android (ExoPlayer) reste a l'arret apres clear() sans ce saut ; sur iOS il recreerait l'element deja lance.
      if (Platform.OS !== 'ios') playlist.skipTo(0);
      playlist.play();
      playlist.setActiveForLockScreen(true, metadataOf(q[0]), {
        showNextTrack: true,
        showPreviousTrack: true,
      });
      lockScreenActive.current = true;
      prepareAfter(0);
      if (extendTimer.current) clearTimeout(extendTimer.current);
      extendTimer.current = setTimeout(() => {
        awaitingStart.current = false;
        extendNative(playlist.currentIndex + NATIVE_AHEAD);
      }, EXTEND_FALLBACK_MS);
      if (q.length <= RADIO_REFILL_THRESHOLD) void refillFromRadio();
    },
    [playlist, refillFromRadio, setQueueBoth, switchSession, extendNative, prepareAfter],
  );

  const value = useMemo<PlayerContextValue>(
    () => ({
      queue,
      current: queue[status.currentIndex] ?? null,
      status,
      playList,
      toggle: () => (status.playing ? playlist.pause() : playlist.play()),
      next: () => {
        extendNative(status.currentIndex + 1);
        playlist.next();
      },
      // comme Spotify : au-dela de 3 s, "precedent" revient au debut du titre
      previous: () => (status.currentTime > 3 ? void playlist.seekTo(0) : playlist.previous()),
      seekTo: (sec: number) => void playlist.seekTo(sec),
      skipTo: (index: number) => {
        extendNative(index + NATIVE_AHEAD);
        playlist.skipTo(index);
        playlist.play();
      },
    }),
    [queue, status, playList, playlist, extendNative],
  );

  return <PlayerContext.Provider value={value}>{children}</PlayerContext.Provider>;
}

export function usePlayer(): PlayerContextValue {
  const ctx = useContext(PlayerContext);
  if (!ctx) throw new Error('usePlayer hors de PlayerProvider');
  return ctx;
}
