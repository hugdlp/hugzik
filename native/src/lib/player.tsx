// Lecteur global : une seule AudioPlaylist native (boutons suivant / precedent de l'ecran verrouille), la file des
// titres cote JS, et un observateur qui recopie l'etat REEL du lecteur natif dans le store de lecture (playback.ts).
//
// Pourquoi un observateur : le statut d'expo-audio arrive par evenements, en retard (juste apres playList(), il decrit
// encore l'ancienne file) et pas toujours (iOS n'en envoie aucun pour une pause depuis l'ecran verrouille, une coupure
// reseau ou un flux en echec). sync() relit donc les proprietes natives (synchrones) a chaque evenement, apres
// chaque commande, chaque seconde et au retour au premier plan. Tout l'affichage (titre surligne, mini lecteur,
// lecteur, widget de l'ecran verrouille) vient de ce qu'il ecrit.
//
// La playlist native ne porte qu'un debut de la file (meme ordre, memes index) : le titre en cours et les
// NATIVE_AHEAD suivants, rallonges au fil de l'ecoute. Sur iOS chaque source ajoutee cree un AVPlayerItem qui charge
// tout de suite son flux : une liste de 50 titres lancait 50 flux sur le Pi en meme temps que le premier titre.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createAudioPlaylist, setAudioModeAsync, type AudioPlaylist } from 'expo-audio';
import { createContext, useContext, useEffect, type ReactNode } from 'react';
import { AppState, Platform } from 'react-native';

import { artistLine, cover, prepareMany, radioFor, streamSource, type Track } from './api';
import { nowPlaying, recordListen } from './brain';
import { playback, usePlayback } from './playback';

export { usePlayback, useProgress } from './playback';

/** Ou on en etait : la file a partir du titre en cours, et la position dans ce titre. */
export type SavedSession = { tracks: Track[]; position: number; savedAt: number };

type PlayerActions = {
  /** Joue `tracks[index]` puis la suite de la liste, et complete par la radio du titre. `startAt` : position (s). */
  playList: (tracks: Track[], index: number, startAt?: number) => void;
  toggle: () => void;
  next: () => void;
  previous: () => void;
  seekTo: (sec: number) => void;
  skipTo: (index: number) => void;
};

// Quand il reste si peu de titres dans la file, on la rallonge avec la radio du titre en cours.
const RADIO_REFILL_THRESHOLD = 2;
// Titres suivants deja dans la playlist native (enchainement sans attente, bouton suivant de l'ecran verrouille).
const NATIVE_AHEAD = 2;
// Titres suivants que le serveur prepare d'avance (URL + debut du fichier en memoire sur le Pi).
const PREPARE_AHEAD = 3;
// Filet : si le titre lance ne joue jamais, la suite entre quand meme dans la playlist native apres ce delai.
const EXTEND_FALLBACK_MS = 8000;
// Apres une commande (lecture, saut), le natif peut etre a l'arret un court instant avant de charger : on garde
// l'intention de jouer ce temps-la au lieu d'afficher « pause » une fraction de seconde.
const INTENT_HOLD_MS = 1500;
// Releve de securite : rattrape ce qui n'envoie aucun evenement (pause de l'ecran verrouille, coupure reseau).
const POLL_MS = 1000;
// Reprise : la file et la position sont gardees sur le telephone (toutes les 10 s, a la pause, en quittant l'app).
const SAVED_KEY = 'hugzik.savedSession';
const SAVE_EVERY_MS = 10_000;
const SAVED_TRACKS = 50;

let sharedPlaylist: AudioPlaylist | null = null;
function playlistInstance(): AudioPlaylist {
  if (!sharedPlaylist) sharedPlaylist = createAudioPlaylist({ sources: [], loop: 'none', updateInterval: 500 });
  return sharedPlaylist;
}

function metadataOf(t: Track) {
  return { title: t.title, artist: artistLine(t), albumTitle: t.album, artworkUrl: cover(t) ?? undefined };
}

const finite = (n: number) => (Number.isFinite(n) && n > 0 ? n : 0);

// ---------- controleur (module : une seule instance, comme la playlist native) ----------

const pl = playlistInstance();
let queue: Track[] = [];
/** nombre de titres de la file deja ajoutes a la playlist native (toujours un debut de la file) */
let nativeCount = 0;
/** index deja annonce aux ecrans : un changement = nouveau titre (fin naturelle, ecran verrouille, saut...) */
let shownIndex = -1;
/** file toute neuve : la suite attend que le premier titre joue vraiment */
let awaitingStart = false;
let extendTimer: ReturnType<typeof setTimeout> | null = null;
/** ce que veut l'utilisateur ; le natif le confirme (joue) ou le dement (arret hors chargement) */
let wantsPlay = false;
let holdUntil = 0;
/** dernier etat pousse au widget de l'ecran verrouille */
let lockKey = '';
let lockScreenActive = false;
/** file pour laquelle une radio est en route (une radio de l'ancienne file ne bloque pas celle de la nouvelle) */
let refillingFor: Track[] | null = null;
/** position a rejoindre des que le premier titre est charge (reprise) */
let pendingSeek: number | null = null;
let lastSave = 0;
let savedPlaying = false;
// ecoute en cours, pour l'historique : titre, debut, derniere position vue
let session: { track: Track; index: number; startedAt: Date; lastTime: number } | null = null;

/** Ajoute a la playlist native les titres de la file jusqu'a l'index `upTo` compris. */
function extendNative(upTo: number) {
  const last = Math.min(upTo, queue.length - 1);
  while (nativeCount <= last) {
    pl.add(streamSource(queue[nativeCount].id));
    nativeCount += 1;
  }
}

/** Fait preparer par le serveur les titres qui suivent `index`. */
function prepareAfter(index: number) {
  prepareMany(
    queue.slice(index + 1, index + 1 + PREPARE_AHEAD).map((t) => t.id),
    PREPARE_AHEAD,
  );
}

/** Clot l'ecoute en cours (fin ou saut) puis commence celle de `track`. */
function switchSession(track: Track | undefined, index: number) {
  const s = session;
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
  session = track ? { track, index, startedAt: new Date(), lastTime: 0 } : null;
  if (track) nowPlaying(track);
}

async function refillFromRadio() {
  const seed = queue[Math.max(shownIndex, 0)] ?? queue[queue.length - 1];
  if (!seed || refillingFor === queue) return;
  const before = queue;
  refillingFor = before;
  try {
    const known = new Set(before.map((t) => t.id));
    const extra = (await radioFor(seed.id)).filter((t) => !known.has(t.id)).slice(0, 20);
    // une autre liste a ete lancee pendant l'attente : cette radio ne la concerne plus
    if (queue !== before || !extra.length) return;
    queue = [...queue, ...extra];
    if (!awaitingStart) extendNative(shownIndex + NATIVE_AHEAD);
    prepareAfter(shownIndex);
    sync();
  } catch {
    // pas de radio : la lecture s'arretera en fin de file, sans casser le reste
  } finally {
    if (refillingFor === before) refillingFor = null;
  }
}

/** Nouveau titre en cours (quelle qu'en soit la cause). */
function onTrackChanged(index: number) {
  switchSession(queue[index], index);
  prepareAfter(index);
  if (!awaitingStart) extendNative(index + NATIVE_AHEAD);
  if (queue.length - index <= RADIO_REFILL_THRESHOLD) void refillFromRadio();
}

/** Widget de l'ecran verrouille : titre et pochette du titre que le natif joue vraiment. On ne le pousse qu'au
 *  changement de titre : updateLockScreenMetadata vide puis recree le widget (la pochette clignoterait), et le natif
 *  y reporte deja lui-meme lecture, pause et position. */
function syncLockScreen(current: Track | null) {
  if (!lockScreenActive || !current) return;
  const key = `${shownIndex}|${current.id}`;
  if (key === lockKey) return;
  lockKey = key;
  pl.updateLockScreenMetadata(metadataOf(current));
}

/** Relit le lecteur natif et publie l'etat aux ecrans. */
function sync() {
  if (!nativeCount) {
    playback.set({ queue, index: -1, current: null, playing: false, buffering: false, position: 0, duration: 0 });
    return;
  }
  const index = Math.max(0, Math.min(pl.currentIndex, nativeCount - 1));
  const sounding = pl.playing;
  const waiting = pl.isBuffering;
  const position = finite(pl.currentTime);
  if (sounding) wantsPlay = true;
  else if (!waiting && Date.now() > holdUntil) wantsPlay = false;

  if (index !== shownIndex) {
    shownIndex = index;
    onTrackChanged(index);
  }
  if (sounding && position > 0.5) {
    if (awaitingStart) {
      awaitingStart = false;
      if (extendTimer) clearTimeout(extendTimer);
    }
    extendNative(index + NATIVE_AHEAD);
  }
  if (session && session.index === index && position > 0) session.lastTime = position;
  // reprise : on rejoint la position gardee une fois le titre charge
  if (pendingSeek != null && index === 0 && finite(pl.duration) > 0) {
    const at = pendingSeek;
    pendingSeek = null;
    void pl.seekTo(at);
  }
  // garde ou on en est : regulierement pendant l'ecoute, et des qu'on met en pause
  const now = Date.now();
  if ((sounding && now - lastSave > SAVE_EVERY_MS) || (savedPlaying && !wantsPlay)) {
    lastSave = now;
    saveSession(index, position);
  }
  savedPlaying = wantsPlay;

  const current = queue[index] ?? null;
  playback.set({
    queue,
    index,
    current,
    playing: wantsPlay,
    buffering: wantsPlay && !sounding,
    position,
    duration: finite(pl.duration) || current?.duration || 0,
  });
  syncLockScreen(current);
}

function saveSession(index: number, position: number) {
  if (index < 0 || !queue[index] || pendingSeek != null) return;
  const saved: SavedSession = { tracks: queue.slice(index, index + SAVED_TRACKS), position, savedAt: Date.now() };
  void AsyncStorage.setItem(SAVED_KEY, JSON.stringify(saved)).catch(() => {});
}

/** La derniere ecoute gardee sur le telephone, ou null. */
export async function loadSavedSession(): Promise<SavedSession | null> {
  try {
    const raw = await AsyncStorage.getItem(SAVED_KEY);
    const s = raw ? (JSON.parse(raw) as SavedSession) : null;
    return s?.tracks?.length ? s : null;
  } catch {
    return null;
  }
}

function holdIntent() {
  wantsPlay = true;
  holdUntil = Date.now() + INTENT_HOLD_MS;
}

const actions: PlayerActions = {
  playList(tracks, index, startAt) {
    const q = tracks.slice(index);
    if (!q.length) return;
    pendingSeek = startAt && startAt > 1 ? startAt : null;
    pl.pause();
    if (session) session.index = -1; // la file change : l'ancien index ne veut plus rien dire
    pl.clear();
    queue = q;
    nativeCount = 0;
    shownIndex = -1;
    awaitingStart = true;
    holdIntent();
    // Le premier titre seul d'abord : il demarre sans partager le reseau ni le Pi avec la suite.
    extendNative(0);
    // Android (ExoPlayer) reste a l'arret apres clear() sans ce saut ; sur iOS il recreerait l'element deja lance.
    if (Platform.OS !== 'ios') pl.skipTo(0);
    pl.play();
    pl.setActiveForLockScreen(true, metadataOf(q[0]), { showNextTrack: true, showPreviousTrack: true });
    lockScreenActive = true;
    lockKey = `0|${q[0].id}`; // deja pousse ci-dessus
    if (extendTimer) clearTimeout(extendTimer);
    extendTimer = setTimeout(() => {
      awaitingStart = false;
      extendNative(pl.currentIndex + NATIVE_AHEAD);
    }, EXTEND_FALLBACK_MS);
    sync();
  },
  toggle() {
    if (!nativeCount) return;
    if (wantsPlay) {
      wantsPlay = false;
      holdUntil = 0;
      pl.pause();
    } else {
      holdIntent();
      // fin de file atteinte : on relance le dernier titre depuis le debut
      const d = finite(pl.duration);
      if (d && pl.currentTime >= d - 0.5) void pl.seekTo(0);
      pl.play();
    }
    sync();
  },
  next() {
    const i = pl.currentIndex;
    if (i >= queue.length - 1) return;
    extendNative(i + 1);
    if (wantsPlay) holdIntent();
    pl.next();
    sync();
  },
  // comme Spotify : au-dela de 3 s, « precedent » revient au debut du titre
  previous() {
    if (pl.currentTime > 3 || pl.currentIndex === 0) {
      void pl.seekTo(0).then(sync);
      return;
    }
    if (wantsPlay) holdIntent();
    pl.previous();
    sync();
  },
  seekTo(sec) {
    playback.set({ position: sec });
    void pl.seekTo(sec).then(sync);
  },
  skipTo(index) {
    if (index < 0 || index >= queue.length) return;
    extendNative(index + NATIVE_AHEAD);
    holdIntent();
    pl.skipTo(index);
    pl.play();
    sync();
  },
};

const PlayerContext = createContext<PlayerActions | null>(null);

export function PlayerProvider({ children }: { children: ReactNode }) {
  useEffect(() => {
    // doNotMix est exige par les controles de l'ecran verrouille
    setAudioModeAsync({ playsInSilentMode: true, shouldPlayInBackground: true, interruptionMode: 'doNotMix' }).catch(
      () => {},
    );
    const subs = [pl.addListener('playlistStatusUpdate', sync), pl.addListener('trackChanged', sync)];
    const poll = setInterval(sync, POLL_MS);
    const app = AppState.addEventListener('change', (s) => {
      if (s === 'active') sync();
      // l'app part en fond (ou va etre tuee) : on garde ou on en est
      else if (nativeCount) saveSession(Math.min(pl.currentIndex, nativeCount - 1), finite(pl.currentTime));
    });
    sync();
    return () => {
      subs.forEach((s) => s.remove());
      clearInterval(poll);
      app.remove();
    };
  }, []);
  return <PlayerContext.Provider value={actions}>{children}</PlayerContext.Provider>;
}

/** Commandes du lecteur (stables) et titre en cours. La position se lit a part : useProgress(). */
export function usePlayer() {
  const ctx = useContext(PlayerContext);
  if (!ctx) throw new Error('usePlayer hors de PlayerProvider');
  const queue = usePlayback((s) => s.queue);
  const index = usePlayback((s) => s.index);
  const current = usePlayback((s) => s.current);
  const playing = usePlayback((s) => s.playing);
  const buffering = usePlayback((s) => s.buffering);
  return { ...ctx, queue, index, current, playing, buffering };
}
