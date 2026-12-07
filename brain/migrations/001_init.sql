-- hugzik-brain : comptes, titres, likes, ecoutes.

CREATE TABLE IF NOT EXISTS users (
  id          serial PRIMARY KEY,
  name        text NOT NULL UNIQUE,
  token_hash  text NOT NULL UNIQUE,          -- sha256 du jeton d'invitation (le jeton n'est jamais stocke)
  lb_token    text,                          -- jeton ListenBrainz de la personne (scrobbling, recos)
  lb_user     text,
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- Un titre YouTube Music (meme forme que le Track de musike), relie a MusicBrainz quand on a trouve.
CREATE TABLE IF NOT EXISTS tracks (
  id              text PRIMARY KEY,          -- identifiant YouTube (11 caracteres)
  title           text NOT NULL,
  artist          text NOT NULL DEFAULT '',
  album           text,
  artist_id       text,
  duration        integer NOT NULL DEFAULT 0, -- secondes
  art             text,
  thumb           text,
  recording_mbid  uuid,
  artist_mbids    uuid[],
  mapped_at       timestamptz,               -- derniere tentative de correspondance MusicBrainz
  updated_at      timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS likes (
  user_id    integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  track_id   text NOT NULL REFERENCES tracks(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, track_id)
);
CREATE INDEX IF NOT EXISTS likes_user_created ON likes (user_id, created_at DESC);

-- Une ecoute : dans hugzik (track_id renseigne) ou importee de Spotify (titre / artiste en texte).
CREATE TABLE IF NOT EXISTS listens (
  id            bigserial PRIMARY KEY,
  user_id       integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  track_id      text REFERENCES tracks(id),
  title         text NOT NULL,
  artist        text NOT NULL DEFAULT '',
  album         text,
  started_at    timestamptz NOT NULL,
  played_ms     integer NOT NULL DEFAULT 0,
  duration_ms   integer,
  outcome       text NOT NULL CHECK (outcome IN ('complete', 'skip')),
  source        text NOT NULL CHECK (source IN ('hugzik', 'spotify')),
  spotify_uri   text,
  lb_submitted  boolean NOT NULL DEFAULT false
);
CREATE INDEX IF NOT EXISTS listens_user_started ON listens (user_id, started_at DESC);
-- reimporter le meme fichier Spotify ne cree pas de doublons
CREATE UNIQUE INDEX IF NOT EXISTS listens_spotify_unique ON listens (user_id, spotify_uri, started_at) WHERE source = 'spotify';
