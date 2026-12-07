"""Brique 5 : comprendre le son.

Le Pi (sound/ : bliss) analyse les titres et envoie un vecteur par titre (tempo, timbre, tonalite...).
Ici : la file de travail du Pi, « plus comme ca » (plus proches voisins par le son) et le chemin entre deux titres
(on avance pas a pas de l'un vers l'autre en prenant a chaque etape le titre le plus proche du point vise).
"""
from __future__ import annotations

import math
import time

from . import musike
from .db import pool

_vectors: dict[str, list[float]] = {}
_loaded_at = 0.0
_dirty = True


async def _load() -> dict[str, list[float]]:
    global _vectors, _loaded_at, _dirty
    if _dirty or time.time() - _loaded_at > 300:
        async with pool.connection() as conn:
            rows = await (await conn.execute("SELECT track_id, vector FROM track_sound WHERE vector IS NOT NULL")).fetchall()
        _vectors = {r["track_id"]: list(r["vector"]) for r in rows}
        _loaded_at, _dirty = time.time(), False
    return _vectors


def _dist(a: list[float], b: list[float]) -> float:
    return math.sqrt(sum((x - y) ** 2 for x, y in zip(a, b)))


async def todo(limit: int) -> list[str]:
    """Titres a analyser : demandes, puis likes, puis titres ecoutes, puis le reste (mixes, radios)."""
    async with pool.connection() as conn:
        rows = await (
            await conn.execute(
                """SELECT t.id FROM tracks t
                   LEFT JOIN track_sound s ON s.track_id = t.id
                   LEFT JOIN sound_wanted w ON w.track_id = t.id
                   WHERE (s.track_id IS NULL OR (s.vector IS NULL AND s.analyzed_at < now() - interval '7 days'))
                     AND t.duration BETWEEN 30 AND 900
                   ORDER BY (w.track_id IS NOT NULL) DESC,
                            EXISTS (SELECT 1 FROM likes l WHERE l.track_id = t.id) DESC,
                            EXISTS (SELECT 1 FROM listens e WHERE e.track_id = t.id) DESC,
                            t.updated_at DESC
                   LIMIT %s""",
                (limit,),
            )
        ).fetchall()
    return [r["id"] for r in rows]


async def store(items: list[dict]) -> int:
    global _dirty
    async with pool.connection() as conn:
        for it in items:
            await conn.execute(
                """INSERT INTO track_sound (track_id, vector, version, error) VALUES (%s, %s, %s, %s)
                   ON CONFLICT (track_id) DO UPDATE SET vector = EXCLUDED.vector, version = EXCLUDED.version,
                     error = EXCLUDED.error, analyzed_at = now()""",
                (it["id"], it.get("vector"), it.get("version", "?"), it.get("error")),
            )
            await conn.execute("DELETE FROM sound_wanted WHERE track_id = %s", (it["id"],))
    _dirty = True
    return len(items)


async def stats() -> dict:
    async with pool.connection() as conn:
        row = await (
            await conn.execute(
                """SELECT (SELECT count(*) FROM track_sound WHERE vector IS NOT NULL) AS analyzed,
                          (SELECT count(*) FROM track_sound WHERE vector IS NULL) AS failed,
                          (SELECT count(*) FROM tracks t WHERE t.duration BETWEEN 30 AND 900
                             AND NOT EXISTS (SELECT 1 FROM track_sound s WHERE s.track_id = t.id)) AS pending"""
            )
        ).fetchone()
    return dict(row)


async def _tracks(ids: list[str]) -> list[dict]:
    if not ids:
        return []
    async with pool.connection() as conn:
        rows = await (
            await conn.execute(
                'SELECT id, title, artist, album, artist_id AS "artistId", duration, art, thumb FROM tracks WHERE id = ANY(%s)',
                (ids,),
            )
        ).fetchall()
    by_id = {r["id"]: musike.as_track(r) for r in rows}
    return [by_id[i] for i in ids if i in by_id]


async def _want(track_id: str) -> None:
    async with pool.connection() as conn:
        await conn.execute(
            "INSERT INTO sound_wanted (track_id) SELECT id FROM tracks WHERE id = %s ON CONFLICT DO NOTHING", (track_id,)
        )


def _artist(t: dict) -> str:
    return musike.norm((t.get("artist") or "").split(",")[0])


async def similar(track_id: str, limit: int = 30) -> dict:
    vectors = await _load()
    if track_id not in vectors:
        await _want(track_id)
        return {"status": "pending", **await stats()}
    me = vectors[track_id]
    ranked = sorted((i for i in vectors if i != track_id), key=lambda i: _dist(me, vectors[i]))[: limit * 4]
    tracks = await _tracks(ranked)
    seed = (await _tracks([track_id]) or [{}])[0]
    # pas plus de 2 titres par artiste (ni le meme titre en double sous un autre id)
    out, per_artist, seen_titles = [], {}, {musike.norm(seed.get("title", ""))}
    for t in tracks:
        a, title = _artist(t), musike.norm(t["title"])
        if per_artist.get(a, 0) >= 2 or title in seen_titles:
            continue
        per_artist[a] = per_artist.get(a, 0) + 1
        seen_titles.add(title)
        out.append(t)
        if len(out) >= limit:
            break
    return {"status": "ready", "seed": seed, "tracks": out, "pool": len(vectors)}


async def path(start: str, end: str, steps: int = 12) -> dict:
    vectors = await _load()
    missing = [i for i in (start, end) if i not in vectors]
    if missing:
        for i in missing:
            await _want(i)
        return {"status": "pending", **await stats()}
    a, b = vectors[start], vectors[end]
    used, chain = {start, end}, [start]
    for k in range(1, steps + 1):
        target = [x + (y - x) * k / (steps + 1) for x, y in zip(a, b)]
        best = min((i for i in vectors if i not in used), key=lambda i: _dist(target, vectors[i]), default=None)
        if best is None:
            break
        used.add(best)
        chain.append(best)
    chain.append(end)
    return {"status": "ready", "tracks": await _tracks(chain), "pool": len(vectors)}
