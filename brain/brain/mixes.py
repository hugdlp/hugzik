"""Brique 4 : mixes facon Daily Mix et daylist.

- Genres des artistes : recherche MusicBrainz groupee (plusieurs artistes par requete), tags filtres sur la liste
  des genres ; entre homonymes, celui qui a le plus de votes (« Air » le groupe francais, pas Air Supply).
- Mixes : tes artistes (ecoutes des 12 derniers mois + likes) regroupes par genres (k-moyennes, cosinus), chaque grappe
  donne un mix : tes titres de ces artistes + des titres d'artistes voisins (labs ListenBrainz) que tu n'ecoutes pas.
- Daylist : ton historique decoupe par jour x moment ; les genres qui distinguent le creneau en cours donnent le nom
  (« shoegaze dream pop lundi soir ») et les titres. Renouvelee a chaque moment de la journee.
"""
from __future__ import annotations

import asyncio
import json
import logging
import math
import random
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

from . import musike
from .db import pool
from .discover import radio
from .explore import genre_index
from .sources import DAY, cached, http, mb

log = logging.getLogger("brain.mixes")
LB = "https://api.listenbrainz.org/1"
LABS = "https://labs.api.listenbrainz.org"
SIMILAR_ALGO = "session_based_days_7500_session_300_contribution_5_threshold_10_limit_100_filter_True_skip_30"
MIX_SIZE = 30
JOURS = ["lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche"]
# moments de la journee : (nom, heure de debut, heure de fin)
MOMENTS = [("matin", 5, 11), ("après-midi", 11, 17), ("soir", 17, 22), ("nuit", 22, 29)]


# ---------- genres des artistes ----------

def _lucene(name: str) -> str:
    return name.replace("\\", " ").replace('"', " ").strip()


async def artist_tags(names: list[str]) -> dict[str, dict]:
    """norm(nom) -> {name, mbid, tags{genre: poids}} ; va chercher sur MusicBrainz ceux qu'on n'a pas encore."""
    wanted = {musike.norm(n): n for n in names if musike.norm(n)}
    async with pool.connection() as conn:
        rows = await (
            await conn.execute(
                "SELECT key, name, mbid::text, tags FROM artist_tags WHERE key = ANY(%s) AND fetched_at > now() - interval '60 days'",
                (list(wanted),),
            )
        ).fetchall()
    known = {r["key"]: r for r in rows}
    missing = [k for k in wanted if k not in known]
    if missing:
        genres = {g["name"] for g in await genre_index()}
        for i in range(0, len(missing), 8):
            batch = missing[i : i + 8]
            query = " OR ".join(f'artist:"{_lucene(wanted[k])}"' for k in batch)
            try:
                found = (await mb("/artist", query=query, limit=100)).get("artists", [])
            except Exception as e:
                log.warning("tags d'artistes : %s", e)
                break  # MusicBrainz sature : on reprendra a la prochaine construction
            async with pool.connection() as conn:
                for k in batch:
                    same = [a for a in found if musike.norm(a.get("name", "")) == k]
                    best = max(same, key=lambda a: sum(t.get("count", 0) for t in a.get("tags", [])), default=None)
                    tags = {
                        t["name"]: t["count"]
                        for t in (best or {}).get("tags", [])
                        if t.get("count", 0) > 0 and t["name"] in genres
                    }
                    row = {"key": k, "name": wanted[k], "mbid": best["id"] if best else None, "tags": tags}
                    known[k] = row
                    await conn.execute(
                        """INSERT INTO artist_tags (key, name, mbid, tags) VALUES (%s, %s, %s, %s)
                           ON CONFLICT (key) DO UPDATE SET name = EXCLUDED.name, mbid = EXCLUDED.mbid,
                             tags = EXCLUDED.tags, fetched_at = now()""",
                        (k, wanted[k], row["mbid"], json.dumps(tags)),
                    )
    return known


def _unit(tags: dict[str, float]) -> dict[str, float]:
    n = math.sqrt(sum(v * v for v in tags.values())) or 1
    return {k: v / n for k, v in tags.items()}


def _cos(a: dict[str, float], b: dict[str, float]) -> float:
    return sum(v * b.get(k, 0) for k, v in a.items())


# ---------- historique ----------

async def _artist_weights(user_id: int) -> dict[str, float]:
    async with pool.connection() as conn:
        rows = await (
            await conn.execute(
                """WITH last AS (SELECT max(started_at) AS m FROM listens WHERE user_id = %(u)s)
                   SELECT artist, sum(CASE WHEN outcome = 'complete' THEN 1 ELSE -0.3 END) AS w FROM listens, last
                   WHERE user_id = %(u)s AND artist <> '' AND started_at > last.m - interval '12 months' GROUP BY artist
                   UNION ALL
                   SELECT t.artist, count(*) * 5 FROM likes l JOIN tracks t ON t.id = l.track_id
                   WHERE l.user_id = %(u)s AND t.artist <> '' GROUP BY t.artist
                   UNION ALL
                   -- artistes choisis a l arrivee : une dizaine d ecoutes, vite depassees par l historique
                   SELECT name, 10 FROM taste_artists WHERE user_id = %(u)s""",
                {"u": user_id},
            )
        ).fetchall()
    weights: dict[str, float] = {}
    for r in rows:
        # « A, B » (titres a plusieurs) : on compte le premier artiste
        name = r["artist"].split(",")[0].strip()
        weights[name] = weights.get(name, 0) + float(r["w"])
    return {k: v for k, v in weights.items() if v > 0}


async def _top_tracks_of(user_id: int, artists: list[str], per_artist: int, since: datetime | None = None,
                         slot: tuple[int, int, int, str] | None = None) -> list[dict]:
    """Tes titres les plus ecoutes (fini) de ces artistes, ou du creneau donne (jour, debut, fin, fuseau)."""
    cond, params = ["user_id = %(u)s", "outcome = 'complete'"], {"u": user_id, "per": per_artist}
    if artists:
        cond.append("split_part(artist, ',', 1) = ANY(%(a)s)")
        params["a"] = artists
    if slot:
        dow, start, end, tz = slot
        local = "(started_at AT TIME ZONE %(tz)s)"
        hour = f"(extract(hour FROM {local}) + CASE WHEN extract(hour FROM {local}) < 5 THEN 24 ELSE 0 END)"
        cond.append(f"{hour} >= %(hs)s AND {hour} < %(he)s")
        params |= {"tz": tz, "hs": start, "he": end}
        if dow is not None:
            # le creneau de nuit deborde sur le lendemain : un lundi 1 h compte comme dimanche nuit
            cond.append(f"extract(isodow FROM {local} - interval '5 hours') = %(dow)s")
            params["dow"] = dow + 1
    async with pool.connection() as conn:
        rows = await (
            await conn.execute(
                f"""SELECT title, artist, track_id, n FROM (
                      SELECT title, artist, max(track_id) AS track_id, count(*) AS n,
                             row_number() OVER (PARTITION BY split_part(artist, ',', 1) ORDER BY count(*) DESC) AS rk
                      FROM listens WHERE {' AND '.join(cond)} GROUP BY title, artist) x
                    WHERE rk <= %(per)s ORDER BY n DESC LIMIT 200""",
                params,
            )
        ).fetchall()
    return rows


async def _lb_token(user: dict) -> str | None:
    if user.get("lb_token"):
        return user["lb_token"]
    async with pool.connection() as conn:
        row = await (await conn.execute("SELECT lb_token FROM users WHERE lb_token IS NOT NULL LIMIT 1")).fetchone()
    return row["lb_token"] if row else None


async def _new_from_neighbours(seeds: list[dict], known: set[str], token: str | None, want: int, rng: random.Random) -> list[dict]:
    """Titres populaires d'artistes voisins (labs ListenBrainz) que tu n'ecoutes pas encore."""
    if not token:
        return []
    candidates: list[dict] = []
    for s in seeds[:4]:
        if not s.get("mbid"):
            continue

        async def fetch(mbid=s["mbid"]):
            r = await http.get(f"{LABS}/similar-artists/json", params={"artist_mbids": mbid, "algorithm": SIMILAR_ALGO})
            data = r.json() if r.status_code == 200 else []
            return [{"name": a["name"], "mbid": a["artist_mbid"]} for a in data if isinstance(a, dict)][:15]

        try:
            candidates += await cached(f"similar:{s['mbid']}", 30 * DAY, fetch)
        except Exception as e:
            log.warning("voisins : %s", e)
    fresh = list({musike.norm(c["name"]): c for c in candidates if musike.norm(c["name"]) not in known}.values())
    rng.shuffle(fresh)
    items: list[dict] = []
    for c in fresh[: max(3, want // 2)]:

        async def top(mbid=c["mbid"]):
            r = await http.get(f"{LB}/popularity/top-recordings-for-artist/{mbid}", headers={"authorization": f"Token {token}"})
            if r.status_code == 404:
                return []
            r.raise_for_status()  # 429 / 5xx : rien n'est garde (meme cle que home._popular)
            data = r.json()
            return [
                {"title": x["recording_name"], "artist": x["artist_name"], "duration_ms": x.get("length"), "mbid": x.get("recording_mbid")}
                for x in data[:5]
                if isinstance(x, dict) and x.get("recording_name")
            ]

        try:
            tops = await cached(f"top-rec:{c['mbid']}", 30 * DAY, top)
        except Exception as e:
            log.warning("top titres : %s", e)
            continue
        items += tops[:2]
    return await musike.resolve_many(items, want)


def _interleave(familiar: list[dict], new: list[dict], size: int) -> list[dict]:
    """Deux titres connus, un nouveau, comme les Daily Mix."""
    out, seen, fi, ni = [], set(), 0, 0
    while len(out) < size and (fi < len(familiar) or ni < len(new)):
        take_new = (len(out) % 3 == 2 and ni < len(new)) or fi >= len(familiar)
        t = new[ni] if take_new else familiar[fi]
        if take_new:
            ni += 1
        else:
            fi += 1
        if t["id"] not in seen:
            seen.add(t["id"])
            out.append(t)
    return out


async def _resolve_rows(rows: list[dict], limit: int) -> list[dict]:
    with_id, todo = [], []
    if rows:
        ids = [r["track_id"] for r in rows if r.get("track_id")]
        async with pool.connection() as conn:
            found = await (
                await conn.execute(
                    'SELECT id, title, artist, album, artist_id AS "artistId", duration, art, thumb FROM tracks WHERE id = ANY(%s)', (ids,)
                )
            ).fetchall()
        by_id = {t["id"]: musike.as_track(t) for t in found}
        for r in rows:
            if r.get("track_id") in by_id:
                with_id.append(by_id[r["track_id"]])
            else:
                todo.append({"title": r["title"], "artist": r["artist"]})
    # les titres deja joues dans hugzik sont connus ; ceux de l'import Spotify passent par musike
    resolved = await musike.resolve_many(todo, limit)
    merged, seen = [], set()
    for t in with_id + resolved:
        if t["id"] not in seen:
            seen.add(t["id"])
            merged.append(t)
    return merged[:limit]


# ---------- mixes ----------

def _kmeans(points: list[tuple[str, dict, float]], k: int, rng: random.Random) -> list[list[int]]:
    """points : (nom, vecteur unitaire de genres, poids). Initialisation par points eloignes, ponderee."""
    order = sorted(range(len(points)), key=lambda i: -points[i][2])
    centers = [dict(points[order[0]][1])]
    while len(centers) < k:
        far = max(order, key=lambda i: min(1 - _cos(points[i][1], c) for c in centers) * math.sqrt(points[i][2]))
        centers.append(dict(points[far][1]))
    groups: list[list[int]] = []
    for _ in range(12):
        groups = [[] for _ in centers]
        for i, (_, v, _) in enumerate(points):
            groups[max(range(len(centers)), key=lambda c: _cos(v, centers[c]))].append(i)
        new_centers = []
        for g, old in zip(groups, centers):
            if not g:
                new_centers.append(old)
                continue
            acc: dict[str, float] = {}
            for i in g:
                for t, w in points[i][1].items():
                    acc[t] = acc.get(t, 0) + w * points[i][2]
            new_centers.append(_unit(acc))
        centers = new_centers
    return [g for g in groups if g]


async def build_mixes(user: dict) -> dict:
    rng = random.Random(f"{user['id']}:{date.today()}")
    weights = await _artist_weights(user["id"])
    top = sorted(weights.items(), key=lambda kv: -kv[1])[:90]
    tags = await artist_tags([n for n, _ in top])
    points = []
    for name, w in top:
        info = tags.get(musike.norm(name))
        if info and info["tags"]:
            points.append((name, _unit({t: float(c) for t, c in info["tags"].items()}), w))
    if len(points) < 4:
        return {"mixes": [], "reason": "pas assez d'écoutes reliées à des genres"}
    k = max(1, min(6, len(points) // 5))
    groups = _kmeans(points, k, rng)
    token = await _lb_token(user)
    known = {musike.norm(n) for n in weights}
    used_tags: set[str] = set()

    async def one(group: list[int]) -> dict | None:
        members = sorted((points[i] for i in group), key=lambda p: -p[2])
        if len(members) < 2:
            return None
        acc: dict[str, float] = {}
        for _, v, w in members:
            for t, x in v.items():
                acc[t] = acc.get(t, 0) + x * w
        ranked = [t for t, _ in sorted(acc.items(), key=lambda kv: -kv[1])]
        names = [m[0] for m in members]
        rows = await _top_tracks_of(user["id"], names[:25], per_artist=3)
        rng.shuffle(rows)
        familiar, new = await asyncio.gather(
            _resolve_rows(rows, 22),
            _new_from_neighbours([tags[musike.norm(n)] for n in names[:4]], known, token, 10, rng),
        )
        rng.shuffle(familiar)
        tracks = _interleave(familiar, new, MIX_SIZE)
        if len(tracks) < 8:
            return None
        return {"ranked": ranked, "artists": names, "weight": sum(m[2] for m in members), "tracks": tracks, "new": len(new)}

    built = [m for m in await asyncio.gather(*(one(g) for g in groups)) if m]
    mixes = []
    for i, m in enumerate(sorted(built, key=lambda m: -m["weight"])):
        main = next((t for t in m["ranked"] if t not in used_tags), m["ranked"][0])
        used_tags.add(main)
        second = next((t for t in m["ranked"] if t != main), None)
        lead = ", ".join(m["artists"][:3])
        mixes.append({
            "id": f"mix-{i + 1}",
            "title": f"Mix {main}",
            "subtitle": f"{lead} et plus" + (f" · {second}" if second else ""),
            "tags": m["ranked"][:4],
            "tracks": m["tracks"],
        })
    return {"mixes": mixes}


# ---------- daylist ----------

def _moment(now: datetime) -> tuple[int, str, int, int, datetime]:
    """(jour 0-6 du creneau, nom du moment, heure debut, heure fin, fin du creneau)."""
    h = now.hour + (24 if now.hour < 5 else 0)
    day = now - timedelta(days=1) if now.hour < 5 else now
    for name, start, end in MOMENTS:
        if start <= h < end:
            base = day.replace(hour=0, minute=0, second=0, microsecond=0)
            return day.weekday(), name, start, end, base + timedelta(hours=end)
    raise AssertionError(h)


async def build_daylist(user: dict, tz: str) -> dict:
    now = datetime.now(ZoneInfo(tz))
    dow, moment, start, end, ends_at = _moment(now)
    rng = random.Random(f"{user['id']}:{now.date()}:{moment}")
    rows = await _top_tracks_of(user["id"], [], per_artist=4, slot=(dow, start, end, tz))
    scope = f"{JOURS[dow]} {moment}"
    if sum(r["n"] for r in rows) < 15:  # trop peu ce jour-la : le meme moment, tous les jours
        rows = await _top_tracks_of(user["id"], [], per_artist=4, slot=(None, start, end, tz))
    if sum(r["n"] for r in rows) < 8:
        return {"daylist": None, "reason": "pas encore assez d'écoutes à ce moment de la journée"}
    # genres qui distinguent ce creneau du reste de ton ecoute
    slot_w: dict[str, float] = {}
    for r in rows:
        name = r["artist"].split(",")[0].strip()
        slot_w[name] = slot_w.get(name, 0) + r["n"]
    all_w = await _artist_weights(user["id"])
    tags = await artist_tags(list(slot_w) + [n for n, _ in sorted(all_w.items(), key=lambda kv: -kv[1])[:60]])

    def tag_share(w: dict[str, float]) -> dict[str, float]:
        acc: dict[str, float] = {}
        for name, x in w.items():
            info = tags.get(musike.norm(name))
            for t, v in _unit({t: float(c) for t, c in (info or {}).get("tags", {}).items()}).items():
                acc[t] = acc.get(t, 0) + v * x
        total = sum(acc.values()) or 1
        return {t: v / total for t, v in acc.items()}

    here, everywhere = tag_share(slot_w), tag_share(all_w)
    score = {t: s * min(3.0, s / (everywhere.get(t, 0) + 0.01)) for t, s in here.items()}
    vibe = [t for t, _ in sorted(score.items(), key=lambda kv: -kv[1])][:2]
    rng.shuffle(rows)
    familiar = await _resolve_rows(rows, 20)
    new: list[dict] = []
    if vibe and user.get("lb_token"):
        try:
            new = (await radio(user["lb_token"], f"tag:({vibe[0]})", "medium", 14))[:10]
        except Exception as e:
            log.warning("daylist radio : %s", e)
    known = {t["id"] for t in familiar}
    tracks = _interleave(familiar, [t for t in new if t["id"] not in known], MIX_SIZE)
    title = " ".join([*vibe, scope]) if vibe else scope
    return {
        "daylist": {
            "id": "daylist",
            "title": title,
            "subtitle": "Ta daylist : ce que tu écoutes d'habitude à ce moment-là, et un peu de neuf",
            "tags": vibe,
            "endsAt": ends_at.isoformat(),
            "tracks": tracks,
        }
    }


# ---------- construction en tache de fond ----------

_building: dict[str, asyncio.Task] = {}


async def _get_or_build(key: str, ttl: int, build) -> dict:
    async with pool.connection() as conn:
        hit = await (
            await conn.execute(
                "SELECT payload, extract(epoch FROM now() - fetched_at) AS age FROM web_cache WHERE key = %s", (key,)
            )
        ).fetchone()
    if hit and hit["age"] < ttl:
        return {"status": "ready", **hit["payload"]}
    task = _building.get(key)
    if task is None or task.done():
        if task is not None and task.done() and task.exception():
            log.warning("%s : %s", key, task.exception())
            _building.pop(key, None)
            return {"status": "error"}

        async def run():
            data = await build()
            async with pool.connection() as conn:
                await conn.execute(
                    """INSERT INTO web_cache (key, payload) VALUES (%s, %s)
                       ON CONFLICT (key) DO UPDATE SET payload = EXCLUDED.payload, fetched_at = now()""",
                    (key, json.dumps(data)),
                )

        _building[key] = asyncio.create_task(run())
        # souvent pret en quelques secondes quand le cache des titres est chaud
        try:
            await asyncio.wait_for(asyncio.shield(_building[key]), timeout=8)
            return await _get_or_build(key, ttl, build)
        except asyncio.TimeoutError:
            pass
        except Exception as e:
            log.warning("%s : %s", key, e)
            return {"status": "error"}
    return {"status": "building"}


async def mixes(user: dict) -> dict:
    return await _get_or_build(f"mixes:{user['id']}:{date.today()}", DAY, lambda: build_mixes(user))


async def daylist(user: dict, tz: str) -> dict:
    try:
        zone = ZoneInfo(tz)
    except Exception:
        tz, zone = "Europe/Paris", ZoneInfo("Europe/Paris")
    now = datetime.now(zone)
    _, moment, *_ = _moment(now)
    day = (now - timedelta(hours=5)).date()
    return await _get_or_build(f"daylist:{user['id']}:{day}:{moment}:{tz}", 6 * 3600, lambda: build_daylist(user, tz))
