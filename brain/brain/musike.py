"""Trouve le titre YouTube d'un morceau connu par son titre / artiste (MusicBrainz, ListenBrainz, Spotify).

La recherche passe par musike, sur le Pi, a travers le tunnel (hugzik-gateway:4180) : le VPS ne parle jamais a YouTube.
Les resultats sont gardes dans la table `resolutions` (y compris « rien trouve », reessaye apres 14 jours).
"""
from __future__ import annotations

import asyncio
import logging
import os
import re
import unicodedata
from difflib import SequenceMatcher

import httpx

from .db import pool

log = logging.getLogger("brain.musike")
MUSIKE_URL = os.environ.get("BRAIN_MUSIKE_URL", "http://hugzik-gateway:4180").rstrip("/")
client = httpx.AsyncClient(
    timeout=20, headers={"authorization": f"Bearer {os.environ.get('BRAIN_MUSIKE_TOKEN', '')}", "accept-language": "en"}
)
# le Pi cherche sur YouTube : pas plus de quelques recherches a la fois
_slots = asyncio.Semaphore(8)


def norm(s: str) -> str:
    s = unicodedata.normalize("NFKD", s or "").encode("ascii", "ignore").decode().lower()
    s = re.sub(r"\s*[\(\[][^)\]]*(feat|ft\.|remaster|version|edit|live|mono|stereo)[^)\]]*[\)\]]", "", s)
    s = re.sub(r"\s+-\s+.*(remaster|version|edit|live).*$", "", s)
    s = re.sub(r"\b(feat|ft)\.?\s.*$", "", s)
    return re.sub(r"[^a-z0-9]+", " ", s).strip()


def _score(want_title: str, want_artist: str, want_ms: int | None, t: dict) -> float:
    title = SequenceMatcher(None, norm(want_title), norm(t.get("title", ""))).ratio()
    wa, ta = norm(want_artist), norm(t.get("artist", ""))
    artist = 1.0 if wa and (wa in ta or ta in wa) else SequenceMatcher(None, wa, ta).ratio()
    if artist < 0.5:  # bon titre, mauvais artiste : reprise, karaoke, homonyme
        return 0.0
    score = title * 0.6 + artist * 0.4
    dur = int(t.get("duration") or 0)
    if want_ms and dur and abs(dur - want_ms / 1000) > 20:
        score -= 0.15
    return score


async def search(q: str) -> list[dict]:
    async with _slots:
        r = await client.get(f"{MUSIKE_URL}/api/search", params={"q": q[:200]})
    r.raise_for_status()
    return r.json().get("tracks", [])


async def _store_track(conn, t: dict, mbid: str | None) -> None:
    await conn.execute(
        """INSERT INTO tracks (id, title, artist, album, artist_id, duration, art, thumb, recording_mbid, mapped_at)
           VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, CASE WHEN %s::uuid IS NULL THEN NULL ELSE now() END)
           ON CONFLICT (id) DO UPDATE SET
             recording_mbid = COALESCE(tracks.recording_mbid, EXCLUDED.recording_mbid),
             mapped_at = COALESCE(tracks.mapped_at, EXCLUDED.mapped_at)""",
        (t["id"], t.get("title") or "", t.get("artist") or "", t.get("album"), t.get("artistId"),
         int(t.get("duration") or 0), t.get("art"), t.get("thumb"), mbid, mbid),
    )


FIELDS = ("id", "title", "artist", "album", "artistId", "duration", "art", "thumb")


def as_track(row: dict) -> dict:
    return {**row, "art": row.get("art") or "", "thumb": row.get("thumb") or "", "kind": "song"}


async def resolve(title: str, artist: str, duration_ms: int | None = None, mbid: str | None = None) -> dict | None:
    """Titre musike (meme forme que Track) pour ce morceau, ou None."""
    key = f"mbid:{mbid}" if mbid else f"txt:{norm(artist)}|{norm(title)}"
    async with pool.connection() as conn:
        hit = await (
            await conn.execute(
                """SELECT r.track_id, r.resolved_at > now() - interval '14 days' AS fresh, t.id, t.title, t.artist,
                          t.album, t.artist_id AS "artistId", t.duration, t.art, t.thumb
                   FROM resolutions r LEFT JOIN tracks t ON t.id = r.track_id WHERE r.key = %s""",
                (key,),
            )
        ).fetchone()
    if hit and hit["track_id"]:
        return as_track({k: hit[k] for k in FIELDS})
    if hit and hit["fresh"]:
        return None
    try:
        results = await search(f"{artist} {title}")
    except httpx.HTTPError as e:
        log.warning("recherche %s - %s : %s", artist, title, e)
        return None  # Pi injoignable : on ne garde pas l'echec
    best = max(results, key=lambda t: _score(title, artist, duration_ms, t), default=None)
    ok = best is not None and _score(title, artist, duration_ms, best) >= 0.62
    async with pool.connection() as conn:
        if ok:
            await _store_track(conn, best, mbid)
        await conn.execute(
            """INSERT INTO resolutions (key, track_id) VALUES (%s, %s)
               ON CONFLICT (key) DO UPDATE SET track_id = EXCLUDED.track_id, resolved_at = now()""",
            (key, best["id"] if ok else None),
        )
    return as_track({k: best.get(k) for k in FIELDS}) if ok else None


async def resolve_many(items: list[dict], limit: int) -> list[dict]:
    """items : {title, artist, duration_ms?, mbid?}. Garde l'ordre, saute les introuvables et les doublons."""
    found = await asyncio.gather(
        *(resolve(i["title"], i["artist"], i.get("duration_ms"), i.get("mbid")) for i in items[: limit + limit // 3])
    )
    out, seen = [], set()
    for t in found:
        if t and t["id"] not in seen:
            seen.add(t["id"])
            out.append(t)
    return out[:limit]
