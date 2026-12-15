"""Mix personnalises : trois familles, par rapport a TES ecoutes (onglets Connu / Melange / Inconnu de l'app).

- Connu : En boucle, Tes likes melanges, Tes classiques, Redecouvertes. Que des titres que tu connais.
- Melange : Tes recos (ListenBrainz mele a tes titres), Meme son que tes likes. L'app y ajoute les Daily Mix et la
  daylist, construits ailleurs.
- Inconnu : Decouvertes, Sorties fraiches, Terriers, Hors de ta bulle. Seulement des artistes que tu n'ecoutes pas.

`cards()` tourne a la construction de l'accueil (requetes en base, rien de lent) et ne garde que les mix qui auront
de quoi se remplir ; `build()` fait les titres a l'ouverture (ou en tache de fond juste apres l'accueil).
"""
from __future__ import annotations

import asyncio
import logging
import random
from datetime import date

from . import explore, musike, sound
from .db import pool
from .discover import radio
from .mixes import MIX_SIZE, _artist_weights, _lb_token, _new_from_neighbours, _resolve_rows, artist_tags

log = logging.getLogger("brain.personal")

# pas assez de matiere en dessous : la carte n'est pas proposee
MIN_TRACKS = 8

# ---------- requetes ----------

_ON_REPEAT = """
WITH last AS (SELECT max(started_at) AS m FROM listens WHERE user_id = %(u)s)
SELECT title, artist, max(track_id) AS track_id, count(*) AS n FROM listens, last
WHERE user_id = %(u)s AND outcome = 'complete' AND started_at > last.m - interval '30 days'
GROUP BY title, artist HAVING count(*) >= 2 ORDER BY n DESC LIMIT 60"""

# beaucoup ecoute, puis plus du tout depuis 3 mois (par rapport a ta derniere ecoute : l'import Spotify peut dater)
_REDISCOVER = """
WITH last AS (SELECT max(started_at) AS m FROM listens WHERE user_id = %(u)s)
SELECT title, artist, max(track_id) AS track_id, count(*) AS n FROM listens, last
WHERE user_id = %(u)s AND outcome = 'complete'
GROUP BY title, artist
HAVING count(*) >= 3 AND max(started_at) < max(last.m) - interval '90 days'
ORDER BY n DESC LIMIT 80"""

_LIKES = """
SELECT t.id, t.title, t.artist, t.album, t.artist_id AS "artistId", t.duration, t.art, t.thumb
FROM likes l JOIN tracks t ON t.id = l.track_id WHERE l.user_id = %(u)s ORDER BY l.created_at DESC"""

_LIKES_WITH_SOUND = """
SELECT l.track_id FROM likes l JOIN track_sound s ON s.track_id = l.track_id WHERE l.user_id = %(u)s"""


async def _rows(sql: str, user_id: int) -> list[dict]:
    async with pool.connection() as conn:
        return await (await conn.execute(sql, {"u": user_id})).fetchall()


def _leads(rows: list[dict], n: int = 10) -> list[str]:
    """Premiers artistes distincts des lignes, pour les photos de la carte."""
    out: list[str] = []
    for r in rows:
        a = (r.get("artist") or "").split(",")[0].strip()
        if a and a not in out:
            out.append(a)
        if len(out) >= n:
            break
    return out


def _card(mix_id: str, family: str, title: str, subtitle: str, artists: list[str], **extra) -> dict:
    return {"id": mix_id, "kind": "personal", "family": family, "title": title, "subtitle": subtitle,
            "artists": artists, **extra}


async def cards(user: dict, top: list[str], genres: list[str], releases: list[dict]) -> dict[str, list[dict]]:
    """top : tes artistes du plus au moins ecoute ; genres : tes genres ; releases : les sorties de l'accueil."""
    u = user["id"]
    repeat, again, likes, sounded = await asyncio.gather(
        _rows(_ON_REPEAT, u), _rows(_REDISCOVER, u), _rows(_LIKES, u), _rows(_LIKES_WITH_SOUND, u)
    )
    known = []
    if len(repeat) >= MIN_TRACKS:
        known.append(_card("p-onrepeat", "known", "En boucle", "Tes titres du moment", _leads(repeat)))
    if len(likes) >= 5:
        known.append(_card("p-likes", "known", "Tes likes mélangés", f"{len(likes)} titres likés, dans le désordre",
                           _leads(likes)))
    if len(top) >= 3:
        known.append(_card("p-classics", "known", "Tes classiques", "Les grands titres de tes artistes", top[:20]))
    if len(again) >= MIN_TRACKS:
        known.append(_card("p-rediscover", "known", "Redécouvertes", "Ce que tu écoutais beaucoup, et plus du tout",
                           _leads(again)))

    mixed = []
    if user.get("lb_user"):
        mixed.append(_card("p-recos", "mixed", "Tes recos", "Les recos ListenBrainz, mêlées à tes titres", top[:8]))
    if len(sounded) >= 3:
        mixed.append(_card("p-soundlike", "mixed", "Même son que tes likes", "Un titre liké, puis ce qui sonne pareil",
                           _leads(likes)))

    unknown = []
    if top:
        unknown.append(_card("p-discover", "unknown", "Découvertes", "Des artistes proches des tiens, jamais écoutés",
                             [], seeds=top[:12]))
    fresh = [r for r in releases if not (r.get("why") or "").startswith("Tu écoutes")]
    if len(fresh) >= 5:
        unknown.append(_card("p-fresh", "unknown", "Sorties fraîches", "Les sorties du mois d’artistes que tu ne connais pas",
                             [], releases=[r["mbid"] for r in fresh[:16]],
                             covers=[r["cover"] for r in fresh[:4]], image=fresh[0]["cover"]))
    if genres:
        unknown.append(_card("p-deep", "unknown", "Terriers", f"Le moins connu de {', '.join(genres[:3])}", [],
                             tags=genres[:4]))
    if top and genres:
        unknown.append(_card("p-outside", "unknown", "Hors de ta bulle", "Des genres voisins des tiens, jamais écoutés",
                             [], tags=genres[:15], seeds=top[:6]))
    return {"known": known, "mixed": mixed, "unknown": unknown}


# ---------- titres ----------

def _round_robin(lists: list[list[dict]], size: int) -> list[dict]:
    out, seen = [], set()
    for i in range(max((len(x) for x in lists), default=0)):
        for lst in lists:
            if i < len(lst) and lst[i]["id"] not in seen:
                seen.add(lst[i]["id"])
                out.append(lst[i])
    return out[:size]


def _strangers(tracks: list[dict], known: set[str]) -> list[dict]:
    from .home import _artists_of  # home importe ce module

    return [t for t in tracks if not (_artists_of(t) & known)]


async def _tag_radios(token: str | None, tags: list[str], known: set[str], rng: random.Random) -> list[dict]:
    """Radio « Inconnu » de chaque genre, sans tes artistes, entrelacees."""
    if not token or not tags:
        return []
    lists = []
    # une a une : plusieurs radios a la fois depassent la limite de ListenBrainz
    for t in tags:
        try:
            r = await radio(token, f"tag:({t})", "hard", 25)
        except Exception as e:
            log.warning("radio %s : %s", t, e)
            continue
        lst = _strangers(r, known)
        rng.shuffle(lst)
        lists.append(lst)
    return _round_robin(lists, MIX_SIZE)


async def _neighbour_tags(seeds: list[str], mine: list[str], known: set[str]) -> list[str]:
    """Genres des artistes proches des tiens qui ne sont pas dans tes genres, du plus au moins present."""
    from .home import similar_artists  # home importe ce module

    sims = await asyncio.gather(*(similar_artists(n, 10) for n in seeds), return_exceptions=True)
    names = list(dict.fromkeys(a["name"] for s in sims if isinstance(s, list) for a in s
                               if musike.norm(a["name"]) not in known))[:40]
    tags = await artist_tags(names)
    skip = {musike.norm(t) for t in mine}
    weight: dict[str, float] = {}
    for info in tags.values():
        for t, c in (info.get("tags") or {}).items():
            if musike.norm(t) not in skip:
                weight[t] = weight.get(t, 0) + float(c)
    return [t for t, _ in sorted(weight.items(), key=lambda kv: -kv[1])]


class EmptyMix(Exception):
    """Rien trouve (source en panne, limite atteinte) : le mix n'est pas garde, la prochaine ouverture reessaie."""


async def build(user: dict, m: dict) -> dict:
    """{tracks} (et parfois un sous-titre plus precis) du mix `m`. Leve EmptyMix plutot que de garder un mix vide."""
    out = await _build(user, m)
    if not out.get("tracks"):
        raise EmptyMix(m["id"])
    return out


async def _build(user: dict, m: dict) -> dict:
    from .home import _popular, radio_for  # home importe ce module

    rng = random.Random(f"{user['id']}:{m['id']}:{date.today()}")
    u = user["id"]
    kind = m["id"]
    if kind == "p-onrepeat":
        return {"tracks": await _resolve_rows(await _rows(_ON_REPEAT, u), MIX_SIZE * 2)}
    if kind == "p-rediscover":
        rows = await _rows(_REDISCOVER, u)
        rng.shuffle(rows)
        return {"tracks": await _resolve_rows(rows, MIX_SIZE)}
    if kind == "p-likes":
        tracks = [musike.as_track(r) for r in await _rows(_LIKES, u)]
        rng.shuffle(tracks)
        return {"tracks": tracks[:60]}
    if kind == "p-classics":
        token = await _lb_token(user)
        names = m["artists"][:20]
        tags = await artist_tags(names)
        pops = await asyncio.gather(*(_popular((tags.get(musike.norm(n)) or {}).get("mbid"), token, 3) for n in names))
        items = [lst[i] for i in range(3) for lst in pops if i < len(lst)]
        return {"tracks": await musike.resolve_many(items, MIX_SIZE)}
    if kind == "p-recos":
        if not user.get("lb_user"):
            return {"tracks": []}
        return {"tracks": await radio_for(user, f"recs:{user['lb_user']}", "medium", None)}
    if kind == "p-soundlike":
        ids = [r["track_id"] for r in await _rows(_LIKES_WITH_SOUND, u)]
        rng.shuffle(ids)
        seeds = ids[:6]
        sims = await asyncio.gather(*(sound.similar(i, 6) for i in seeds))
        seed_tracks = {t["id"]: t for t in await sound._tracks(seeds)}
        out, seen = [], set()
        # le titre like, puis ce qui lui ressemble
        for i, s in zip(seeds, sims):
            for t in [seed_tracks.get(i), *(s.get("tracks") or [])[:5]]:
                if t and t["id"] not in seen:
                    seen.add(t["id"])
                    out.append(t)
        return {"tracks": out[:MIX_SIZE]}

    known = {musike.norm(n) for n in await _artist_weights(u)}
    token = await _lb_token(user)
    if kind == "p-discover":
        seeds = list(m.get("seeds") or [])
        rng.shuffle(seeds)
        tags = await artist_tags(seeds)
        infos = [tags[k] for k in (musike.norm(n) for n in seeds) if k in tags]
        return {"tracks": await _new_from_neighbours(infos, known, token, MIX_SIZE, rng)}
    if kind == "p-fresh":
        mbids = list(m.get("releases") or [])
        lists = await asyncio.gather(*(explore.album_tracklist(x, urgent=False) for x in mbids[:14]),
                                     return_exceptions=True)
        items = []
        for lst in lists:
            if isinstance(lst, list) and lst:
                # le premier titre (souvent le single), et un autre au hasard
                items.append(lst[0])
                if len(lst) > 1:
                    items.append(rng.choice(lst[1:]))
        return {"tracks": _strangers(await musike.resolve_many(items, MIX_SIZE), known)}
    if kind == "p-deep":
        return {"tracks": await _tag_radios(token, list(m.get("tags") or [])[:4], known, rng)}
    if kind == "p-outside":
        around = await _neighbour_tags(list(m.get("seeds") or []), list(m.get("tags") or []), known)
        picked = around[:4]
        return {"tracks": await _tag_radios(token, picked, known, rng),
                "subtitle": ", ".join(picked) if picked else m["subtitle"]}
    return {"tracks": []}
