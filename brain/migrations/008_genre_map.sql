-- Carte des genres (onglet Explorer) : positions calculees une fois par mois (brain/genremap.py), servies d'un bloc.
CREATE TABLE IF NOT EXISTS genre_map (
  mbid       text PRIMARY KEY,            -- genre MusicBrainz
  name       text NOT NULL,
  continent  text NOT NULL,
  x          real NOT NULL,
  y          real NOT NULL,
  size       real NOT NULL,               -- rayon du point (notoriete : nombre de Wikipedia)
  tier       smallint NOT NULL,           -- 0 genre phare, 1-3 : visible de plus en plus pres
  parent     text,                        -- genre parent sur la carte
  year       smallint,                    -- naissance (Wikidata P571)
  countries  text[]                       -- pays d'origine, ISO 3166-1
);
CREATE TABLE IF NOT EXISTS genre_map_meta (
  key       text PRIMARY KEY,
  value     jsonb NOT NULL,                -- continents, noms des pays
  built_at  timestamptz NOT NULL DEFAULT now()
);
-- genres ouverts ou ecoutes depuis l'app : sortis du brouillard
CREATE TABLE IF NOT EXISTS genre_visits (
  user_id   integer NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  mbid      text NOT NULL,
  first_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, mbid)
);
