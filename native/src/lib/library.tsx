// Bibliotheque du pote connecte : session (jeton du cerveau) et titres likes, partages par toute l'app.
import { useQueryClient } from '@tanstack/react-query';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

import type { Track } from './api';
import * as brain from './brain';

type LibraryValue = {
  ready: boolean;
  user: brain.Me | null;
  /** Verifie le jeton aupres du cerveau puis le garde. Leve une erreur s'il est refuse. */
  signIn: (token: string) => Promise<void>;
  signOut: () => Promise<void>;
  refreshMe: () => Promise<void>;
  isLiked: (id: string) => boolean;
  toggleLike: (t: Track) => void;
};

const LibraryContext = createContext<LibraryValue | null>(null);

export function LibraryProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [ready, setReady] = useState(false);
  const [user, setUser] = useState<brain.Me | null>(null);
  const [liked, setLiked] = useState<Set<string>>(new Set());

  const loadLikes = useCallback(async () => {
    setLiked(new Set(await brain.likedIds()));
  }, []);

  useEffect(() => {
    (async () => {
      try {
        if (await brain.loadToken()) {
          setUser(await brain.me());
          await loadLikes();
          void brain.flushListens();
        }
      } catch (e) {
        // jeton revoque : on se deconnecte ; hors ligne : on reste connecte sans likes
        if (e instanceof brain.BrainError && e.status === 401) await brain.saveToken(null);
        else if (brain.currentToken()) setUser({ name: '…', listenbrainz: null });
      } finally {
        setReady(true);
      }
    })();
  }, [loadLikes]);

  const signIn = useCallback(
    async (token: string) => {
      const t = token.trim();
      const u = await brain.me(t);
      await brain.saveToken(t);
      setUser(u);
      await loadLikes();
      queryClient.invalidateQueries({ queryKey: ['brain'] });
    },
    [loadLikes, queryClient],
  );

  const signOut = useCallback(async () => {
    await brain.saveToken(null);
    setUser(null);
    setLiked(new Set());
    queryClient.removeQueries({ queryKey: ['brain'] });
  }, [queryClient]);

  const refreshMe = useCallback(async () => setUser(await brain.me()), []);

  const toggleLike = useCallback(
    (t: Track) => {
      if (!brain.currentToken()) return;
      const wasLiked = liked.has(t.id);
      const flip = (on: boolean) =>
        setLiked((prev) => {
          const s = new Set(prev);
          if (on) s.add(t.id);
          else s.delete(t.id);
          return s;
        });
      flip(!wasLiked); // optimiste, comme Spotify
      (wasLiked ? brain.unlike(t.id) : brain.like(t))
        .then(() => queryClient.invalidateQueries({ queryKey: ['brain', 'likes'] }))
        .catch(() => flip(wasLiked));
    },
    [liked, queryClient],
  );

  const value = useMemo<LibraryValue>(
    () => ({ ready, user, signIn, signOut, refreshMe, isLiked: (id) => liked.has(id), toggleLike }),
    [ready, user, signIn, signOut, refreshMe, liked, toggleLike],
  );
  return <LibraryContext.Provider value={value}>{children}</LibraryContext.Provider>;
}

export function useLibrary(): LibraryValue {
  const ctx = useContext(LibraryContext);
  if (!ctx) throw new Error('useLibrary hors de LibraryProvider');
  return ctx;
}
