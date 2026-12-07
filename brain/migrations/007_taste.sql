-- Accueil facon Spotify : les artistes que tu as choisis a l'arrivee (et plus tard dans les reglages).
-- Ils comptent comme une ecoute reguliere tant que l'historique est mince, puis se fondent dans tes ecoutes.
CREATE TABLE IF NOT EXISTS taste_artists (
  user_id     integer NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  key         text NOT NULL,             -- nom normalise (musike.norm)
  name        text NOT NULL,
  artist_id   text,                      -- chaine YouTube Music (page artiste dans l'app)
  thumb       text,                      -- photo de l'artiste
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, key)
);
