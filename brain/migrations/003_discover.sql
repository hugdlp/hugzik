-- Brique 2 : titre (MusicBrainz / texte) -> titre YouTube trouve par musike, et cache de la page « Pour toi ».

CREATE TABLE IF NOT EXISTS resolutions (
  key          text PRIMARY KEY,               -- "mbid:<uuid>" ou "txt:<artiste>|<titre>" normalises
  track_id     text REFERENCES tracks(id),     -- NULL : rien trouve (on reessaiera plus tard)
  resolved_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS for_you_cache (
  user_id   integer PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  payload   jsonb NOT NULL,
  built_at  timestamptz NOT NULL DEFAULT now()
);
