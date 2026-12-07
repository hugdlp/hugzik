"""Sources ouvertes de la brique 3 : MusicBrainz (1 requete / s), Wikidata (SPARQL), popularite ListenBrainz.

Tout passe par `cached` : les reponses sont gardees dans la table web_cache.
"""
from __future__ import annotations

import asyncio
import json
import logging
import time
from typing import Awaitable, Callable

import httpx

from .db import pool

log = logging.getLogger("brain.sources")
UA = "hugzik-brain/0.1 ( https://hugzik.skaterider.ovh )"
http = httpx.AsyncClient(timeout=60, headers={"user-agent": UA})

DAY = 86400


async def cached(key: str, ttl: int, fetch: Callable[[], Awaitable[object]]):
    async with pool.connection() as conn:
        hit = await (
            await conn.execute(
                "SELECT payload, extract(epoch FROM now() - fetched_at) AS age FROM web_cache WHERE key = %s", (key,)
            )
        ).fetchone()
    if hit and hit["age"] < ttl:
        return hit["payload"]
    try:
        data = await fetch()
    except Exception as e:
        if hit:  # source en panne : la vieille reponse vaut mieux que rien
            log.warning("%s : %s (on garde le cache)", key, e)
            return hit["payload"]
        raise
    async with pool.connection() as conn:
        await conn.execute(
            """INSERT INTO web_cache (key, payload) VALUES (%s, %s)
               ON CONFLICT (key) DO UPDATE SET payload = EXCLUDED.payload, fetched_at = now()""",
            (key, json.dumps(data)),
        )
    return data


# ---------- MusicBrainz : une requete par seconde, pas plus ----------

_mb_lock = asyncio.Lock()
_mb_last = 0.0


async def mb(path: str, **params) -> dict:
    global _mb_last
    async with _mb_lock:
        wait = 1.05 - (time.monotonic() - _mb_last)
        if wait > 0:
            await asyncio.sleep(wait)
        for attempt in range(8):
            r = await http.get(f"https://musicbrainz.org/ws/2{path}", params={**params, "fmt": "json"})
            _mb_last = time.monotonic()
            if r.status_code == 503:  # serveur sature (zone « global ») ou limite depassee : on patiente
                await asyncio.sleep(float(r.headers.get("retry-after", "1")) + attempt)
                continue
            if r.status_code == 404:
                return {}
            r.raise_for_status()
            return r.json()
    raise httpx.HTTPError(f"MusicBrainz {path} : trop de 503")


# ---------- Wikidata ----------

_wd_slots = asyncio.Semaphore(3)


async def sparql(query: str) -> list[dict]:
    """Lignes du resultat, chaque valeur a plat (les URI d'entites deviennent leur Q-id)."""
    async with _wd_slots:
        r = await http.get(
            "https://query.wikidata.org/sparql",
            params={"query": query},
            headers={"accept": "application/sparql-results+json"},
        )
    r.raise_for_status()
    rows = []
    for b in r.json()["results"]["bindings"]:
        row = {}
        for k, v in b.items():
            val = v["value"]
            if v["type"] == "uri" and val.startswith("http://www.wikidata.org/entity/"):
                val = val.rsplit("/", 1)[-1]
            row[k] = val
        rows.append(row)
    return rows


LABELS = 'SERVICE wikibase:label { bd:serviceParam wikibase:language "fr,en". }'


# ---------- ListenBrainz : popularite (auditeurs) des albums ----------

async def album_popularity(mbids: list[str]) -> dict[str, int]:
    """Nombre d'auditeurs ListenBrainz par release group (absent = personne)."""
    out: dict[str, int] = {}
    todo = [m for m in dict.fromkeys(mbids) if m]
    for i in range(0, len(todo), 100):
        try:
            r = await http.post(
                "https://api.listenbrainz.org/1/popularity/release-group",
                json={"release_group_mbids": todo[i : i + 100]},
                timeout=30,
            )
            for p in r.json() if r.status_code == 200 else []:
                if p.get("total_user_count") is not None:
                    out[p["release_group_mbid"]] = p["total_user_count"]
        except (httpx.HTTPError, ValueError) as e:
            log.warning("popularite : %s", e)
    return out


def cover(mbid: str) -> str:
    return f"https://coverartarchive.org/release-group/{mbid}/front-250"
