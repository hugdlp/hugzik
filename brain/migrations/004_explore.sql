-- Brique 3 : decouverte facon Rate Your Music (genres, fiches album, notes entre potes).

-- reponses de MusicBrainz / Wikidata / ListenBrainz gardees un moment (MusicBrainz : 1 requete par seconde)
CREATE TABLE IF NOT EXISTS web_cache (
  key         text PRIMARY KEY,
  payload     jsonb NOT NULL,
  fetched_at  timestamptz NOT NULL DEFAULT now()
);

-- un album = un release group MusicBrainz
CREATE TABLE IF NOT EXISTS albums (
  mbid        uuid PRIMARY KEY,
  title       text NOT NULL,
  artist      text NOT NULL DEFAULT '',
  year        integer,
  genres      text[] NOT NULL DEFAULT '{}',
  ytm_album   text,                -- album YouTube Music trouve par musike (pour l'ecouter)
  updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS ratings (
  user_id     integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  album       uuid NOT NULL REFERENCES albums(mbid),
  rating      smallint NOT NULL CHECK (rating BETWEEN 1 AND 10),  -- demi-etoiles : 7 = 3,5 / 5
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, album)
);
CREATE INDEX IF NOT EXISTS ratings_album ON ratings (album);
