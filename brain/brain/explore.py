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
import time
import unicodedata
from difflib import SequenceMatcher

import httpx

from . import musike
from .db import pool
from .sources import (DAY, LABELS, album_popularity, build, cached, cover, mb, peek, sparql, wd_claims, wd_entities,
                      wd_label, wd_search)

log = logging.getLogger("brain.explore")
UUID = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$")
# pas de singles, EP ni compilations dans le canon
NOT_SINGLE = "FILTER NOT EXISTS { ?a wdt:P31 ?t . VALUES ?t { wd:Q134556 wd:Q169930 wd:Q222910 } }"
# Blazegraph garde l'ordre ecrit des motifs (le plus selectif d'abord) au lieu de partir de tous les albums :
# canon du rock 60 s (504) -> 3 s, artistes du shoegaze 37 s -> 0,5 s, « membres ailleurs » 504 -> 4 s
NO_OPT = 'hint:Query hint:optimizer "None".'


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


# ---------- recherche de genres : nom MusicBrainz, autres noms Wikidata, et quelques surnoms courants ----------

# surnoms absents de Wikidata -> genres MusicBrainz
NICKNAMES = {
    "jfunk": ["future funk", "city pop"],
    "japanfunk": ["future funk", "city pop"],
    "japanesefunk": ["future funk", "city pop"],
    "jpop": ["j-pop"],
    "jrock": ["j-rock"],
    "kpop": ["k-pop"],
    "dnb": ["drum and bass"],
    "lofi": ["lo-fi hip hop", "lo-fi"],
    "rnb": ["r&b", "contemporary r&b"],
}


def _flat(s: str) -> str:
    """« Drum ’n’ Bass » -> « drumnbass », « Électro » -> « electro » (les caracteres japonais restent)."""
    s = unicodedata.normalize("NFKD", s.lower())
    return "".join(c for c in s if c.isalnum() and not unicodedata.combining(c))


async def genre_aliases() -> dict[str, list[str]]:
    """mbid du genre -> ses noms Wikidata (anglais, francais, japonais, portugais, espagnol, allemand)."""

    async def fetch():
        rows = await sparql(
            """SELECT ?mb ?label WHERE { ?item wdt:P8052 ?mb .
                 { ?item rdfs:label ?label } UNION { ?item skos:altLabel ?label }
                 FILTER(LANG(?label) IN ("en", "fr", "ja", "pt", "es", "de")) }""",
            timeout=90,
        )
        out: dict[str, set[str]] = {}
        for r in rows:
            out.setdefault(r["mb"], set()).add(r["label"])
        return {k: sorted(v) for k, v in out.items()}

    return await cached("wd:genre-aliases", 30 * DAY, fetch)


async def genre_search(q: str, limit: int = 6) -> list[dict]:
    """Genres qui repondent a `q` : nom exact, autre nom exact, debut, puis contenu (le nom MusicBrainz d'abord)."""
    want = _flat(q)
    if len(want) < 2:
        return []
    index = await genre_index()
    try:
        aliases = await genre_aliases()
    except Exception as e:  # Wikidata en panne : les noms MusicBrainz suffisent
        log.warning("autres noms des genres : %s", e)
        aliases = {}
    nick = set(NICKNAMES.get(want, []))
    scored = []
    for g in index:
        best, via = None, None
        if g["name"] in nick:
            best = 1
        for name, main in [(g["name"], True), *((a, False) for a in aliases.get(g["mbid"], []))]:
            f = _flat(name)
            if not f:
                continue
            if f == want:
                s = 0 if main else 1
            elif f.startswith(want):
                s = 2 if main else 3
            elif len(want) >= 3 and want in f:
                s = 4 if main else 5
            else:
                continue
            if best is None or s < best:
                best, via = s, None if main else name
        if best is not None:
            scored.append((best, len(g["name"]), g["name"], {"mbid": g["mbid"], "name": g["name"], "alias": via}))
    scored.sort(key=lambda x: x[:3])
    return [x[3] for x in scored[:limit]]


_genre_names: dict[str, str] = {}


async def _genre_name(mbid: str) -> str | None:
    if mbid not in _genre_names:  # liste gardee en memoire (2 230 genres), relue si un genre manque
        _genre_names.update({g["mbid"]: g["name"] for g in await genre_index()})
    return _genre_names.get(mbid)


GENRE_TTL = 30 * DAY  # un genre bouge peu : perime, il est servi tout de suite et refait en tache de fond
RETRY_INCOMPLETE = 3600  # page construite alors qu'une source etait en panne : refaite au bout d'une heure
FIRST_WAIT = 4.0  # secondes d'attente avant de repondre avec une page partielle (status building)
_genre_partial: dict[str, dict] = {}


def _canon_queries(qid: str) -> tuple[str, str]:
    """Canon (albums les plus cites) et artistes du genre : libelles cherches apres le LIMIT, ordre des motifs impose."""
    albums = f"""SELECT ?a ?aLabel ?artLabel ?date ?rg ?links WHERE {{
      {{ SELECT ?a ?rg ?links WHERE {{ {NO_OPT} ?a wdt:P136 wd:{qid}. ?a wdt:P436 ?rg. ?a wikibase:sitelinks ?links. {NOT_SINGLE} }}
         ORDER BY DESC(?links) LIMIT 120 }}
      OPTIONAL {{ ?a wdt:P175 ?art }} OPTIONAL {{ ?a wdt:P577 ?date }} {LABELS}
    }} ORDER BY DESC(?links)"""
    artists = f"""SELECT ?x ?xLabel ?links WHERE {{
      {{ SELECT DISTINCT ?x ?links WHERE {{ {NO_OPT} ?x wdt:P136 wd:{qid}. ?x wdt:P434 ?mb. ?x wikibase:sitelinks ?links. }}
         ORDER BY DESC(?links) LIMIT 30 }} {LABELS}
    }} ORDER BY DESC(?links)"""
    return albums, artists


async def _genre_identity(mbid: str) -> dict:
    """Element Wikidata du genre, description, parents / enfants, par l'API classique (~1 s ; SPARQL : 5 a 20 s)."""
    qids = await wd_search(f"haswbstatement:P8052={mbid}", 1)
    if not qids:
        return {"qid": None}
    qid = qids[0]
    ents, kids = await asyncio.gather(
        wd_entities([qid]), wd_search(f"haswbstatement:P279={qid} haswbstatement:P8052", 200)
    )
    ent = ents.get(qid) or {}
    parents = wd_claims(ent, "P279")
    rel = await wd_entities(parents + kids, "labels|claims") if parents or kids else {}

    def ref(q: str) -> dict | None:
        e = rel.get(q) or {}
        mb_ids = [m for m in wd_claims(e, "P8052") if isinstance(m, str) and UUID.match(m)]
        return {"mbid": mb_ids[0], "name": wd_label(e, q)} if mb_ids else None

    return {
        "qid": qid,
        "label": wd_label(ent, qid),
        "description": ((ent.get("descriptions") or {}).get("fr") or {}).get("value", ""),
        "parents": _dedupe_genres([r for r in map(ref, parents) if r]),
        "children": _dedupe_genres([r for r in map(ref, kids) if r]),
    }


async def _genre_deeper(name: str, urgent: bool) -> list[dict]:
    """« Plus profond » : albums tagues dans MusicBrainz (une recherche), avec leurs auditeurs ListenBrainz."""
    found = await mb("/release-group", urgent=urgent, query=f'tag:"{name}" AND primarytype:album AND status:official', limit=100)
    cards = _dedupe(
        [
            _card(r["id"], r["title"], (r.get("artist-credit") or [{}])[0].get("name", ""), _year(r.get("first-release-date")))
            for r in found.get("release-groups", [])
            if not r.get("secondary-types")  # pas de live / compilations
        ]
    )
    listeners = await album_popularity([c["mbid"] for c in cards])
    for c in cards:
        c["listeners"] = listeners.get(c["mbid"], 0)
    return [c for c in sorted(cards, key=lambda c: -c["listeners"]) if c["listeners"] > 0]


async def _build_genre(mbid: str, name: str, partial: dict, urgent: bool) -> dict:
    """Identite Wikidata et « plus profond » MusicBrainz en parallele, puis le canon (SPARQL, lent).
    `partial` se remplit au fur et a mesure : c'est ce que voit l'app pendant la construction."""
    incomplete = False

    async def identity() -> dict:
        nonlocal incomplete
        try:
            ident = await _genre_identity(mbid)
        except Exception as e:
            log.warning("genre %s, Wikidata : %s", name, e)
            incomplete = True
            return {"qid": None}
        finally:
            partial["_identity"] = True
        if ident["qid"]:
            partial.update(
                name=ident["label"] if not ident["label"].startswith("Q") else name,
                description=ident["description"], parents=ident["parents"], children=ident["children"],
            )
        return ident

    async def deeper() -> list[dict]:
        nonlocal incomplete
        try:
            cards = await _genre_deeper(name, urgent)
        except Exception as e:
            log.warning("genre %s, MusicBrainz : %s", name, e)
            incomplete = True
            return []
        finally:
            partial["_deeper"] = True
        partial["deeper"] = cards[:60]
        return cards

    async def canon_of(query: str) -> list[dict]:
        rows = await sparql(query)
        cards = _dedupe([_card(r["rg"], r["aLabel"], r.get("artLabel", ""), _year(r.get("date"))) for r in rows])
        listeners = await album_popularity([c["mbid"] for c in cards])
        for c in cards:
            c["listeners"] = listeners.get(c["mbid"], 0)
        partial["albums"] = cards
        return cards

    deeper_task = asyncio.create_task(deeper())
    ident = await identity()
    canon, artists = [], []
    if ident["qid"]:
        albums_q, artists_q = _canon_queries(ident["qid"])
        found = await asyncio.gather(canon_of(albums_q), sparql(artists_q), return_exceptions=True)
        for f in found:
            if isinstance(f, Exception):
                log.warning("genre %s, canon : %s", name, f)
                incomplete = True
        canon = found[0] if isinstance(found[0], list) else []
        if isinstance(found[1], list):
            artists = list(dict.fromkeys(r["xLabel"] for r in found[1] if not r["xLabel"].startswith("Q")))
    in_canon = {c["mbid"] for c in canon}
    deeper_cards = [c for c in await deeper_task if c["mbid"] not in in_canon][:60]
    if incomplete and not ident["qid"] and not deeper_cards:
        raise httpx.HTTPError(f"genre {name} : sources indisponibles")
    page = {
        "mbid": mbid,
        "name": partial.get("name", name),
        "description": ident.get("description", ""),
        "parents": ident.get("parents", []),
        "children": ident.get("children", []),
        "albums": canon,
        "deeper": deeper_cards,
        "artists": artists,
    }
    if incomplete:
        page["incomplete"] = True  # interne : refaite plus tot (RETRY_INCOMPLETE), jamais renvoye a l'app
    return page


def _start_genre(mbid: str, name: str, urgent: bool = True) -> asyncio.Task:
    key = f"genre:{mbid}"
    partial = _genre_partial.setdefault(mbid, {})
    task = build(key, lambda: _build_genre(mbid, name, partial, urgent))
    task.add_done_callback(lambda _: _genre_partial.pop(mbid, None))
    return task


def _public(page: dict, status: str = "ready") -> dict:
    return {**{k: v for k, v in page.items() if k != "incomplete"}, "status": status}


def _stale(page: dict, age: float, ttl: int) -> bool:
    return age > ttl or (bool(page.get("incomplete")) and age > RETRY_INCOMPLETE)


async def genre_page(mbid: str) -> dict:
    """Page du genre. Premiere ouverture : si elle n'est pas prete en FIRST_WAIT s, reponse partielle
    `status: building` (ce qui est deja arrive), l'app redemande ; sinon `status: ready`."""
    key = f"genre:{mbid}"
    hit = await peek(key)
    if hit and hit[0]:
        page, age = hit
        if _stale(page, age, GENRE_TTL):
            name = await _genre_name(mbid)
            if name:
                _start_genre(mbid, name, urgent=False)
        return _public(page)
    name = await _genre_name(mbid)
    if not name:
        return {}
    task = _start_genre(mbid, name)
    partial = _genre_partial.get(mbid, {})
    # on attend la page entiere, ou au moins la premiere vague (Wikidata + MusicBrainz, ~1-2 s), FIRST_WAIT s maximum
    deadline = time.monotonic() + FIRST_WAIT
    while not task.done() and time.monotonic() < deadline and not (partial.get("_identity") and partial.get("_deeper")):
        await asyncio.wait({task}, timeout=0.25)
    if task.done():
        return _public(task.result())  # leve l'erreur de construction s'il y en a une
    skeleton = {"mbid": mbid, "name": name, "description": "", "parents": [], "children": [], "albums": [],
                "deeper": [], "artists": []}
    return {**skeleton, **{k: v for k, v in partial.items() if not k.startswith("_")}, "status": "building"}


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

ALBUM_TTL = 90 * DAY  # fiche MusicBrainz (titre, annee, label) : ne bouge quasiment plus
HOLES_TTL = 30 * DAY
HOLE_TIMEOUT = 30  # une requete de terrier plus lente est abandonnee (refaite une heure plus tard)
_holes_partial: dict[str, list] = {}


async def _album_core(mbid: str) -> dict:
    async def fetch():
        rg = await mb(f"/release-group/{mbid}", urgent=True, inc="artist-credits genres releases")
        if not rg:
            return {}
        credit = rg.get("artist-credit") or []
        releases = sorted(
            (r for r in rg.get("releases", []) if r.get("status") in (None, "Official")),
            key=lambda r: r.get("date") or "9999",
        )
        label, country = None, None
        if releases:
            rel = await mb(f"/release/{releases[0]['id']}", urgent=True, inc="labels")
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

    return await cached(f"album:{mbid}", ALBUM_TTL, fetch)


async def _album_entity(mbid: str) -> dict | None:
    """Album Wikidata (P436 = release group) et ses producteurs, labels, artistes, genres avec libelles.
    API classique : ~1 s, la ou la requete SPARQL equivalente prenait 8 a 13 s."""
    qids = await wd_search(f"haswbstatement:P436={mbid}", 1)
    if not qids:
        return None
    qid = qids[0]
    ent = (await wd_entities([qid], "claims")).get(qid) or {}
    props = {k: [v for v in wd_claims(ent, p) if isinstance(v, str) and v.startswith("Q")]
             for k, p in (("prod", "P162"), ("label", "P264"), ("art", "P175"), ("genre", "P136"))}
    labels = await wd_entities([q for vs in props.values() for q in vs], "labels")
    return {"qid": qid, **{k: [(q, wd_label(labels.get(q) or {}, q)) for q in dict.fromkeys(vs)] for k, vs in props.items()}}


def _hole_query(core: str, qid: str, limit: int = 10) -> str:
    """Albums notoires qui verifient `core` ; libelles cherches apres le LIMIT (bien plus rapide)."""
    return f"""SELECT ?a ?aLabel ?artLabel ?date ?rg ?links WHERE {{
      {{ SELECT DISTINCT ?a ?rg ?links WHERE {{ {NO_OPT} {core} ?a wdt:P436 ?rg. ?a wikibase:sitelinks ?links.
         FILTER(?a != wd:{qid}) {NOT_SINGLE} }} ORDER BY DESC(?links) LIMIT {limit} }}
      OPTIONAL {{ ?a wdt:P175 ?art }} OPTIONAL {{ ?a wdt:P577 ?date }} {LABELS}
    }} ORDER BY DESC(?links)"""


async def _build_holes(mbid: str, core_task: asyncio.Future, partial: list) -> dict:
    info = await _album_entity(mbid)
    if not info:
        return {"holes": []}
    year = (await core_task or {}).get("year")
    qid, prods, labels, arts, genres = info["qid"], info["prod"], info["label"], info["art"], info["genre"]
    jobs: list[tuple[str, str, str]] = []  # (titre, requete, pourquoi)
    for p, pl in prods[:2]:
        jobs.append((f"Produit par {pl}", _hole_query(f"?a wdt:P162 wd:{p}.", qid), f"produit par {pl}"))
    art_ids = " ".join(f"wd:{a}" for a, _ in arts)
    for lab, ll in labels[:1]:
        era = f"FILTER(YEAR(?d0) >= {year - 4} && YEAR(?d0) <= {year + 4})" if year else ""
        not_same = f"FILTER NOT EXISTS {{ VALUES ?same {{ {art_ids} }} ?a wdt:P175 ?same }}" if art_ids else ""
        jobs.append((f"Même label : {ll}", _hole_query(f"?a wdt:P264 wd:{lab}; wdt:P577 ?d0. {era} {not_same}", qid),
                     f"sur {ll}" + (" à la même époque" if year else "")))
    if year:
        for g, gl in genres[:2]:
            jobs.append((f"{gl.capitalize()}, {year}", _hole_query(f"?a wdt:P136 wd:{g}; wdt:P577 ?d0. FILTER(YEAR(?d0) = {year})", qid),
                         f"{gl} sorti en {year}"))
    # les membres et leurs autres groupes (ou les groupes de l'artiste solo)
    members_q = None
    if arts:
        a0 = arts[0][0]
        members_q = f"""SELECT ?m ?mLabel ?g ?gLabel ?a ?aLabel ?date ?rg ?links WHERE {{
            {{ SELECT DISTINCT ?m ?g ?a ?rg ?links WHERE {{ {NO_OPT}
               {{ wd:{a0} wdt:P527 ?m. }} UNION {{ BIND(wd:{a0} AS ?m) }}
               {{ ?g wdt:P527 ?m. }} UNION {{ ?m wdt:P463 ?g. }}
               FILTER(?g != wd:{a0})
               ?a wdt:P175 ?g. ?a wdt:P436 ?rg. ?a wikibase:sitelinks ?links. {NOT_SINGLE}
            }} ORDER BY DESC(?links) LIMIT 80 }}
            OPTIONAL {{ ?a wdt:P577 ?date }} {LABELS}
          }} ORDER BY DESC(?links)"""

    def members_hole(rows: list[dict]) -> dict | None:
        per_group, items = set(), []
        for r in rows:
            if r["g"] in per_group or r["gLabel"].startswith("Q"):
                continue
            per_group.add(r["g"])
            who = r["mLabel"]
            why = f"{who} joue aussi dans {r['gLabel']}" if r["m"] != arts[0][0] else f"{who} fait aussi partie de {r['gLabel']}"
            items.append(_card(r["rg"], r["aLabel"], r["gLabel"], _year(r.get("date")), why))
        items = _dedupe(items, {mbid})[:8]
        return {"title": "Les membres ailleurs", "items": items} if items else None

    def job_hole(title: str, why: str, rows: list[dict]) -> dict | None:
        items = _dedupe([_card(r["rg"], r["aLabel"], r.get("artLabel", ""), _year(r.get("date")), why) for r in rows], {mbid})[:8]
        return {"title": title, "items": items} if items else None

    # chaque terrier s'affiche des qu'il est pret (partial), dans l'ordre : membres, producteurs, label, genres
    slots: dict[int, dict | None] = {}
    failed: list[Exception] = []

    async def run(order: int, query: str, shape) -> None:
        try:
            slots[order] = shape(await sparql(query, timeout=HOLE_TIMEOUT))
        except Exception as e:
            failed.append(e)
            return
        partial[:] = [slots[k] for k in sorted(slots) if slots[k]]

    runs = [run(0, members_q, members_hole)] if members_q else []  # en tete de la file Wikidata
    runs += [run(i + 1, q, lambda rows, t=t, w=w: job_hole(t, w, rows)) for i, (t, q, w) in enumerate(jobs)]
    await asyncio.gather(*runs)
    out: dict = {"holes": [slots[k] for k in sorted(slots) if slots[k]]}
    if failed:
        log.warning("terriers %s : %d requete(s) en echec (%r)", mbid, len(failed), failed[0])
        out["incomplete"] = True
    return out


def _holes_of(payload) -> list[dict]:
    # ancien format du cache : la liste seule
    return payload if isinstance(payload, list) else (payload or {}).get("holes", [])


async def album_page(mbid: str, user_id: int) -> dict:
    """Fiche album. La fiche MusicBrainz est attendue ; les terriers (Wikidata, lents) se construisent en
    parallele : pas prets en FIRST_WAIT s -> `holes: []` et `status: building`, l'app redemande."""
    t0 = time.monotonic()
    key = f"holes:{mbid}"
    hit = await peek(key)
    core_task = asyncio.ensure_future(_album_core(mbid))
    holes_task = None
    if not hit or _stale(hit[0] if isinstance(hit[0], dict) else {}, hit[1], HOLES_TTL):
        partial = _holes_partial.setdefault(mbid, [])
        holes_task = build(key, lambda: _build_holes(mbid, core_task, partial))
        holes_task.add_done_callback(lambda _: _holes_partial.pop(mbid, None))
    core = await core_task  # en cas d'echec, la construction des terriers echoue aussi (et le dit dans les journaux)
    if not core:
        return {}
    async with pool.connection() as conn:
        await conn.execute(
            """INSERT INTO albums (mbid, title, artist, year, genres) VALUES (%s, %s, %s, %s, %s)
               ON CONFLICT (mbid) DO UPDATE SET title = EXCLUDED.title, artist = EXCLUDED.artist, year = EXCLUDED.year,
                 genres = EXCLUDED.genres, updated_at = now()""",
            (mbid, core["title"], core["artist"], core["year"], [g["name"] for g in core["genres"]]),
        )
    listeners, ratings = await asyncio.gather(album_popularity([mbid]), album_ratings(mbid, user_id))
    status = "ready"
    if hit:  # meme perimes, les terriers gardes s'affichent tout de suite (rafraichis en tache de fond)
        holes = _holes_of(hit[0])
    else:
        try:
            holes = _holes_of(await asyncio.wait_for(asyncio.shield(holes_task), max(0.5, FIRST_WAIT - (time.monotonic() - t0))))
        except asyncio.TimeoutError:
            holes, status = list(_holes_partial.get(mbid, [])), "building"  # les terriers deja prets
        except Exception as e:  # Wikidata en panne : la fiche sans terriers plutot qu'une erreur
            log.warning("terriers %s : %s", mbid, e)
            holes = []
    return {**core, "listeners": listeners.get(mbid, 0), "holes": holes, **ratings, "status": status}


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
    # « Didi Chung feat.Jennifer Haze » : YouTube Music range l'album sous l'artiste principal
    main_artist = re.split(r"\s*(?:\bfeat\.?|\bft\.|,|&)\s*", row["artist"], maxsplit=1, flags=re.I)[0] or row["artist"]
    async with musike._slots:
        r = await musike.client.get(f"{musike.MUSIKE_URL}/api/search/albums", params={"q": f"{main_artist} {row['title']}"[:200]})
    albums = r.json().get("albums", []) if r.status_code == 200 else []

    def score(a: dict) -> float:
        t = SequenceMatcher(None, musike.norm(row["title"]), musike.norm(a.get("title", ""))).ratio()
        wa, aa = musike.norm(main_artist), musike.norm(a.get("artist", ""))
        art = 1.0 if wa and aa and (wa in aa or aa in wa) else SequenceMatcher(None, wa, aa).ratio()
        return t * 0.6 + art * 0.4 if art >= 0.5 else 0.0

    best = max(albums, key=score, default=None)
    if not best or score(best) < 0.7:
        return None
    async with pool.connection() as conn:
        await conn.execute("UPDATE albums SET ytm_album = %s WHERE mbid = %s", (best["id"], mbid))
    return best["id"]


async def album_tracklist(mbid: str, urgent: bool = True) -> list[dict]:
    """Liste MusicBrainz d'un album (titre, credit, duree, mbid), sans recherche YouTube (gardee 30 jours)."""

    async def fetch():
        data = await mb("/release", urgent=urgent, **{"release-group": mbid, "inc": "recordings+artist-credits", "limit": 5})
        releases = data.get("releases") or []
        # la sortie la plus complete du groupe (edition numerique, deluxe...)
        rel = max(releases, key=lambda r: sum(len(m.get("tracks") or []) for m in r.get("media") or []), default=None)
        if not rel:
            return []
        items = []
        for medium in rel.get("media") or []:
            for t in medium.get("tracks") or []:
                rec = t.get("recording") or {}
                credit = "".join(c.get("name", "") + c.get("joinphrase", "") for c in t.get("artist-credit") or rec.get("artist-credit") or [])
                items.append({"title": t.get("title") or rec.get("title", ""), "artist": credit,
                              "duration_ms": t.get("length") or rec.get("length"), "mbid": rec.get("id")})
        return items

    return await cached(f"album-tracklist:{mbid}", 30 * DAY, fetch)


async def album_tracks(mbid: str) -> list[dict]:
    """Les titres d'un album absent de YouTube Music en tant qu'album (singles, EP, sorties toutes fraiches) :
    sa liste MusicBrainz, cherchee titre par titre sur YouTube (meme recherche stricte que les radios)."""

    async def fetch():
        return await musike.resolve_many((await album_tracklist(mbid))[:40], 40)

    return await cached(f"album-tracks:{mbid}", 7 * DAY, fetch)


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


# genres « Pour creuser » de l'ecran Explorer (native/src/app/explore.tsx, STARTERS)
STARTERS = [
    "shoegaze", "post-punk", "krautrock", "trip hop", "ambient", "jazz fusion", "bossa nova", "afrobeat",
    "french house", "post-rock", "neo-soul", "dream pop", "idm", "city pop", "boom bap", "chanson française",
]


async def _prewarm_genres() -> None:
    """Construit d'avance (ou rafraichit) les genres « Pour creuser » et ceux de chaque pote, un par un.
    MusicBrainz en priorite basse : un ecran ouvert passe devant."""
    by_name = {g["name"]: g["mbid"] for g in await genre_index()}
    wanted = [(by_name[n], n) for n in STARTERS if n in by_name]
    async with pool.connection() as conn:
        users = [r["id"] for r in await (await conn.execute("SELECT id FROM users")).fetchall()]
    for u in users:
        try:
            wanted += [(g["mbid"], await _genre_name(g["mbid"]) or g["name"]) for g in await my_genres(u)]
        except Exception as e:
            log.warning("genres de %s : %s", u, e)
    done = 0
    for mbid, name in dict.fromkeys(wanted):
        hit = await peek(f"genre:{mbid}")
        if hit and hit[0] and not _stale(hit[0], hit[1], GENRE_TTL - 2 * DAY):
            continue
        try:
            await _start_genre(mbid, name, urgent=False)
            done += 1
        except Exception as e:
            log.warning("prechauffage %s : %s", name, e)
        await asyncio.sleep(2)
    log.info("prechauffage : %d genre(s) construit(s) sur %d", done, len(dict.fromkeys(wanted)))


async def warm() -> None:
    """Liste des genres au demarrage (23 requetes MusicBrainz), puis genres prechauffes chaque jour."""
    try:
        await genre_index()
    except Exception as e:
        log.warning("liste des genres : %s", e)
    await asyncio.sleep(30)
    while True:
        try:
            await _prewarm_genres()
        except Exception as e:
            log.warning("prechauffage : %s", e)
        await asyncio.sleep(DAY)
