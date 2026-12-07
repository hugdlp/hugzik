"""Brique 3 : decouverte facon Rate Your Music.

- Encyclopedie des genres : liste MusicBrainz, hierarchie et canon Wikidata (albums tries par notoriete =
  nombre d'articles Wikipedia), « plus profond » = recherche MusicBrainz par tag, auditeurs ListenBrainz.
- Fiche album : MusicBrainz (annee, label, pays, genres) + terriers expliques Wikidata (producteur, label,
  membres, meme genre la meme annee). Chaque reco dit pourquoi.
- Notes 1/2 a 5 entre potes et classements.
"""
from __future__ import annotations

import asyncio
import hashlib
import logging
import re
from difflib import SequenceMatcher

from . import musike
from .db import pool
from .sources import DAY, LABELS, album_popularity, cached, cover, mb, sparql

log = logging.getLogger("brain.explore")
UUID = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$")
# pas de singles, EP ni compilations dans le canon
NOT_SINGLE = "FILTER NOT EXISTS { ?a wdt:P31 ?t . VALUES ?t { wd:Q134556 wd:Q169930 wd:Q222910 } }"


def _card(mbid: str, title: str, artist: str = "", year=None, why: str | None = None) -> dict:
    c = {"mbid": mbid, "title": title, "artist": artist, "year": int(year) if year else None, "cover": cover(mbid)}
    if why:
        c["why"] = why
    return c


def _year(date: str | None) -> int | None:
    return int(date[:4]) if date and date[:4].isdigit() else None


def _dedupe(cards: list[dict], skip: set[str] | None = None) -> list[dict]:
    seen, out = set(skip or ()), []
    for c in cards:
        if c["mbid"] not in seen and UUID.match(c["mbid"]):
            seen.add(c["mbid"])
            out.append(c)
    return out


# ---------- genres ----------

async def genre_index() -> list[dict]:
    async def fetch():
        out, offset = [], 0
        while True:
            page = await mb("/genre/all", limit=100, offset=offset)
            out += [{"mbid": g["id"], "name": g["name"]} for g in page.get("genres", [])]
            offset += 100
            if offset >= page.get("genre-count", 0):
                return out

    return await cached("mb:genres", 30 * DAY, fetch)


async def _genre_name(mbid: str) -> str | None:
    return next((g["name"] for g in await genre_index() if g["mbid"] == mbid), None)


async def genre_page(mbid: str) -> dict:
    async def fetch():
        name = await _genre_name(mbid)
        if not name:
            return {}
        item = await sparql(
            f'SELECT ?g ?gLabel ?desc WHERE {{ ?g wdt:P8052 "{mbid}". '
            f'OPTIONAL {{ ?g schema:description ?desc FILTER(lang(?desc) = "fr") }} {LABELS} }} LIMIT 1'
        )
        qid = item[0]["g"] if item else None
        parents, children, canon, artists = [], [], [], []
        if qid:
            rel, albums, arts = await asyncio.gather(
                sparql(
                    f"""SELECT ?x ?xLabel ?mb ?rel WHERE {{
                      {{ wd:{qid} wdt:P279 ?x. BIND("parent" AS ?rel) }} UNION {{ ?x wdt:P279 wd:{qid}. BIND("child" AS ?rel) }}
                      ?x wdt:P8052 ?mb. {LABELS} }}"""
                ),
                sparql(
                    f"""SELECT ?a ?aLabel ?artLabel ?date ?rg ?links WHERE {{
                      ?a wdt:P136 wd:{qid}; wdt:P436 ?rg; wikibase:sitelinks ?links. {NOT_SINGLE}
                      OPTIONAL {{ ?a wdt:P175 ?art }} OPTIONAL {{ ?a wdt:P577 ?date }} {LABELS}
                    }} ORDER BY DESC(?links) LIMIT 120"""
                ),
                sparql(
                    f"""SELECT ?x ?xLabel ?links WHERE {{ ?x wdt:P136 wd:{qid}; wdt:P434 ?mb; wikibase:sitelinks ?links. {LABELS} }}
                    ORDER BY DESC(?links) LIMIT 30"""
                ),
            )
            for r in rel:
                (parents if r["rel"] == "parent" else children).append({"mbid": r["mb"], "name": r["xLabel"]})
            canon = _dedupe([_card(r["rg"], r["aLabel"], r.get("artLabel", ""), _year(r.get("date"))) for r in albums])
            artists = list(dict.fromkeys(r["xLabel"] for r in arts if not r["xLabel"].startswith("Q")))
        # « plus profond » : albums tagues dans MusicBrainz, hors canon
        found = await mb("/release-group", query=f'tag:"{name}" AND primarytype:album AND status:official', limit=100)
        deeper = _dedupe(
            [
                _card(r["id"], r["title"], (r.get("artist-credit") or [{}])[0].get("name", ""), _year(r.get("first-release-date")))
                for r in found.get("release-groups", [])
                if not r.get("secondary-types")  # pas de live / compilations
            ],
            {c["mbid"] for c in canon},
        )
        listeners = await album_popularity([c["mbid"] for c in canon + deeper])
        for c in canon + deeper:
            c["listeners"] = listeners.get(c["mbid"], 0)
        deeper = [c for c in sorted(deeper, key=lambda c: -c["listeners"]) if c["listeners"] > 0][:60]
        return {
            "mbid": mbid,
            "name": item[0]["gLabel"] if item and not item[0]["gLabel"].startswith("Q") else name,
            "description": item[0].get("desc", "") if item else "",
            "parents": _dedupe_genres(parents),
            "children": _dedupe_genres(children),
            "albums": canon,
            "deeper": deeper,
            "artists": artists,
        }

    return await cached(f"genre:{mbid}", 7 * DAY, fetch)


def _dedupe_genres(gs: list[dict]) -> list[dict]:
    seen, out = set(), []
    for g in gs:
        if g["mbid"] not in seen and not g["name"].startswith("Q"):
            seen.add(g["mbid"])
            out.append(g)
    return out


async def my_genres(user_id: int, limit: int = 16) -> list[dict]:
    """Genres de tes artistes (ceux relies a MusicBrainz) et des albums que tu as notes."""
    async with pool.connection() as conn:
        rows = await (
            await conn.execute(
                """SELECT unnest(t.artist_mbids)::text AS mbid, count(*) AS n FROM listens l JOIN tracks t ON t.id = l.track_id
                   WHERE l.user_id = %(u)s AND t.artist_mbids IS NOT NULL GROUP BY 1
                   UNION ALL
                   SELECT unnest(t.artist_mbids)::text, count(*) * 3 FROM likes k JOIN tracks t ON t.id = k.track_id
                   WHERE k.user_id = %(u)s AND t.artist_mbids IS NOT NULL GROUP BY 1
                   ORDER BY 2 DESC LIMIT 40""",
                {"u": user_id},
            )
        ).fetchall()
        rated = await (
            await conn.execute(
                "SELECT unnest(a.genres) AS g, count(*) AS n FROM ratings r JOIN albums a ON a.mbid = r.album WHERE r.user_id = %s GROUP BY 1",
                (user_id,),
            )
        ).fetchall()
    score: dict[str, float] = {}
    if rows:
        weights = {r["mbid"]: r["n"] for r in rows}
        values = " ".join(f'"{m}"' for m in weights if UUID.match(m))

        async def fetch():
            return await sparql(
                f"""SELECT ?mb ?gmb ?gLabel WHERE {{ VALUES ?mb {{ {values} }} ?x wdt:P434 ?mb; wdt:P136 ?g. ?g wdt:P8052 ?gmb. {LABELS} }}"""
            )

        try:
            for r in await cached(f"artist-genres:{hashlib.md5(values.encode()).hexdigest()}", 7 * DAY, fetch):
                key = f'{r["gmb"]}|{r["gLabel"]}'
                score[key] = score.get(key, 0) + weights.get(r["mb"], 1)
        except Exception as e:
            log.warning("tes genres : %s", e)
    index = {g["name"]: g["mbid"] for g in await genre_index()}
    for r in rated:
        if r["g"] in index:
            key = f'{index[r["g"]]}|{r["g"]}'
            score[key] = score.get(key, 0) + r["n"] * 5
    top = sorted(score.items(), key=lambda kv: -kv[1])[:limit]
    return [{"mbid": k.split("|", 1)[0], "name": k.split("|", 1)[1]} for k, _ in top]


# ---------- fiche album ----------

async def _album_core(mbid: str) -> dict:
    async def fetch():
        rg = await mb(f"/release-group/{mbid}", inc="artist-credits genres releases")
        if not rg:
            return {}
        credit = rg.get("artist-credit") or []
        releases = sorted(
            (r for r in rg.get("releases", []) if r.get("status") in (None, "Official")),
            key=lambda r: r.get("date") or "9999",
        )
        label, country = None, None
        if releases:
            rel = await mb(f"/release/{releases[0]['id']}", inc="labels")
            label = next((li["label"]["name"] for li in rel.get("label-info", []) if li.get("label")), None)
            country = rel.get("country")
        return {
            "mbid": mbid,
            "title": rg.get("title", ""),
            "artist": "".join(c.get("name", "") + c.get("joinphrase", "") for c in credit),
            "artistMbid": credit[0]["artist"]["id"] if credit else None,
            "year": _year(rg.get("first-release-date")),
            "type": " + ".join([rg.get("primary-type") or "Album", *rg.get("secondary-types", [])]),
            "genres": [{"mbid": g["id"], "name": g["name"]} for g in sorted(rg.get("genres", []), key=lambda g: -g.get("count", 0))][:8],
            "label": label,
            "country": country,
            "cover": cover(mbid),
        }

    return await cached(f"album:{mbid}", 30 * DAY, fetch)


async def _holes(mbid: str, year: int | None) -> list[dict]:
    async def fetch():
        info = await sparql(
            f"""SELECT ?a ?prod ?prodLabel ?label ?labelLabel ?art ?artLabel ?genre ?genreLabel WHERE {{
              ?a wdt:P436 "{mbid}".
              OPTIONAL {{ ?a wdt:P162 ?prod }} OPTIONAL {{ ?a wdt:P264 ?label }} OPTIONAL {{ ?a wdt:P175 ?art }}
              OPTIONAL {{ ?a wdt:P136 ?genre }} {LABELS} }} LIMIT 60"""
        )
        if not info:
            return []
        qid = info[0]["a"]
        pick = lambda k: list(dict.fromkeys((r[k], r[k + "Label"]) for r in info if r.get(k)))  # noqa: E731
        prods, labels, arts, genres = pick("prod"), pick("label"), pick("art"), pick("genre")
        album_cols = "?a ?aLabel ?artLabel ?date ?rg ?links"
        album_tail = f"?a wdt:P436 ?rg; wikibase:sitelinks ?links. OPTIONAL {{ ?a wdt:P175 ?art }} OPTIONAL {{ ?a wdt:P577 ?date }} FILTER(?a != wd:{qid}) {NOT_SINGLE} {LABELS}"
        jobs: list[tuple[str, str, str]] = []  # (titre, requete, pourquoi par defaut)
        for p, pl in prods[:2]:
            jobs.append((f"Produit par {pl}", f"SELECT {album_cols} WHERE {{ ?a wdt:P162 wd:{p}. {album_tail} }} ORDER BY DESC(?links) LIMIT 10", f"produit par {pl}"))
        art_ids = " ".join(f"wd:{a}" for a, _ in arts)
        for lab, ll in labels[:1]:
            era = f"FILTER(YEAR(?date) >= {year - 4} && YEAR(?date) <= {year + 4})" if year else ""
            not_same = f"FILTER NOT EXISTS {{ VALUES ?same {{ {art_ids} }} ?a wdt:P175 ?same }}" if art_ids else ""
            jobs.append((f"Même label : {ll}", f"SELECT {album_cols} WHERE {{ ?a wdt:P264 wd:{lab}; wdt:P577 ?date. {era} {not_same} {album_tail} }} ORDER BY DESC(?links) LIMIT 10", f"sur {ll}" + (" à la même époque" if year else "")))
        if year:
            for g, gl in genres[:2]:
                jobs.append((f"{gl.capitalize()}, {year}", f"SELECT {album_cols} WHERE {{ ?a wdt:P136 wd:{g}; wdt:P577 ?date. FILTER(YEAR(?date) = {year}) {album_tail} }} ORDER BY DESC(?links) LIMIT 10", f"{gl} sorti en {year}"))
        tasks = [sparql(q) for _, q, _ in jobs]
        # les membres et leurs autres groupes (ou les groupes de l'artiste solo)
        members_q = None
        if arts:
            a0 = arts[0][0]
            members_q = f"""SELECT ?m ?mLabel ?g ?gLabel ?a ?aLabel ?date ?rg ?links WHERE {{
                {{ wd:{a0} wdt:P527 ?m. }} UNION {{ BIND(wd:{a0} AS ?m) }}
                {{ ?g wdt:P527 ?m. }} UNION {{ ?m wdt:P463 ?g. }}
                FILTER(?g != wd:{a0})
                ?a wdt:P175 ?g; wdt:P436 ?rg; wikibase:sitelinks ?links. {NOT_SINGLE} OPTIONAL {{ ?a wdt:P577 ?date }} {LABELS}
              }} ORDER BY DESC(?links) LIMIT 80"""
            tasks.append(sparql(members_q))
        results = await asyncio.gather(*tasks, return_exceptions=True)
        holes = []
        for (title, _, why), rows in zip(jobs, results):
            if isinstance(rows, Exception):
                continue
            items = _dedupe([_card(r["rg"], r["aLabel"], r.get("artLabel", ""), _year(r.get("date")), why) for r in rows], {mbid})[:8]
            if items:
                holes.append({"title": title, "items": items})
        if members_q and not isinstance(results[-1], Exception):
            per_group, items = set(), []
            for r in results[-1]:
                if r["g"] in per_group or r["gLabel"].startswith("Q"):
                    continue
                per_group.add(r["g"])
                who = r["mLabel"]
                why = f"{who} joue aussi dans {r['gLabel']}" if r["m"] != arts[0][0] else f"{who} fait aussi partie de {r['gLabel']}"
                items.append(_card(r["rg"], r["aLabel"], r["gLabel"], _year(r.get("date")), why))
            items = _dedupe(items, {mbid})[:8]
            if items:
                holes.insert(0, {"title": "Les membres ailleurs", "items": items})
        return holes

    try:
        return await cached(f"holes:{mbid}", 7 * DAY, fetch)
    except Exception as e:
        log.warning("terriers %s : %s", mbid, e)
        return []


async def album_page(mbid: str, user_id: int) -> dict:
    core = await _album_core(mbid)
    if not core:
        return {}
    async with pool.connection() as conn:
        await conn.execute(
            """INSERT INTO albums (mbid, title, artist, year, genres) VALUES (%s, %s, %s, %s, %s)
               ON CONFLICT (mbid) DO UPDATE SET title = EXCLUDED.title, artist = EXCLUDED.artist, year = EXCLUDED.year,
                 genres = EXCLUDED.genres, updated_at = now()""",
            (mbid, core["title"], core["artist"], core["year"], [g["name"] for g in core["genres"]]),
        )
    holes, listeners, ratings = await asyncio.gather(_holes(mbid, core["year"]), album_popularity([mbid]), album_ratings(mbid, user_id))
    return {**core, "listeners": listeners.get(mbid, 0), "holes": holes, **ratings}


async def album_ratings(mbid: str, user_id: int) -> dict:
    async with pool.connection() as conn:
        rows = await (
            await conn.execute(
                "SELECT u.id, u.name, r.rating FROM ratings r JOIN users u ON u.id = r.user_id WHERE r.album = %s ORDER BY r.rating DESC",
                (mbid,),
            )
        ).fetchall()
    mine = next((r["rating"] for r in rows if r["id"] == user_id), None)
    avg = round(sum(r["rating"] for r in rows) / len(rows) / 2, 2) if rows else None
    return {"myRating": mine, "average": avg, "friends": [{"name": r["name"], "rating": r["rating"]} for r in rows if r["id"] != user_id]}


async def set_rating(user_id: int, mbid: str, rating: int | None) -> dict:
    async with pool.connection() as conn:
        if rating is None:
            await conn.execute("DELETE FROM ratings WHERE user_id = %s AND album = %s", (user_id, mbid))
        else:
            await conn.execute(
                """INSERT INTO ratings (user_id, album, rating) VALUES (%s, %s, %s)
                   ON CONFLICT (user_id, album) DO UPDATE SET rating = EXCLUDED.rating, created_at = now()""",
                (user_id, mbid, rating),
            )
    return await album_ratings(mbid, user_id)


async def youtube_album(mbid: str) -> str | None:
    """Id de l'album YouTube Music correspondant (via musike sur le Pi), pour l'ecouter."""
    async with pool.connection() as conn:
        row = await (await conn.execute("SELECT title, artist, ytm_album FROM albums WHERE mbid = %s", (mbid,))).fetchone()
    if not row:
        return None
    if row["ytm_album"]:
        return row["ytm_album"]
    async with musike._slots:
        r = await musike.client.get(f"{musike.MUSIKE_URL}/api/search/albums", params={"q": f"{row['artist']} {row['title']}"[:200]})
    albums = r.json().get("albums", []) if r.status_code == 200 else []

    def score(a: dict) -> float:
        t = SequenceMatcher(None, musike.norm(row["title"]), musike.norm(a.get("title", ""))).ratio()
        wa, aa = musike.norm(row["artist"]), musike.norm(a.get("artist", ""))
        art = 1.0 if wa and aa and (wa in aa or aa in wa) else SequenceMatcher(None, wa, aa).ratio()
        return t * 0.6 + art * 0.4 if art >= 0.5 else 0.0

    best = max(albums, key=score, default=None)
    if not best or score(best) < 0.7:
        return None
    async with pool.connection() as conn:
        await conn.execute("UPDATE albums SET ytm_album = %s WHERE mbid = %s", (best["id"], mbid))
    return best["id"]


# ---------- classements ----------

async def charts(user_id: int, who: str, year: int | None, decade: int | None, genre: str | None) -> list[dict]:
    where, params = ["true"], {"u": user_id}
    if who == "me":
        where.append("r.user_id = %(u)s")
    if year:
        where.append("a.year = %(y)s")
        params["y"] = year
    if decade:
        where.append("a.year >= %(d)s AND a.year < %(d)s + 10")
        params["d"] = decade
    if genre:
        where.append("%(g)s = ANY(a.genres)")
        params["g"] = genre
    async with pool.connection() as conn:
        rows = await (
            await conn.execute(
                f"""SELECT a.mbid::text, a.title, a.artist, a.year, round(avg(r.rating) / 2, 2)::float AS average,
                           count(*) AS votes, array_agg(u.name || ':' || r.rating ORDER BY r.rating DESC) AS who,
                           max(r.rating) FILTER (WHERE r.user_id = %(u)s) AS mine
                    FROM ratings r JOIN albums a ON a.mbid = r.album JOIN users u ON u.id = r.user_id
                    WHERE {' AND '.join(where)}
                    GROUP BY a.mbid ORDER BY avg(r.rating) DESC, count(*) DESC, a.title LIMIT 200""",
                params,
            )
        ).fetchall()
    return [
        {
            **_card(r["mbid"], r["title"], r["artist"], r["year"]),
            "average": r["average"],
            "votes": r["votes"],
            "myRating": r["mine"],
            "ratings": [{"name": w.rsplit(":", 1)[0], "rating": int(w.rsplit(":", 1)[1])} for w in r["who"]],
        }
        for r in rows
    ]


async def warm() -> None:
    """Prepare la liste des genres au demarrage (23 requetes MusicBrainz)."""
    try:
        await genre_index()
    except Exception as e:
        log.warning("liste des genres : %s", e)
