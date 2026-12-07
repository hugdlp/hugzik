-- Brique 4 : genres des artistes (tags MusicBrainz filtres sur la liste des genres), pour les mixes et la daylist.
CREATE TABLE IF NOT EXISTS artist_tags (
  key         text PRIMARY KEY,          -- nom normalise (musike.norm)
  name        text NOT NULL,
  mbid        uuid,                      -- NULL : pas trouve sur MusicBrainz
  tags        jsonb NOT NULL DEFAULT '{}', -- genre -> poids (votes MusicBrainz)
  fetched_at  timestamptz NOT NULL DEFAULT now()
);
