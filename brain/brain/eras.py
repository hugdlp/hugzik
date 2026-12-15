"""Mix d'une annee, d'un pays (carte de l'onglet Explorer) et radio d'un titre (lecteur), ouverts comme une radio :
`year:1987`, `country:FR`, `track:<id>`.

Les deux font un grand vivier de titres, que `home.radio_for` trie ensuite selon le mode Connu / Melange / Inconnu
(tes artistes d'un cote, les autres de l'autre) : ce qui te plait, et des fois loin de tes sentiers battus.

- Annee : les albums sortis cette annee-la (MusicBrainz) de tes artistes, dans tes genres, et dans des genres en vogue
  a l'epoque que tu n'ecoutes pas ; classes par auditeurs ListenBrainz, puis leurs titres les plus ecoutes.
- Pays : les genres de la carte nes dans ce pays (ceux que tu as explores et quelques autres), en radios melees.
"""
from __future__ import annotations

import asyncio
import hashlib
import json
import logging
import random
import re
from datetime import date

from . import genremap, musike
from .discover import radio
from .mixes import LB, _artist_weights, artist_tags
from .sources import DAY, album_popularity, cached, http, mb

log = logging.getLogger("brain.eras")

YEAR_RE = re.compile(r"year:(\d{4})$")
COUNTRY_RE = re.compile(r"country:([A-Z]{2})$")
TRACK_RE = re.compile(r"track:([A-Za-z0-9_-]{6,40})$")


def parse(prompt: str) -> tuple[str, str] | None:
    p = prompt.strip()
    if m := YEAR_RE.match(p):
        return "year", m.group(1)
    if m := COUNTRY_RE.match(p):
        return "country", m.group(1)
    if m := TRACK_RE.match(p):
        return "track", m.group(1)
    return None


async def pool_for(user: dict, prompt: str, token: str | None) -> list[dict] | None:
    """Le vivier de titres d'un prompt annee / pays ; None si le prompt n'en est pas un."""
    kind = parse(prompt)
    if not kind:
        return None
    if kind[0] == "year":
        return await year_pool(user, int(kind[1]), token)
    if kind[0] == "track":
        return await track_pool(user, kind[1], token)
    return await country_pool(user, kind[1], token)


def _round_robin(lists: list[list[dict]]) -> list[dict]:
    out, seen = [], set()
    for i in range(max((len(x) for x in lists), default=0)):
        for lst in lists:
            if i < len(lst) and lst[i]["id"] not in seen:
                seen.add(lst[i]["id"])
                out.append(lst[i])
    return out


async def _my_genres(user: dict, names: list[str]) -> list[str]:
    """Tes genres : ceux de l'accueil, sinon les etiquettes de tes artistes."""
    from .home import _home_key, peek  # home importe ce module (par radio_for)

    hit = await peek(_home_key(user["id"]))
    tags = list(((hit[0] or {}).get("tags") or []) if hit else [])
    if tags:
        return tags
    weight: dict[str, float] = {}
    for info in (await artist_tags(names)).values():
        for t, c in (info.get("tags") or {}).items():
            weight[t] = weight.get(t, 0) + float(c)
    return [t for t, _ in sorted(weight.items(), key=lambda kv: -kv[1])]


async def _map_genres() -> list[dict]:
    m = await genremap.served()
    return json.loads(m["raw"])["genres"]


# ---------- annee ----------

def _lucene(s: str) -> str:
    return s.replace("\\", " ").replace('"', " ").strip()


async def _albums(year: int, clause: str, key: str) -> list[dict]:
    """Albums studio sortis en `year` qui repondent a `clause` (gardes 30 jours)."""
    query = (f"firstreleasedate:[{year} TO {year}-12-31] AND primarytype:album AND NOT secondarytype:compilation "
             f"AND NOT secondarytype:live AND ({clause})")

    async def fetch():
        data = await mb("/release-group", urgent=True, query=query, limit=100)
        out = []
        for g in data.get("release-groups") or []:
            credit = (g.get("artist-credit") or [{}])[0]
            artist = credit.get("artist") or {}
            if not artist.get("id") or artist.get("name") == "Various Artists":
                continue
            out.append({"mbid": g["id"], "title": g.get("title", ""), "artist": credit.get("name") or artist.get("name", ""),
                        "artist_mbid": artist["id"]})
        return out

    try:
        return await cached(f"era-albums:{year}:{key}", 30 * DAY, fetch)
    except Exception as e:
        log.warning("albums %s %s : %s", year, key, e)
        return []


async def _artist_hits(mbid: str, token: str | None) -> list[dict]:
    """Titres les plus ecoutes d'un artiste sur ListenBrainz, avec l'album d'ou ils viennent."""
    if not token:
        return []

    async def fetch():
        r = await http.get(f"{LB}/popularity/top-recordings-for-artist/{mbid}", headers={"authorization": f"Token {token}"})
        if r.status_code == 404:
            return []
        r.raise_for_status()
        return [
            {"title": x["recording_name"], "artist": x["artist_name"], "duration_ms": x.get("length"),
             "mbid": x.get("recording_mbid"), "release": x.get("release_name") or ""}
            for x in r.json()[:100]
            if isinstance(x, dict) and x.get("recording_name")
        ]

    try:
        return await cached(f"top-rec-rel:{mbid}", 30 * DAY, fetch)
    except Exception as e:
        log.warning("titres %s : %s", mbid, e)
        return []


def _same_album(release: str, title: str) -> bool:
    a, b = musike.norm(release), musike.norm(title)
    return bool(a and b) and (a == b or a.startswith(b))


async def _album_items(albums: list[dict], token: str | None, per_album: int) -> list[dict]:
    """Les titres phares de chaque album (les plus ecoutes de l'artiste qui viennent de cet album)."""
    slots = asyncio.Semaphore(3)

    async def one(a: dict) -> list[dict]:
        async with slots:
            hits = await _artist_hits(a["artist_mbid"], token)
        return [{k: v for k, v in h.items() if k != "release"} for h in hits if _same_album(h["release"], a["title"])][:per_album]

    lists = await asyncio.gather(*(one(a) for a in albums))
    return [x for lst in lists for x in lst]


async def year_pool(user: dict, year: int, token: str | None) -> list[dict]:
    rng = random.Random(f"{user['id']}:{year}:{date.today()}")
    weights = await _artist_weights(user["id"])
    names = sorted(weights, key=lambda n: -weights[n])[:40]
    infos = await artist_tags(names)
    arids = [i["mbid"] for i in infos.values() if i.get("mbid")][:30]
    mine = (await _my_genres(user, names))[:8]
    mine_flat = {musike.norm(t) for t in mine}
    # genres en vogue a l'epoque (nes dans les 25 ans d'avant, bien connus), hors des tiens
    era = [g for g in await _map_genres()
           if g["t"] <= 2 and g.get("yr") and year - 25 <= g["yr"] <= year and musike.norm(g["n"]) not in mine_flat]
    rng.shuffle(era)
    far = [g["n"] for g in era[:6]]

    tag = lambda ts: " OR ".join(f'tag:"{_lucene(t)}"' for t in ts)  # noqa: E731
    known_q = " OR ".join(f"arid:{a}" for a in arids)
    known, styles, other = await asyncio.gather(
        _albums(year, known_q, "u:" + hashlib.sha1(",".join(arids).encode()).hexdigest()[:12]) if arids else asyncio.sleep(0, []),
        _albums(year, tag(mine), "t:" + ",".join(sorted(mine_flat))) if mine else asyncio.sleep(0, []),
        _albums(year, tag(far), "f:" + ",".join(sorted(far))) if far else asyncio.sleep(0, []),
    )
    pop = await album_popularity([a["mbid"] for a in known + styles + other])

    def best(albums: list[dict], n: int, skip: set[str]) -> list[dict]:
        out, per_artist = [], {}
        for a in sorted(albums, key=lambda a: -pop.get(a["mbid"], 0)):
            k = musike.norm(a["artist"])
            if a["mbid"] in skip or per_artist.get(k, 0) >= 2 or not pop.get(a["mbid"]):
                continue
            per_artist[k] = per_artist.get(k, 0) + 1
            skip.add(a["mbid"])
            out.append(a)
            if len(out) >= n:
                break
        return out

    seen: set[str] = set()
    known_a, styles_a, other_a = best(known, 12, seen), best(styles, 16, seen), best(other, 12, seen)
    items = await asyncio.gather(
        _album_items(known_a, token, 2), _album_items(styles_a, token, 2), _album_items(other_a, token, 1)
    )
    lists = []
    for lst in items:
        rng.shuffle(lst)
        lists.append(await musike.resolve_many(lst, 30))
    out = _round_robin(lists)
    log.info("mix %s : albums %d/%d/%d -> %d titres", year, len(known_a), len(styles_a), len(other_a), len(out))
    return out


# ---------- pays ----------

async def country_pool(user: dict, cc: str, token: str | None) -> list[dict]:
    if not token:
        return []
    rng = random.Random(f"{user['id']}:{cc}:{date.today()}")
    # genres qui viennent vraiment de ce pays (pas ceux nes un peu partout)
    own = sorted((g for g in await _map_genres() if cc in g["cc"] and len(g["cc"]) <= 3), key=lambda g: (len(g["cc"]) > 1, -g["s"]))
    if not own:
        return []
    explored = set(await genremap.explored(user["id"]))
    liked = [g for g in own if g["m"] in explored]
    others = [g for g in own if g["m"] not in explored]
    pick = liked[:3] + others[:2]
    if len(others) > 2:
        pick.append(rng.choice(others[2:12]))
    pick = pick[:6] if len(pick) >= 3 else own[:5]
    lists = []
    for g in pick:  # une a une : plusieurs radios a la fois depassent la limite de ListenBrainz
        try:
            lst = await radio(token, f"tag:({g['n']})", "medium", 20)
        except Exception as e:
            log.warning("radio %s : %s", g["n"], e)
            continue
        rng.shuffle(lst)
        lists.append(lst)
    out = _round_robin(lists)
    log.info("mix pays %s : %s -> %d titres", cc, ", ".join(g["n"] for g in pick), len(out))
    return out


# ---------- titre (bouton Radio du lecteur) ----------

async def track_pool(user: dict, track_id: str, token: str | None) -> list[dict]:
    """Le titre, puis ceux qui ont le meme son (empreinte audio), meles a la radio de son artiste."""
    from . import sound

    seed = await sound._tracks([track_id])
    if not seed:
        return []
    near = await sound.similar(track_id, 30)
    alike = list(near.get("tracks") or [])
    artist = (seed[0].get("artist") or "").split(",")[0].strip()
    around: list[dict] = []
    if token and artist:
        try:
            around = await radio(token, f"artist:({artist})", "medium", 40)
        except Exception as e:
            log.warning("radio %s : %s", artist, e)
    rest = _round_robin([alike, around])
    log.info("radio titre %s : %d meme son, %d autour de %s", track_id, len(alike), len(around), artist)
    return seed + [t for t in rest if t["id"] != track_id]
