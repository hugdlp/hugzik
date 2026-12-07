-- les premieres tentatives ont echoue (lookup sans jeton) : on les refait
UPDATE tracks SET mapped_at = NULL WHERE recording_mbid IS NULL;
