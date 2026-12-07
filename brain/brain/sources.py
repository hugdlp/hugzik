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
# temps de construction (genres, albums, radio) visibles dans `docker logs hugzik-brain`
_brain_log = logging.getLogger("brain")
if not _brain_log.handlers:
    _h = logging.StreamHandler()
    _h.setFormatter(logging.Formatter("%(asctime)s %(name)s %(levelname)s %(message)s"))
    _brain_log.addHandler(_h)
    _brain_log.setLevel(logging.INFO)
    _brain_log.propagate = False
UA = "hugzik-brain/0.1 ( https://hugzik.skaterider.ovh )"
http = httpx.AsyncClient(timeout=60, headers={"user-agent": UA})

DAY = 86400


async def peek(key: str) -> tuple[object, float] | None:
    """(reponse gardee, age en secondes) ou None, sans rien aller chercher."""
    async with pool.connection() as conn:
        hit = await (
            await conn.execute(
                "SELECT payload, extract(epoch FROM now() - fetched_at) AS age FROM web_cache WHERE key = %s", (key,)
            )
        ).fetchone()
    return (hit["payload"], float(hit["age"])) if hit else None


async def store(key: str, data: object) -> None:
    async with pool.connection() as conn:
        await conn.execute(
            """INSERT INTO web_cache (key, payload) VALUES (%s, %s)
               ON CONFLICT (key) DO UPDATE SET payload = EXCLUDED.payload, fetched_at = now()""",
            (key, json.dumps(data)),
        )


# constructions en cours, une seule par cle (deux ecrans qui demandent le meme genre partagent le travail)
_inflight: dict[str, asyncio.Task] = {}


def build(key: str, fetch: Callable[[], Awaitable[object]]) -> asyncio.Task:
    """Lance (ou rejoint) la construction de `key` en tache de fond ; le resultat va dans web_cache.

    La tache continue meme si le client raccroche : la prochaine ouverture sera instantanee.
    """
    task = _inflight.get(key)
    if task is not None and not task.done():
        return task

    async def run():
        t0 = time.monotonic()
        try:
            data = await fetch()
            await store(key, data)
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


async def cached(key: str, ttl: int, fetch: Callable[[], Awaitable[object]]):
    """Reponse gardee si elle a moins de `ttl` s ; perimee : servie tout de suite et rafraichie en tache de fond."""
    hit = await peek(key)
    if hit and hit[1] < ttl:
        return hit[0]
    if hit:  # perimee : la vieille reponse tout de suite (et si la source est en panne, on la garde)
        build(key, fetch)
        return hit[0]
    return await asyncio.shield(build(key, fetch))


# ---------- MusicBrainz : une requete par seconde, pas plus ----------

_mb_lock = asyncio.Lock()
_mb_last = 0.0
_mb_urgent = 0  # requetes d'un ecran ouvert qui attendent : les taches de fond (prechauffage) passent apres


async def mb(path: str, urgent: bool = False, **params) -> dict:
    global _mb_last, _mb_urgent
    if urgent:
        _mb_urgent += 1
    try:
        while not urgent and _mb_urgent:
            await asyncio.sleep(0.25)
        async with _mb_lock:
            for attempt in range(8):
                wait = 1.05 - (time.monotonic() - _mb_last)
                if wait > 0:
                    await asyncio.sleep(wait)
                t0 = time.monotonic()
                r = await http.get(f"https://musicbrainz.org/ws/2{path}", params={**params, "fmt": "json"})
                _mb_last = time.monotonic()
                log.debug("MB %s %s %.2f s", path, r.status_code, _mb_last - t0)
                if r.status_code == 503:  # serveur sature (zone « global ») ou limite depassee : on patiente
                    log.info("MB %s : 503 (essai %d)", path, attempt + 1)
                    await asyncio.sleep(float(r.headers.get("retry-after", "1")) + attempt * 0.5)
                    continue
                if r.status_code == 404:
                    return {}
                r.raise_for_status()
                return r.json()
        raise httpx.HTTPError(f"MusicBrainz {path} : trop de 503")
    finally:
        if urgent:
            _mb_urgent -= 1


# ---------- Wikidata ----------

_wd_slots = asyncio.Semaphore(3)
WD_API = "https://www.wikidata.org/w/api.php"


async def sparql(query: str, timeout: float = 60) -> list[dict]:
    """Lignes du resultat, chaque valeur a plat (les URI d'entites deviennent leur Q-id)."""
    async with _wd_slots:
        for attempt in range(3):
            t0 = time.monotonic()
            r = await http.get(
                "https://query.wikidata.org/sparql",
                params={"query": query},
                headers={"accept": "application/sparql-results+json"},
                timeout=timeout,
            )
            if r.status_code == 429 and attempt < 2:  # trop de requetes : Wikidata dit combien attendre
                await asyncio.sleep(min(float(r.headers.get("retry-after", "2") or 2), 10))
                continue
            if r.status_code in (502, 503) and time.monotonic() - t0 < 5 and attempt < 2:
                # passerelle surchargee qui refuse tout de suite (frequent) : un nouvel essai passe en general
                await asyncio.sleep(1 + attempt)
                continue
            break
        log.info("SPARQL %s %.1f s : %s", r.status_code, time.monotonic() - t0, " ".join(query.split())[:90])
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


# ---------- Wikidata, API classique : ~0,3 s la ou SPARQL met 5 a 20 s pour les recherches simples ----------

async def wd_api(**params) -> dict:
    r = await http.get(WD_API, params={**params, "format": "json", "formatversion": "2"}, timeout=20)
    r.raise_for_status()
    return r.json()


async def wd_search(statement: str, limit: int = 50) -> list[str]:
    """Q-ids des elements qui ont cette declaration (`haswbstatement:P8052=<mbid>`, `... P279=Q11399 ...`)."""
    data = await wd_api(action="query", list="search", srsearch=statement, srlimit=limit, srnamespace=0)
    return [s["title"] for s in data.get("query", {}).get("search", [])]


async def wd_entities(ids: list[str], props: str = "labels|descriptions|claims") -> dict[str, dict]:
    """Elements Wikidata par paquets de 50 (en parallele), libelles fr / en."""
    ids = list(dict.fromkeys(i for i in ids if i))
    chunks = [ids[i : i + 50] for i in range(0, len(ids), 50)]
    out: dict[str, dict] = {}
    for data in await asyncio.gather(
        *(wd_api(action="wbgetentities", ids="|".join(c), props=props, languages="fr|en") for c in chunks)
    ):
        ents = data.get("entities", {})
        out.update(ents if isinstance(ents, dict) else {e["id"]: e for e in ents})
    return out


def wd_label(entity: dict, qid: str = "") -> str:
    """Libelle fr, sinon en, sinon le Q-id (comme le service de libelles de SPARQL)."""
    labels = entity.get("labels") or {}
    for lang in ("fr", "en"):
        if lang in labels:
            return labels[lang]["value"]
    return qid or entity.get("id", "")


def wd_claims(entity: dict, prop: str) -> list[str]:
    """Valeurs (Q-id ou texte) des declarations `prop` non obsoletes."""
    out = []
    for c in (entity.get("claims") or {}).get(prop, []):
        if c.get("rank") == "deprecated":
            continue
        v = (c.get("mainsnak") or {}).get("datavalue", {}).get("value")
        if isinstance(v, dict):
            v = v.get("id") or v.get("time")
        if v:
            out.append(v)
    return out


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
