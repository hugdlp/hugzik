-- Brique 5 : le son des titres (vecteurs bliss calcules sur le Pi).
CREATE TABLE IF NOT EXISTS track_sound (
  track_id     text PRIMARY KEY REFERENCES tracks(id) ON DELETE CASCADE,
  vector       real[],                 -- NULL si l'analyse a echoue (error)
  version      text NOT NULL,
  error        text,
  analyzed_at  timestamptz NOT NULL DEFAULT now()
);

-- titres demandes par quelqu'un (« plus comme ca » sur un titre pas encore analyse) : passent en premier
CREATE TABLE IF NOT EXISTS sound_wanted (
  track_id   text PRIMARY KEY REFERENCES tracks(id) ON DELETE CASCADE,
  wanted_at  timestamptz NOT NULL DEFAULT now()
);
