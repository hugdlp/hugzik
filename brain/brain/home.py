"""Accueil facon Spotify : tes goûts, tes Daily Mix, un mix par artiste, un mix par genre.

- Gouts : les artistes choisis a l'arrivee (table taste_artists) comptent comme des ecoutes regulieres, en plus de
  l'historique (hugzik + import Spotify) et des likes : l'accueil est plein des la premiere minute.
- `home(user)` ne renvoie que les cartes (titre, artistes, photo) : rapide. Les titres d'un mix se construisent a
  l'ouverture (`mix(user, id)`), et tous sont prepares en tache de fond juste apres l'accueil.
- Titres « connus » d'un artiste : tes ecoutes s'il y en a, sinon ses titres les plus ecoutes sur ListenBrainz.
- Tout passe par web_cache et se sert perime pendant qu'on reconstruit (jamais d'accueil vide a minuit).
"""
from __future__ import annotations

import asyncio
import json
import logging
import random
import re
import time
from datetime import date

from . import eras, musike, personal
from .db import pool
from .discover import radio
from .mixes import (
    LABS, LB, MIX_SIZE, SIMILAR_ALGO, _artist_weights, _interleave, _kmeans, _lb_token, _new_from_neighbours, _resolve_rows,
    _top_tracks_of, _unit, artist_tags,
)
from .sources import DAY, cached, http

log = logging.getLogger("brain.home")


# ---------- cache : reponse gardee dans web_cache, une seule construction a la fois par cle ----------

async def peek(key: str) -> tuple[object, float] | None:
    """(reponse gardee, age en secondes) ou None."""
    async with pool.connection() as conn:
        hit = await (
            await conn.execute(
                "SELECT payload, extract(epoch FROM now() - fetched_at) AS age FROM web_cache WHERE key = %s", (key,)
            )
        ).fetchone()
    return (hit["payload"], float(hit["age"])) if hit else None


_inflight: dict[str, asyncio.Task] = {}
# version des gouts par personne (memoire du processus) : une construction d'accueil la note au depart
_taste_rev: dict[int, int] = {}


def build(key: str, fetch) -> asyncio.Task:
    """Lance (ou rejoint) la construction de `key` en tache de fond ; le resultat va dans web_cache."""
    task = _inflight.get(key)
    if task is not None and not task.done():
        return task

    async def run():
        t0 = time.monotonic()
        try:
            data = await fetch()
            async with pool.connection() as conn:
                await conn.execute(
                    """INSERT INTO web_cache (key, payload) VALUES (%s, %s)
                       ON CONFLICT (key) DO UPDATE SET payload = EXCLUDED.payload, fetched_at = now()""",
                    (key, json.dumps(data)),
                )
            log.info("%s construit en %.1f s", key, time.monotonic() - t0)
            return data
        finally:
            if _inflight.get(key) is task:
                _inflight.pop(key, None)

    def done(t: asyncio.Task) -> None:
        if not t.cancelled() and t.exception():
            log.warning("%s : %s", key, t.exception())

    task = asyncio.create_task(run())
    task.add_done_callback(done)
    _inflight[key] = task
    return task
HOME_TTL = 12 * 3600
FIRST_WAIT = 8  # secondes qu'on attend une premiere construction avant de repondre « building »
MAX_MIXES = 6
TASTE_MIN = 3   # artistes a choisir au minimum
# a l'arrivee, avant tout choix : des portes d'entree variees (la suite vient des artistes similaires)
STARTERS = [
    "Daft Punk", "Justice", "Air", "Phoenix", "Tame Impala", "Khruangbin", "Radiohead", "Arctic Monkeys",
    "The Strokes", "Frank Ocean", "Kendrick Lamar", "Tyler, The Creator", "SZA", "Billie Eilish", "Stromae",
    "Angèle", "Orelsan", "PNL", "Christine and the Queens", "Massive Attack", "Portishead", "Bonobo", "Fred again..",
    "Jamie xx", "Aphex Twin", "Beach House", "Mac DeMarco", "Gorillaz", "Fleetwood Mac", "The Beatles", "Pink Floyd",
    "Bon Iver", "Sade", "Erykah Badu", "Fela Kuti", "Nujabes", "Mariya Takeuchi", "Kanye West", "M83", "Disclosure",
]


def _slug(s: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", musike.norm(s)).strip("-")


# ---------- photos d'artistes (recherche YouTube Music, par le Pi) ----------

async def artist_card(name: str) -> dict:
    """{name, artistId, thumb} : la fiche YouTube Music de l'artiste (gardee 30 jours)."""

    async def fetch():
        async with musike._slots:
            r = await musike.client.get(f"{musike.MUSIKE_URL}/api/search/artists", params={"q": name[:120]})
        r.raise_for_status()
        cards = r.json().get("artists") or []
        want = musike.norm(name)
        best = next((c for c in cards if musike.norm(c.get("name", "")) == want), cards[0] if cards else None)
        return {"name": name, "artistId": best.get("id") if best else None, "thumb": (best or {}).get("thumb") or None}

    try:
        return await cached(f"artist-card:{musike.norm(name)}", 30 * DAY, fetch)
    except Exception as e:
        log.warning("photo de %s : %s", name, e)
        return {"name": name, "artistId": None, "thumb": None}


async def artist_cards(names: list[str]) -> list[dict]:
    return list(await asyncio.gather(*(artist_card(n) for n in names)))


# ---------- artistes similaires (labs ListenBrainz, gardes 30 jours) ----------

async def similar_artists(name: str, limit: int = 15) -> list[dict]:
    """[{name, mbid}] ; l'identite MusicBrainz vient de artist_tags (1 requete / s, gardee en base)."""
    info = (await artist_tags([name])).get(musike.norm(name)) or {}
    mbid = info.get("mbid")
    if not mbid:
        return []

    async def fetch():
        r = await http.get(f"{LABS}/similar-artists/json", params={"artist_mbids": mbid, "algorithm": SIMILAR_ALGO})
        r.raise_for_status()
        data = r.json()
        return [{"name": a["name"], "mbid": a["artist_mbid"]} for a in data if isinstance(a, dict) and a.get("name")][:30]

    try:
        return (await cached(f"similar:{mbid}", 30 * DAY, fetch))[:limit]
    except Exception as e:
        log.warning("similaires de %s : %s", name, e)
        return []


# ---------- gouts ----------

async def taste(user_id: int) -> list[dict]:
    async with pool.connection() as conn:
        rows = await (
            await conn.execute(
                'SELECT name, artist_id AS "artistId", thumb FROM taste_artists WHERE user_id = %s ORDER BY created_at',
                (user_id,),
            )
        ).fetchall()
    return rows


async def set_taste(user_id: int, artists: list[dict]) -> list[dict]:
    """Remplace la liste ; l'accueil est reconstruit tout de suite."""
    seen: dict[str, dict] = {}
    for a in artists:
        key = musike.norm(a["name"])
        if key and key not in seen:
            seen[key] = a
    async with pool.connection() as conn:
        async with conn.transaction():
            await conn.execute("DELETE FROM taste_artists WHERE user_id = %s", (user_id,))
            for key, a in seen.items():
                await conn.execute(
                    "INSERT INTO taste_artists (user_id, key, name, artist_id, thumb) VALUES (%s, %s, %s, %s, %s)",
                    (user_id, key, a["name"], a.get("artistId"), a.get("thumb")),
                )
            await conn.execute("DELETE FROM web_cache WHERE key = %s", (_home_key(user_id),))
    # une construction deja lancee (avec les anciens gouts) ne doit pas ecrire par-dessus
    _taste_rev[user_id] = _taste_rev.get(user_id, 0) + 1
    old = _inflight.pop(_home_key(user_id), None)
    if old is not None and not old.done():
        old.cancel()
    return await taste(user_id)


async def suggestions(seed: str | None, exclude: list[str]) -> list[dict]:
    """Artistes a proposer : ceux qui ressemblent a `seed`, sinon les portes d'entree."""
    skip = {musike.norm(n) for n in exclude}
    if seed:
        try:
            names = [a["name"] for a in await similar_artists(seed, 15)]
        except Exception as e:
            log.warning("similaires de %s : %s", seed, e)
            names = []
    else:
        names = STARTERS
    names = [n for n in names if musike.norm(n) not in skip][: 8 if seed else 40]
    return [c for c in await artist_cards(names) if c["thumb"]]


async def _history_size(user_id: int) -> int:
    async with pool.connection() as conn:
        row = await (
            await conn.execute(
                "SELECT count(*) AS n FROM listens WHERE user_id = %s AND outcome = 'complete'", (user_id,)
            )
        ).fetchone()
    return int(row["n"])


# ---------- titres connus d'un artiste ----------

async def _popular(mbid: str | None, token: str | None, n: int) -> list[dict]:
    """Titres les plus ecoutes d'un artiste sur ListenBrainz (a resoudre sur YouTube)."""
    if not mbid or not token:
        return []

    async def fetch():
        r = await http.get(f"{LB}/popularity/top-recordings-for-artist/{mbid}", headers={"authorization": f"Token {token}"})
        if r.status_code == 404:
            return []
        r.raise_for_status()  # 429 / 5xx : rien n'est garde, on reessaiera
        data = r.json()
        return [
            {"title": x["recording_name"], "artist": x["artist_name"], "duration_ms": x.get("length"), "mbid": x.get("recording_mbid")}
            for x in data[:10]
            if isinstance(x, dict) and x.get("recording_name")
        ]

    try:
        return (await cached(f"top-rec:{mbid}", 30 * DAY, fetch))[:n]
    except Exception as e:
        log.warning("top titres %s : %s", mbid, e)
        return []


async def _familiar(user_id: int, names: list[str], tags: dict[str, dict], token: str | None, want: int,
                    rng: random.Random) -> list[dict]:
    """Tes titres de ces artistes ; pour ceux que tu n'as pas encore ecoutes, leurs classiques."""
    rows = await _top_tracks_of(user_id, names, per_artist=4)
    rng.shuffle(rows)
    heard = {musike.norm(r["artist"].split(",")[0]) for r in rows}
    missing = [n for n in names if musike.norm(n) not in heard][:8]
    popular_lists = await asyncio.gather(
        *(_popular((tags.get(musike.norm(n)) or {}).get("mbid"), token, 4) for n in missing)
    )
    popular = [t for lst in popular_lists for t in lst]
    rng.shuffle(popular)
    mine, theirs = await asyncio.gather(_resolve_rows(rows, want), musike.resolve_many(popular, want))
    out, seen = [], set()
    # tes ecoutes d'abord, les classiques completent
    for t in mine + theirs:
        if t["id"] not in seen:
            seen.add(t["id"])
            out.append(t)
    return out[:want]


# ---------- sorties recentes : tes artistes, leurs proches, et du neuf dans tes genres ----------

async def _fresh_releases() -> list[dict]:
    """Sorties des 30 derniers jours sur ListenBrainz (toutes, ~8 000), gardees 6 h pour tout le monde."""

    async def fetch():
        r = await http.get(f"{LB}/explore/fresh-releases/", params={"days": 30, "past": "true", "future": "false"})
        r.raise_for_status()
        rows = (r.json().get("payload") or {}).get("releases") or []
        keep = ("artist_credit_name", "artist_mbids", "caa_id", "caa_release_mbid", "listen_count", "release_date",
                "release_group_mbid", "release_group_primary_type", "release_name", "release_tags")
        return [{k: x.get(k) for k in keep} for x in rows if x.get("release_group_mbid")]

    try:
        return await cached("fresh-releases:30", 6 * 3600, fetch)
    except Exception as e:
        log.warning("sorties recentes : %s", e)
        return []


def _release_card(x: dict, why: str) -> dict:
    cover = (
        f"https://coverartarchive.org/release/{x['caa_release_mbid']}/{x['caa_id']}-250.jpg"
        if x.get("caa_id") and x.get("caa_release_mbid")
        else f"https://coverartarchive.org/release-group/{x['release_group_mbid']}/front-250"
    )
    year = int(x["release_date"][:4]) if (x.get("release_date") or "")[:4].isdigit() else None
    return {"mbid": x["release_group_mbid"], "title": x["release_name"], "artist": x["artist_credit_name"],
            "year": year, "cover": cover, "listeners": x.get("listen_count") or 0, "why": why,
            "date": x.get("release_date"), "type": x.get("release_group_primary_type")}


async def _new_releases(mine: dict[str, str], close: dict[str, str], genres: list[str]) -> list[dict]:
    """mine / close : mbid -> nom (tes artistes, leurs voisins) ; genres : tes genres, du plus au moins ecoute."""
    rows = await _fresh_releases()
    big = {"Album", "EP"}
    yours, near, fresh = [], [], []
    top_genres = set(genres[:12])
    for x in rows:
        ids = set(x.get("artist_mbids") or [])
        kind = x.get("release_group_primary_type")
        if ids & mine.keys():
            yours.append(_release_card(x, f"Tu écoutes {mine[next(iter(ids & mine.keys()))]}"))
        elif ids & close.keys() and kind in big:
            near.append(_release_card(x, f"Proche de {close[next(iter(ids & close.keys()))]}"))
        elif kind in big and x.get("artist_credit_name") != "Various Artists":
            tags = [t for t in (x.get("release_tags") or []) if t in top_genres]
            if tags:
                fresh.append(_release_card(x, f"Nouveau · {tags[0]}"))
    by_date = lambda r: r.get("date") or ""  # noqa: E731
    yours.sort(key=by_date, reverse=True)
    near.sort(key=lambda r: (r["listeners"], r.get("date") or ""), reverse=True)
    fresh.sort(key=lambda r: (r["listeners"], r.get("date") or ""), reverse=True)
    if not (yours or near or fresh):
        # pas encore de gouts connus : les sorties les plus ecoutees du mois
        fresh = sorted((_release_card(x, "Très écouté ce mois-ci") for x in rows
                        if x.get("release_group_primary_type") in big), key=lambda r: r["listeners"], reverse=True)
    # un des tiens, un proche, une decouverte : le melange
    out, seen = [], set()
    for i in range(30):
        for lst in (yours, near, fresh):
            if i < len(lst) and lst[i]["mbid"] not in seen and len(out) < 24:
                seen.add(lst[i]["mbid"])
                out.append(lst[i])
    return out


# ---------- l'accueil (cartes seulement) ----------

def _home_key(user_id: int) -> str:
    return f"home:{user_id}"


def _subtitle(names: list[str]) -> str:
    return f"{', '.join(names[:3])} et plus" if len(names) > 3 else ", ".join(names)


class TasteChanged(Exception):
    """Les gouts ont change pendant la construction de l'accueil : resultat jete."""


async def build_home(user: dict) -> dict:
    rev = _taste_rev.get(user["id"], 0)
    data = await _build_home(user)
    if _taste_rev.get(user["id"], 0) != rev:
        raise TasteChanged()
    return data


async def _build_home(user: dict) -> dict:
    rng = random.Random(f"{user['id']}:{date.today()}")
    weights = await _artist_weights(user["id"])
    top = sorted(weights.items(), key=lambda kv: -kv[1])[:90]
    tags = await artist_tags([n for n, _ in top])
    points = []
    for name, w in top:
        info = tags.get(musike.norm(name))
        if info and info["tags"]:
            points.append((name, _unit({t: float(c) for t, c in info["tags"].items()}), w))

    # Daily Mix : tes artistes groupes par genres
    dailies: list[dict] = []
    if len(points) >= 4:
        groups = _kmeans(points, max(1, min(MAX_MIXES, len(points) // 3)), rng)
        built = []
        for g in groups:
            members = sorted((points[i] for i in g), key=lambda p: -p[2])
            if len(members) < 2:
                continue
            acc: dict[str, float] = {}
            for _, v, w in members:
                for t, x in v.items():
                    acc[t] = acc.get(t, 0) + x * w
            built.append((sum(m[2] for m in members), [m[0] for m in members], [t for t, _ in sorted(acc.items(), key=lambda kv: -kv[1])]))
        for i, (_, names, ranked) in enumerate(sorted(built, key=lambda b: -b[0])):
            dailies.append({"id": f"daily-{i + 1}", "kind": "daily", "title": f"Daily Mix {i + 1}",
                            "subtitle": _subtitle(names), "tags": ranked[:3], "artists": names[:25]})

    # un mix par artiste : tes artistes preferes et leurs voisins
    favourites = [n for n, _ in top[:MAX_MIXES]]
    similar = await asyncio.gather(*(similar_artists(n, 12) for n in favourites), return_exceptions=True)
    artist_mixes = []
    for name, sim in zip(favourites, similar):
        others = [a["name"] for a in sim] if isinstance(sim, list) else []
        artist_mixes.append({"id": f"artist-{_slug(name)}", "kind": "artist", "title": f"Mix {name}",
                             "subtitle": _subtitle([name, *others]), "seed": name, "artists": [name, *others[:10]]})

    # un mix par genre : les genres qui pesent le plus dans tes artistes
    share: dict[str, float] = {}
    for _, v, w in points:
        for t, x in v.items():
            share[t] = share.get(t, 0) + x * w
    genre_mixes = []
    # pas assez d'artistes : six « genres » tires d'un seul artiste n'auraient pas de sens
    for t, _ in sorted(share.items(), key=lambda kv: -kv[1])[: MAX_MIXES if len(points) >= 3 else 0]:
        mine = [name for name, v, _ in points if v.get(t, 0) > 0.2][:12]
        genre_mixes.append({"id": f"genre-{_slug(t)}", "kind": "genre", "title": f"Mix {t}",
                            "subtitle": _subtitle(mine) if mine else f"Le meilleur du {t}", "tag": t, "artists": mine})

    # sorties recentes : tes artistes (identifiants MusicBrainz), les voisins des mix par artiste, tes genres
    mine_ids = {info["mbid"]: info["name"] for info in (tags.get(musike.norm(n)) for n, _ in top) if info and info.get("mbid")}
    close_ids = {
        a["mbid"]: name
        for name, sim in zip(favourites, similar) if isinstance(sim, list)
        for a in sim if a.get("mbid") and a["mbid"] not in mine_ids
    }
    ranked_genres = [t for t, _ in sorted(share.items(), key=lambda kv: -kv[1])]
    releases = await _new_releases(mine_ids, close_ids, ranked_genres)
    # mix personnalises (Connu / Melange / Inconnu) : seulement ceux qui auront de quoi se remplir
    perso = await personal.cards(user, [n for n, _ in top], ranked_genres, releases)
    perso_list = [m for fam in perso.values() for m in fam]

    # photos : l'artiste en tete de chaque carte, et la rangee « Tes artistes »
    leads = {m["artists"][0] for m in dailies + artist_mixes + genre_mixes + perso_list if m["artists"]}
    mine_cards = {musike.norm(a["name"]): a for a in await taste(user["id"])}
    names = list(dict.fromkeys([*leads, *favourites, *[n for n, _ in top[:12]]]))
    cards = {musike.norm(c["name"]): c for c in await artist_cards([n for n in names if musike.norm(n) not in mine_cards])}
    cards |= mine_cards
    for m in dailies + artist_mixes + genre_mixes + [x for x in perso_list if "image" not in x]:
        lead = cards.get(musike.norm(m["artists"][0])) if m["artists"] else None
        m["image"] = (lead or {}).get("thumb")
        m["covers"] = [c["thumb"] for c in (cards.get(musike.norm(n)) for n in m["artists"][:4]) if c and c.get("thumb")]
    artists = [cards.get(musike.norm(n)) or {"name": n, "artistId": None, "thumb": None} for n, _ in top[:12]]
    return {
        "builtAt": int(time.time()),
        "dailyMixes": dailies,
        "artistMixes": artist_mixes,
        "genreMixes": genre_mixes,
        "personal": perso,
        "tags": ranked_genres[:80],  # carte des genres : sortis du brouillard
        "artists": artists,
        "releases": releases,
    }


_prewarming: set[int] = set()
_background: set[asyncio.Task] = set()


async def _prewarm(user: dict, home_data: dict) -> None:
    """Prepare tous les mix de l'accueil, un par un (le Pi cherche sur YouTube : pas tout a la fois)."""
    if user["id"] in _prewarming:
        return
    _prewarming.add(user["id"])
    try:
        await _prewarm_all(user, home_data)
    except Exception as e:  # base ou source en panne : on reessaiera au prochain accueil
        log.warning("preparation des mix : %s", e)
    finally:
        _prewarming.discard(user["id"])


async def _prewarm_all(user: dict, home_data: dict) -> None:
    for m in _all_mixes(home_data):
        key = _mix_key(user["id"], home_data["builtAt"], m["id"])
        if await peek(key):
            continue
        try:
            await build(key, lambda m=m: build_mix(user, m))
        except Exception as e:
            log.warning("mix %s : %s", m["id"], e)


async def home(user: dict) -> dict:
    key = _home_key(user["id"])
    hit = await peek(key)
    base = {"taste": len(await taste(user["id"])), "history": await _history_size(user["id"])}
    base["needsTaste"] = base["taste"] < TASTE_MIN and base["history"] < 50
    if hit:
        data, age = hit
        if age >= HOME_TTL or "personal" not in data:
            # perime (ou d'un format plus ancien) : servi tout de suite, refait en fond
            build(key, lambda: build_home(user))
        t = asyncio.create_task(_prewarm(user, data))
        _background.add(t)  # asyncio ne garde qu'une reference faible aux taches
        t.add_done_callback(_background.discard)
        return {"status": "ready", **base, **data}
    task = build(key, lambda: build_home(user))
    try:
        await asyncio.wait_for(asyncio.shield(task), timeout=FIRST_WAIT)
    except asyncio.TimeoutError:
        return {"status": "building", **base}
    except (asyncio.CancelledError, TasteChanged):
        # gouts changes pendant la construction : la nouvelle part au prochain appel
        if asyncio.current_task() and asyncio.current_task().cancelling():
            raise
        return {"status": "building", **base}
    except Exception as e:
        log.warning("accueil : %s", e)
        return {"status": "error", **base}
    return await home(user)


# ---------- un mix (titres) ----------

def _mix_key(user_id: int, built_at: int, mix_id: str) -> str:
    return f"home-mix:{user_id}:{built_at}:{mix_id}"


def _all_mixes(data: dict) -> list[dict]:
    perso = [m for fam in (data.get("personal") or {}).values() for m in fam]
    return data["dailyMixes"] + data["artistMixes"] + data["genreMixes"] + perso


async def build_mix(user: dict, m: dict) -> dict:
    if m["kind"] == "personal":
        return {**m, **await personal.build(user, m)}
    rng = random.Random(f"{user['id']}:{m['id']}:{date.today()}")
    token = await _lb_token(user)
    weights = await _artist_weights(user["id"])
    known = {musike.norm(n) for n in weights}
    tags = await artist_tags(m["artists"][:25] or ([m["seed"]] if m.get("seed") else []))
    if m["kind"] == "daily":
        familiar, new = await asyncio.gather(
            _familiar(user["id"], m["artists"], tags, token, 22, rng),
            _new_from_neighbours([tags[k] for k in (musike.norm(n) for n in m["artists"][:4]) if k in tags], known, token, 10, rng),
        )
        tracks = _interleave(familiar, new, MIX_SIZE)
    elif m["kind"] == "artist":
        seed, others = m["artists"][0], m["artists"][1:]
        mine, around = await asyncio.gather(
            _familiar(user["id"], [seed], tags, token, 10, rng),
            _familiar(user["id"], others, tags, token, 22, rng),
        )
        # le titre de l'artiste d'abord, puis un de lui toutes les trois places
        tracks = _interleave(around, mine, MIX_SIZE)
        if mine:
            tracks = [mine[0], *[t for t in tracks if t["id"] != mine[0]["id"]]]
    else:
        familiar = await _familiar(user["id"], m["artists"], tags, token, 15, rng) if m["artists"] else []
        new: list[dict] = []
        if token:
            try:
                new = await radio(token, f"tag:({m['tag']})", "medium", 25)
            except Exception as e:
                log.warning("radio %s : %s", m["tag"], e)
        rng.shuffle(new)
        ids = {t["id"] for t in familiar}
        tracks = _interleave(familiar, [t for t in new if t["id"] not in ids], MIX_SIZE) if familiar else new[:MIX_SIZE]
    return {**m, "tracks": tracks}


async def mix(user: dict, mix_id: str) -> dict:
    data = await home(user)
    if data.get("status") != "ready":
        return {"status": data.get("status", "building")}
    m = next((x for x in _all_mixes(data) if x["id"] == mix_id), None)
    if not m:
        # carte d'un accueil precedent (gouts changes, accueil refait) : le dernier mix construit sous ce nom
        async with pool.connection() as conn:
            row = await (
                await conn.execute(
                    "SELECT payload FROM web_cache WHERE key LIKE %s ORDER BY fetched_at DESC LIMIT 1",
                    (f"home-mix:{user['id']}:%:{mix_id}",),
                )
            ).fetchone()
        return {"status": "ready", "mix": row["payload"] if row else None}
    key = _mix_key(user["id"], data["builtAt"], mix_id)
    hit = await peek(key)
    # un mix personnalise garde vide (avant que les mix vides ne soient plus gardes) se refait
    if hit and (hit[0].get("tracks") or m["kind"] != "personal"):
        return {"status": "ready", "mix": hit[0]}
    task = build(key, lambda: build_mix(user, m))
    try:
        result = await asyncio.wait_for(asyncio.shield(task), timeout=FIRST_WAIT)
    except asyncio.TimeoutError:
        return {"status": "building", "mix": {**m, "tracks": []}}
    except Exception as e:  # mix vide ou source en panne : rien n'est garde, la prochaine ouverture reessaie
        log.warning("mix %s : %s", mix_id, e)
        return {"status": "error"}
    return {"status": "ready", "mix": result}


# ---------- radio : Connu / Melange / Inconnu, par rapport a TES ecoutes ----------
# Les modes easy / hard de ListenBrainz reglent la distance au point de depart, pas la notoriete : « Connu » en
# shoegaze sortait des groupes obscurs. Ici : Connu = tes artistes (et les classiques de l'artiste demande) d'abord,
# Inconnu = seulement des artistes que tu n'ecoutes pas, Melange = un connu, un inconnu.

def _artists_of(t: dict) -> set[str]:
    """Noms normalises d'un titre : chaque artiste credite, plus le credit entier et sa premiere partie
    (« Simon & Garfunkel » doit rester reconnu tel quel, comme dans tes ecoutes)."""
    credit = t.get("artist") or ""
    parts = [*re.split(r",|&| feat\.? | x ", credit), credit, credit.split(",")[0]]
    return {musike.norm(a) for a in parts if musike.norm(a)}


async def radio_for(user: dict, prompt: str, mode: str, budget: float | None) -> list[dict]:
    """Radio de `prompt` triee en Connu / Melange / Inconnu ; la radio d'un titre commence par ce titre."""
    lead: list[dict] = []
    out = await _radio_sorted(user, prompt, mode, budget, lead)
    return (lead + [t for t in out if not lead or t["id"] != lead[0]["id"]])[:30]


async def _radio_sorted(user: dict, prompt: str, mode: str, budget: float | None, lead: list[dict]) -> list[dict]:
    rng = random.Random()
    known = {musike.norm(n) for n in await _artist_weights(user["id"])}
    lb_mode = {"easy": "easy", "hard": "hard"}.get(mode, "medium")
    # Inconnu jette des titres : on en demande plus
    token = await _lb_token(user)
    # annee / pays (carte Explorer) : un vivier a soi, trie ensuite comme une radio
    tracks = await eras.pool_for(user, prompt, token)
    if tracks is None:
        tracks = await radio(token, prompt, lb_mode, 45 if mode == "hard" else 30, budget=budget)
    seed = re.match(r"artist:\((.+)\)$", prompt.strip())
    if prompt.startswith("track:") and tracks:
        lead.append(tracks[0])
        tracks = tracks[1:]
    if mode == "hard":
        drop = known | ({musike.norm(seed.group(1))} if seed else set()) | (_artists_of(lead[0]) if lead else set())
        fresh = [t for t in tracks if not (_artists_of(t) & drop)]
        return fresh[:30] if len(fresh) >= 5 else tracks[:30]
    mine = [t for t in tracks if _artists_of(t) & known]
    other = [t for t in tracks if not (_artists_of(t) & known)]
    if mode == "easy":
        # les classiques de l'artiste demande ouvrent la radio
        classics: list[dict] = []
        if seed:
            tags = await artist_tags([seed.group(1)])
            info = tags.get(musike.norm(seed.group(1))) or {}
            pop = await _popular(info.get("mbid"), await _lb_token(user), 6)
            classics = await musike.resolve_many(pop, 6) if pop else []
        out, seen = [], set()
        for t in classics + mine + other:
            if t["id"] not in seen:
                seen.add(t["id"])
                out.append(t)
        return out[:30]
    rng.shuffle(mine)
    return _interleave(mine, other, 30) if mine else tracks[:30]


# ---------- radio a la demande (artiste, genre) : un mix qu'on ouvre, garde 6 h ----------

RADIO_TTL = 6 * 3600
RADIO_MIN_TRACKS = 10  # en dessous, la radio a echoue en route (ListenBrainz indisponible) : on reessaiera


async def radio_mix(user: dict, prompt: str, mode: str) -> dict:
    """{status, tracks} : la radio de `prompt` dans le mode demande. Rouvrir la page redonne la meme liste."""
    key = f"radio-mix:{user['id']}:{mode}:{prompt}"
    hit = await peek(key)
    if hit and hit[1] < RADIO_TTL and len(hit[0]) >= RADIO_MIN_TRACKS:
        return {"status": "ready", "tracks": hit[0]}
    task = build(key, lambda: radio_for(user, prompt, mode, None))
    try:
        tracks = await asyncio.wait_for(asyncio.shield(task), timeout=FIRST_WAIT)
    except asyncio.TimeoutError:
        return {"status": "building", "tracks": []}
    except Exception as e:
        log.warning("radio %s : %s", prompt, e)
        return {"status": "error", "tracks": []}
    # rien trouve (ListenBrainz en panne ou limite) : erreur, la page propose de reessayer
    return {"status": "ready" if len(tracks) >= RADIO_MIN_TRACKS else "error", "tracks": tracks}
