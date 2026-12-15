"""Brique 2 : « Pour toi » (mixes et recos ListenBrainz, tes artistes), radio a curseur de decouverte, artistes similaires.

ListenBrainz fournit des morceaux MusicBrainz ; musike.resolve les transforme en titres YouTube jouables.
"""
from __future__ import annotations

import asyncio
import json
import logging
import time

import httpx

from . import musike
from .db import pool
from .listenbrainz import API, client

log = logging.getLogger("brain.discover")
LABS = "https://labs.api.listenbrainz.org"
MB = "https://musicbrainz.org/ws/2"
SIMILAR_ALGO = "session_based_days_7500_session_300_contribution_5_threshold_10_limit_100_filter_True_skip_30"
FOR_YOU_TTL = 6 * 3600
SECTION_SIZE = 25

# mixes generes chaque jour / semaine par ListenBrainz (troi), du plus frais au plus « decouverte »
LB_MIXES = [
    ("Daily Jams", "daily-jams", "Jams du jour", "Ce que tu aimes, remélangé chaque jour"),
    ("Weekly Jams", "weekly-jams", "Jams de la semaine", "Tes valeurs sûres de la semaine"),
    ("Weekly Exploration", "weekly-exploration", "Exploration de la semaine", "Des titres que tu n'as jamais écoutés"),
]


def _mbid_of(identifier) -> str | None:
    ids = identifier if isinstance(identifier, list) else [identifier]
    for i in ids:
        if isinstance(i, str) and "/recording/" in i:
            return i.rsplit("/", 1)[-1]
    return None


def _jspf_items(tracks: list[dict]) -> list[dict]:
    return [
        {"title": t.get("title") or "", "artist": t.get("creator") or "", "duration_ms": t.get("duration"),
         "mbid": _mbid_of(t.get("identifier"))}
        for t in tracks
        if t.get("title")
    ]


async def _lb_get(path: str, token: str | None = None, **params) -> dict | None:
    headers = {"authorization": f"Token {token}"} if token else {}
    for attempt in range(3):
        try:
            r = await client.get(f"{API}{path}", params=params, headers=headers, timeout=30)
        except httpx.HTTPError as e:
            log.warning("LB %s : %s", path, e)
            return None
        # trop de requetes (plusieurs mix construits a la fois) : LB dit combien attendre
        if r.status_code != 429 or attempt == 2:
            break
        await asyncio.sleep(min(int(r.headers.get("x-ratelimit-reset-in", "5") or 5), 15) + 1)
    if r.status_code == 204 or r.status_code == 404:
        return None
    if r.status_code != 200:
        log.warning("LB %s -> %s %s", path, r.status_code, r.text[:200])
        return None
    try:
        return r.json()
    except ValueError:  # 200 au corps vide ou tronque (vu sur lb-radio) : traite comme une panne passagere
        log.warning("LB %s -> reponse illisible %r", path, r.text[:120])
        return None


async def _mix_sections(lb_user: str, token: str) -> list[dict]:
    data = await _lb_get(f"/user/{lb_user}/playlists/createdfor", token, count=25)
    playlists = [p["playlist"] for p in (data or {}).get("playlists", [])]

    async def one(prefix: str, sid: str, title: str, subtitle: str) -> dict | None:
        latest = next((p for p in playlists if p.get("title", "").startswith(prefix)), None)
        if not latest:
            return None
        pl = await _lb_get(f"/playlist/{latest['identifier'].rsplit('/', 1)[-1]}", token)
        items = _jspf_items(((pl or {}).get("playlist") or {}).get("track", []))
        tracks = await musike.resolve_many(items, SECTION_SIZE)
        return {"id": sid, "title": title, "subtitle": subtitle, "tracks": tracks} if tracks else None

    return [s for s in await asyncio.gather(*(one(*m) for m in LB_MIXES)) if s]


async def _recs_section(lb_user: str, token: str) -> dict | None:
    data = await _lb_get(f"/cf/recommendation/user/{lb_user}/recording", token, count=60)
    mbids = [m["recording_mbid"] for m in ((data or {}).get("payload") or {}).get("mbids", [])][:40]
    if not mbids:
        return None
    meta = await _lb_get("/metadata/recording/", token, recording_mbids=",".join(mbids), inc="artist") or {}
    items = []
    for m in mbids:
        v = meta.get(m)
        if v:
            items.append({"title": v["recording"]["name"], "artist": v["artist"]["name"],
                          "duration_ms": v["recording"].get("length"), "mbid": m})
    tracks = await musike.resolve_many(items, SECTION_SIZE)
    return {"id": "recs", "title": "Recos pour toi", "subtitle": "Ce qu'écoutent les gens qui ont tes goûts", "tracks": tracks} if tracks else None


async def top_artists(user_id: int, limit: int = 12) -> list[dict]:
    """Tes artistes : ecoutes completes des 6 derniers mois (hugzik + import Spotify) et likes."""
    async with pool.connection() as conn:
        rows = await (
            await conn.execute(
                """WITH plays AS (
                     SELECT artist, count(*) AS n FROM listens
                     WHERE user_id = %(u)s AND outcome = 'complete' AND artist <> ''
                       AND started_at > (SELECT max(started_at) FROM listens WHERE user_id = %(u)s) - interval '6 months'
                     GROUP BY artist
                   ), liked AS (
                     SELECT t.artist, count(*) * 5 AS n FROM likes l JOIN tracks t ON t.id = l.track_id
                     WHERE l.user_id = %(u)s AND t.artist <> '' GROUP BY t.artist
                   )
                   SELECT artist AS name, sum(n)::int AS score FROM (SELECT * FROM plays UNION ALL SELECT * FROM liked) x
                   GROUP BY artist ORDER BY score DESC LIMIT %(l)s""",
                {"u": user_id, "l": limit},
            )
        ).fetchall()
    return rows


async def for_you(user: dict, refresh: bool = False) -> dict:
    if not refresh:
        async with pool.connection() as conn:
            hit = await (
                await conn.execute(
                    "SELECT payload, extract(epoch FROM now() - built_at) AS age FROM for_you_cache WHERE user_id = %s",
                    (user["id"],),
                )
            ).fetchone()
        if hit and hit["age"] < FOR_YOU_TTL:
            return hit["payload"]
    sections: list[dict] = []
    if user["lb_token"] and user["lb_user"]:
        mixes, recs = await asyncio.gather(
            _mix_sections(user["lb_user"], user["lb_token"]), _recs_section(user["lb_user"], user["lb_token"])
        )
        sections = mixes + ([recs] if recs else [])
    payload = {
        "listenbrainz": user["lb_user"],
        "sections": sections,
        "artists": await top_artists(user["id"]),
        "builtAt": int(time.time()),
    }
    async with pool.connection() as conn:
        await conn.execute(
            """INSERT INTO for_you_cache (user_id, payload) VALUES (%s, %s)
               ON CONFLICT (user_id) DO UPDATE SET payload = EXCLUDED.payload, built_at = now()""",
            (user["id"], json.dumps(payload)),
        )
    return payload


# ---------- radio ListenBrainz ----------

MODES = {"easy", "medium", "hard"}


RADIO_BUDGET = 2.5  # secondes de recherche sur le Pi avant de repondre avec ce qui est deja trouve
RADIO_MIN = 5  # ... a condition d'avoir au moins ces titres en tete de liste


async def radio(token: str, prompt: str, mode: str, limit: int = 30, budget: float | None = None) -> list[dict]:
    """LB Radio : `artist:(X)`, `tag:(x)`, `stats:<pseudo>`, `recs:<pseudo>`... mode easy (connu) -> hard (inconnu).

    Les titres deja connus sortent du cache ; les autres sont cherches sur le Pi (4 a la fois).
    Avec `budget` (route /radio) : passe ces secondes, la radio part avec les premiers titres trouves
    (au moins RADIO_MIN) et le reste finit en fond : la prochaine radio du meme artiste sera complete et instantanee.
    """
    t0 = time.monotonic()
    data = await _lb_get("/explore/lb-radio", token, prompt=prompt, mode=mode if mode in MODES else "medium")
    t1 = time.monotonic()
    payload = (data or {}).get("payload") or {}
    jspf = payload.get("jspf") or payload
    tracks = ((jspf.get("playlist") or {}).get("track")) or []
    out = await musike.resolve_many(_jspf_items(tracks), limit, budget=budget, min_ready=RADIO_MIN)
    log.info("radio %s : LB %.1f s, %d titres -> %d rendus en %.1f s", prompt[:60], t1 - t0, len(tracks), len(out), time.monotonic() - t0)
    return out


# ---------- artistes similaires (labs ListenBrainz) ----------

_similar_cache: dict[str, tuple[float, list[dict]]] = {}


async def similar_artists(name: str, limit: int = 15) -> list[dict]:
    key = musike.norm(name)
    cached = _similar_cache.get(key)
    if cached and time.time() - cached[0] < 7 * 86400:
        return cached[1]
    try:
        r = await client.get(
            f"{MB}/artist", params={"query": f'artist:"{name}"', "fmt": "json", "limit": 3},
            headers={"user-agent": "hugzik-brain/0.1 ( https://hugzik.skaterider.ovh )"},
        )
        candidates = [a for a in (r.json().get("artists") or []) if a.get("score", 0) >= 90] if r.status_code == 200 else []

        async def similar_of(mbid: str) -> list[dict]:
            resp = await client.get(
                f"{LABS}/similar-artists/json", params={"artist_mbids": mbid, "algorithm": SIMILAR_ALGO}, timeout=30
            )
            data = resp.json() if resp.status_code == 200 else []
            return data if isinstance(data, list) else []

        # homonymes (« Air ») : le bon est celui que les auditeurs ecoutent, donc celui qui a le plus de similaires
        results = await asyncio.gather(*(similar_of(c["id"]) for c in candidates))
        rows = max(results, key=lambda rs: sum(x.get("score", 0) for x in rs), default=[])
    except (httpx.HTTPError, ValueError) as e:
        log.warning("similaires %s : %s", name, e)
        return []
    out = [{"name": a["name"], "mbid": a["artist_mbid"]} for a in rows if a.get("name")][:limit]
    _similar_cache[key] = (time.time(), out)
    return out
