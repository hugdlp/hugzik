"""hugzik-brain : comptes des potes, titres likes, ecoutes (dont l'historique Spotify), ListenBrainz.

Servi sous https://hugzik.skaterider.ovh/brain/* (Traefik), a cote du streamer musike qui tourne sur le Pi.
"""
from __future__ import annotations

import asyncio
import hashlib
import io
import json
import os
import secrets
import zipfile
from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Literal

import httpx
from fastapi import APIRouter, BackgroundTasks, Depends, FastAPI, Header, HTTPException, Request, UploadFile
from fastapi.responses import HTMLResponse, JSONResponse, Response
from pydantic import BaseModel, Field

from . import discover, explore, friends, genremap, home, mixes, sound
from . import listenbrainz as lb
from .db import migrate, pool

ADMIN_TOKEN = os.environ.get("BRAIN_ADMIN_TOKEN", "")
SOUND_TOKEN = os.environ.get("BRAIN_SOUND_TOKEN", "")
PUBLIC_URL = os.environ.get("BRAIN_PUBLIC_URL", "https://hugzik.skaterider.ovh")


@asynccontextmanager
async def lifespan(_: FastAPI):
    await pool.open()
    await migrate()
    worker = asyncio.create_task(lb.mapping_worker())
    warm = asyncio.create_task(explore.warm())
    gmap = asyncio.create_task(genremap.warm())
    yield
    worker.cancel()
    warm.cancel()
    gmap.cancel()
    await pool.close()


app = FastAPI(title="hugzik-brain", lifespan=lifespan, docs_url="/brain/docs", openapi_url="/brain/openapi.json")


@app.exception_handler(httpx.HTTPError)
async def source_down(_: Request, e: httpx.HTTPError) -> JSONResponse:
    # MusicBrainz / Wikidata / ListenBrainz en panne ou sature : erreur claire plutot qu'un 500
    return JSONResponse({"detail": "source musicale indisponible, réessaie dans un moment"}, status_code=503)
api = APIRouter(prefix="/brain")


# ---------- modeles ----------

class Track(BaseModel):
    """Meme forme que le Track de musike (server/src/types.ts)."""
    id: str = Field(min_length=1, max_length=64)
    title: str
    artist: str = ""
    album: str | None = None
    artistId: str | None = None
    duration: int = 0
    art: str | None = None
    thumb: str | None = None


class ListenIn(BaseModel):
    track: Track
    started_at: datetime
    played_ms: int = Field(ge=0)
    outcome: Literal["complete", "skip"]


class TasteArtist(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    artistId: str | None = None
    thumb: str | None = None


class TasteIn(BaseModel):
    artists: list[TasteArtist] = Field(max_length=200)


class LbTokenIn(BaseModel):
    token: str


class NewUserIn(BaseModel):
    name: str = Field(min_length=1, max_length=40)


# ---------- auth : un jeton par pote, cree par l'admin ----------

def _hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


async def current_user(authorization: str = Header(default="")) -> dict:
    token = authorization.removeprefix("Bearer ").strip()
    if not token:
        raise HTTPException(401, "jeton manquant")
    async with pool.connection() as conn:
        user = await (
            await conn.execute("SELECT id, name, lb_token, lb_user FROM users WHERE token_hash = %s", (_hash(token),))
        ).fetchone()
    if not user:
        raise HTTPException(401, "jeton invalide")
    return user


def _admin(x_admin_token: str = Header(default="")) -> None:
    if not ADMIN_TOKEN or not secrets.compare_digest(x_admin_token, ADMIN_TOKEN):
        raise HTTPException(403, "admin seulement")


@api.post("/admin/users", dependencies=[Depends(_admin)])
async def create_user(body: NewUserIn) -> dict:
    token = secrets.token_urlsafe(24)
    async with pool.connection() as conn:
        try:
            await conn.execute("INSERT INTO users (name, token_hash) VALUES (%s, %s)", (body.name, _hash(token)))
        except Exception:
            raise HTTPException(409, "ce nom existe deja")
    return {"name": body.name, "token": token, "link": f"hugzik://connexion?token={token}", "invite": f"{PUBLIC_URL}/brain/invite#token={token}"}


@api.post("/admin/users/{name}/token", dependencies=[Depends(_admin)])
async def reset_token(name: str) -> dict:
    """Nouveau jeton (telephone perdu, lien fuite...) : l'ancien ne marche plus."""
    token = secrets.token_urlsafe(24)
    async with pool.connection() as conn:
        cur = await conn.execute("UPDATE users SET token_hash = %s WHERE name = %s", (_hash(token), name))
        if cur.rowcount == 0:
            raise HTTPException(404, "inconnu")
    return {"name": name, "token": token, "link": f"hugzik://connexion?token={token}", "invite": f"{PUBLIC_URL}/brain/invite#token={token}"}


@api.get("/admin/users", dependencies=[Depends(_admin)])
async def list_users() -> list[dict]:
    async with pool.connection() as conn:
        return await (
            await conn.execute(
                """SELECT u.name, u.lb_user, u.created_at,
                          (SELECT count(*) FROM likes l WHERE l.user_id = u.id) AS likes,
                          (SELECT count(*) FROM listens e WHERE e.user_id = u.id) AS listens
                   FROM users u ORDER BY u.id"""
            )
        ).fetchall()


@api.get("/health")
async def health() -> dict:
    return {"ok": True}


# ---------- profil + ListenBrainz ----------

@api.get("/me")
async def me(user: dict = Depends(current_user)) -> dict:
    return {"name": user["name"], "listenbrainz": user["lb_user"]}


@api.put("/me/listenbrainz")
async def set_listenbrainz(body: LbTokenIn, tasks: BackgroundTasks, user: dict = Depends(current_user)) -> dict:
    lb_user = await lb.validate(body.token.strip())
    if not lb_user:
        raise HTTPException(400, "jeton ListenBrainz refuse")
    async with pool.connection() as conn:
        await conn.execute("UPDATE users SET lb_token = %s, lb_user = %s WHERE id = %s", (body.token.strip(), lb_user, user["id"]))
        await conn.execute("DELETE FROM for_you_cache WHERE user_id = %s", (user["id"],))
    # l'historique (Spotify, ecoutes d'avant) part sur ListenBrainz : c'est ce qui lance ses recos
    tasks.add_task(lb.push_history, user["id"], body.token.strip())
    # prepare « Pour toi » tout de suite (la premiere construction cherche une centaine de titres sur le Pi)
    tasks.add_task(discover.for_you, {**user, "lb_token": body.token.strip(), "lb_user": lb_user}, True)
    return {"listenbrainz": lb_user}


@api.delete("/me/listenbrainz")
async def unset_listenbrainz(user: dict = Depends(current_user)) -> dict:
    async with pool.connection() as conn:
        await conn.execute("UPDATE users SET lb_token = NULL, lb_user = NULL WHERE id = %s", (user["id"],))
    return {"listenbrainz": None}


# ---------- titres ----------

TRACK_COLS = "t.id, t.title, t.artist, t.album, t.artist_id AS \"artistId\", t.duration, t.art, t.thumb"


async def upsert_track(conn, t: Track) -> None:
    await conn.execute(
        """INSERT INTO tracks (id, title, artist, album, artist_id, duration, art, thumb)
           VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
           ON CONFLICT (id) DO UPDATE SET title = EXCLUDED.title, artist = EXCLUDED.artist,
             album = COALESCE(EXCLUDED.album, tracks.album), artist_id = COALESCE(EXCLUDED.artist_id, tracks.artist_id),
             duration = GREATEST(EXCLUDED.duration, tracks.duration), art = COALESCE(EXCLUDED.art, tracks.art),
             thumb = COALESCE(EXCLUDED.thumb, tracks.thumb), updated_at = now()""",
        (t.id, t.title, t.artist, t.album, t.artistId, t.duration, t.art, t.thumb),
    )


def _with_kind(rows: list[dict]) -> list[dict]:
    for r in rows:
        r["kind"] = "song"
        r["art"] = r.get("art") or ""
        r["thumb"] = r.get("thumb") or ""
    return rows


# ---------- likes ----------

@api.get("/likes")
async def likes(limit: int = 200, offset: int = 0, user: dict = Depends(current_user)) -> dict:
    async with pool.connection() as conn:
        rows = await (
            await conn.execute(
                f"""SELECT {TRACK_COLS}, l.created_at AS "likedAt" FROM likes l JOIN tracks t ON t.id = l.track_id
                    WHERE l.user_id = %s ORDER BY l.created_at DESC LIMIT %s OFFSET %s""",
                (user["id"], min(limit, 500), offset),
            )
        ).fetchall()
        total = (await (await conn.execute("SELECT count(*) AS n FROM likes WHERE user_id = %s", (user["id"],))).fetchone())["n"]
    return {"tracks": _with_kind(rows), "total": total}


@api.get("/likes/ids")
async def like_ids(user: dict = Depends(current_user)) -> dict:
    async with pool.connection() as conn:
        rows = await (await conn.execute("SELECT track_id FROM likes WHERE user_id = %s", (user["id"],))).fetchall()
    return {"ids": [r["track_id"] for r in rows]}


@api.put("/likes/{track_id}")
async def like(track_id: str, track: Track, user: dict = Depends(current_user)) -> dict:
    if track.id != track_id:
        raise HTTPException(400, "id incoherent")
    async with pool.connection() as conn:
        await upsert_track(conn, track)
        await conn.execute(
            "INSERT INTO likes (user_id, track_id) VALUES (%s, %s) ON CONFLICT DO NOTHING", (user["id"], track_id)
        )
    return {"liked": True}


@api.delete("/likes/{track_id}")
async def unlike(track_id: str, user: dict = Depends(current_user)) -> dict:
    async with pool.connection() as conn:
        await conn.execute("DELETE FROM likes WHERE user_id = %s AND track_id = %s", (user["id"], track_id))
    return {"liked": False}


# ---------- ecoutes ----------

@api.post("/now-playing")
async def now_playing(track: Track, tasks: BackgroundTasks, user: dict = Depends(current_user)) -> dict:
    async with pool.connection() as conn:
        await upsert_track(conn, track)
    if user["lb_token"]:
        tasks.add_task(lb.playing_now, user["lb_token"], track.model_dump())
    return {"ok": True}


@api.post("/listens")
async def add_listen(body: ListenIn, tasks: BackgroundTasks, user: dict = Depends(current_user)) -> dict:
    t = body.track
    async with pool.connection() as conn:
        await upsert_track(conn, t)
        row = await (
            await conn.execute(
                """INSERT INTO listens (user_id, track_id, title, artist, album, started_at, played_ms, duration_ms, outcome, source)
                   VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, 'hugzik') RETURNING id""",
                (user["id"], t.id, t.title, t.artist, t.album, body.started_at, body.played_ms,
                 t.duration * 1000 or None, body.outcome),
            )
        ).fetchone()
        mbid = (await (await conn.execute("SELECT recording_mbid FROM tracks WHERE id = %s", (t.id,))).fetchone())["recording_mbid"]
    scrobbled = bool(user["lb_token"]) and lb.counts_as_listen(body.played_ms, t.duration)
    if scrobbled:
        meta = t.model_dump() | {"recording_mbid": mbid}
        tasks.add_task(lb.submit_listen, user["lb_token"], row["id"], meta, int(body.started_at.timestamp()))
    return {"id": row["id"], "scrobbled": scrobbled}


@api.get("/recent")
async def recent(limit: int = 50, user: dict = Depends(current_user)) -> dict:
    """Derniers titres ecoutes dans hugzik, sans doublons (comme « Ecoutes recemment » de Spotify)."""
    async with pool.connection() as conn:
        rows = await (
            await conn.execute(
                f"""SELECT {TRACK_COLS}, r.last AS "playedAt" FROM (
                      SELECT track_id, max(started_at) AS last FROM listens
                      WHERE user_id = %s AND source = 'hugzik' AND track_id IS NOT NULL GROUP BY track_id
                    ) r JOIN tracks t ON t.id = r.track_id ORDER BY r.last DESC LIMIT %s""",
                (user["id"], min(limit, 200)),
            )
        ).fetchall()
    return {"tracks": _with_kind(rows)}


# ---------- import de l'historique Spotify (donnees etendues, Streaming_History_Audio_*.json) ----------

def _spotify_entries(name: str, data: bytes) -> list[dict]:
    if name.lower().endswith(".zip"):
        out: list[dict] = []
        with zipfile.ZipFile(io.BytesIO(data)) as z:
            for n in z.namelist():
                base = n.rsplit("/", 1)[-1]
                if base.startswith("Streaming_History_Audio") and base.endswith(".json"):
                    out += json.loads(z.read(n))
        return out
    return json.loads(data)


@api.post("/import/spotify")
async def import_spotify(files: list[UploadFile], tasks: BackgroundTasks, user: dict = Depends(current_user)) -> dict:
    entries: list[dict] = []
    for f in files:
        try:
            entries += _spotify_entries(f.filename or "", await f.read())
        except (ValueError, zipfile.BadZipFile):
            raise HTTPException(400, f"{f.filename} : ni JSON ni zip Spotify")
    rows = []
    for e in entries:
        title = e.get("master_metadata_track_name")
        if not title or not e.get("ts"):  # podcasts, livres audio
            continue
        ms = int(e.get("ms_played") or 0)
        end = datetime.fromisoformat(e["ts"].replace("Z", "+00:00"))
        skipped = bool(e.get("skipped")) or ms < 30_000
        rows.append((
            user["id"], title, e.get("master_metadata_album_artist_name") or "", e.get("master_metadata_album_album_name"),
            end - timedelta(milliseconds=ms), ms, "skip" if skipped else "complete", e.get("spotify_track_uri"),
        ))
    async with pool.connection() as conn:
        before = (await (await conn.execute("SELECT count(*) AS n FROM listens WHERE user_id = %s AND source = 'spotify'", (user["id"],))).fetchone())["n"]
        async with conn.cursor() as cur:
            await cur.executemany(
                """INSERT INTO listens (user_id, title, artist, album, started_at, played_ms, outcome, source, spotify_uri)
                   VALUES (%s, %s, %s, %s, %s, %s, %s, 'spotify', %s)
                   ON CONFLICT (user_id, spotify_uri, started_at) WHERE source = 'spotify' DO NOTHING""",
                rows,
            )
        after = (await (await conn.execute("SELECT count(*) AS n FROM listens WHERE user_id = %s AND source = 'spotify'", (user["id"],))).fetchone())["n"]
    if user["lb_token"]:
        tasks.add_task(lb.push_history, user["id"], user["lb_token"])
    return {"read": len(entries), "music": len(rows), "added": after - before, "total": after,
            "listenbrainz": bool(user["lb_token"])}


# ---------- brique 2 : decouverte ----------

@api.get("/for-you")
async def for_you(refresh: bool = False, user: dict = Depends(current_user)) -> dict:
    return await discover.for_you(user, refresh)


@api.get("/radio/mix")
async def radio_mix(prompt: str, mode: str = "medium", user: dict = Depends(current_user)) -> dict:
    """La radio d'un artiste ou d'un genre comme un mix a ouvrir : {status, tracks}, gardee 6 h."""
    if mode not in ("easy", "medium", "hard"):
        raise HTTPException(400, "mode : easy, medium ou hard")
    return await home.radio_mix(user, prompt.strip()[:300], mode)


@api.get("/radio")
async def radio(prompt: str, mode: str = "medium", user: dict = Depends(current_user)) -> dict:
    if not user["lb_token"]:
        raise HTTPException(400, "relie ListenBrainz dans les reglages pour la radio")
    # reponse des que les premiers titres sont trouves (RADIO_BUDGET), les autres se cherchent en fond
    # Connu / Melange / Inconnu par rapport a tes ecoutes et tes artistes choisis (home.radio_for)
    return {"tracks": await home.radio_for(user, prompt[:300], mode, discover.RADIO_BUDGET)}


@api.get("/similar-artists")
async def similar_artists(name: str, user: dict = Depends(current_user)) -> dict:
    return {"artists": await discover.similar_artists(name[:200])}


# ---------- brique 3 : genres, albums, notes ----------

def _mbid(value: str) -> str:
    if not explore.UUID.match(value):
        raise HTTPException(400, "identifiant MusicBrainz invalide")
    return value


class RatingIn(BaseModel):
    rating: int | None = Field(default=None, ge=1, le=10)  # demi-etoiles, None = retirer


@api.get("/genres")
async def genres(user: dict = Depends(current_user)) -> dict:
    index, mine = await asyncio.gather(explore.genre_index(), explore.my_genres(user["id"]))
    return {"genres": index, "mine": mine}


@api.get("/genres/search")
async def genres_search(q: str, user: dict = Depends(current_user)) -> dict:
    """Genres par nom ou autre nom (« DnB », « J-Funk », « シティ・ポップ »...)."""
    return {"genres": await explore.genre_search(q[:80])}


@api.get("/explore/map")
async def genre_map(request: Request, v: str = "", user: dict = Depends(current_user)) -> Response:
    """Carte des genres entiere (~2 200 points), compressee ; `v` = version deja gardee par l'app -> {same: true}."""
    m = await genremap.served()
    if v == m["version"]:
        return JSONResponse({"same": True, "version": v})
    if "gzip" in request.headers.get("accept-encoding", ""):
        return Response(m["gz"], media_type="application/json", headers={"content-encoding": "gzip"})
    return Response(m["raw"], media_type="application/json")


@api.get("/explore/map/me")
async def genre_map_me(user: dict = Depends(current_user)) -> dict:
    """Genres sortis du brouillard pour toi."""
    return {"explored": await genremap.explored(user["id"])}


@api.post("/explore/map/visit/{mbid}")
async def genre_map_visit(mbid: str, user: dict = Depends(current_user)) -> dict:
    await genremap.visit(user["id"], _mbid(mbid))
    return {"ok": True}


@api.get("/genres/{mbid}")
async def genre(mbid: str, user: dict = Depends(current_user)) -> dict:
    """{status: ready | building, ...} : premiere ouverture, page partielle (building) si pas prete en 4 s ; redemander."""
    page = await explore.genre_page(_mbid(mbid))
    if not page:
        raise HTTPException(404, "genre inconnu")
    return page


@api.get("/albums/{mbid}")
async def album(mbid: str, user: dict = Depends(current_user)) -> dict:
    """{status: ready | building, ...} : building = terriers (`holes`) encore en construction ; redemander."""
    page = await explore.album_page(_mbid(mbid), user["id"])
    if not page:
        raise HTTPException(404, "album inconnu")
    return page


@api.get("/albums/{mbid}/youtube")
async def album_youtube(mbid: str, user: dict = Depends(current_user)) -> dict:
    return {"album": await explore.youtube_album(_mbid(mbid))}


@api.get("/albums/{mbid}/tracks")
async def album_tracks(mbid: str, user: dict = Depends(current_user)) -> dict:
    """Pas d'album YouTube Music : les titres de la liste MusicBrainz trouves un par un sur YouTube."""
    return {"tracks": await explore.album_tracks(_mbid(mbid))}


@api.put("/albums/{mbid}/rating")
async def rate(mbid: str, body: RatingIn, user: dict = Depends(current_user)) -> dict:
    try:
        return await explore.set_rating(user["id"], _mbid(mbid), body.rating)
    except Exception as e:
        if "foreign key" in str(e).lower():
            raise HTTPException(404, "ouvre la fiche de l'album avant de le noter")
        raise


@api.get("/charts")
async def charts(
    who: Literal["friends", "me"] = "friends",
    year: int | None = None,
    decade: int | None = None,
    genre: str | None = None,
    user: dict = Depends(current_user),
) -> dict:
    return {"albums": await explore.charts(user["id"], who, year, decade, genre)}


# ---------- brique 4 : mixes et daylist ----------

# ---------- accueil facon Spotify : gouts, Daily Mix, mix par artiste et par genre ----------

@api.get("/taste")
async def get_taste(user: dict = Depends(current_user)) -> dict:
    return {"artists": await home.taste(user["id"]), "min": home.TASTE_MIN}


@api.put("/taste")
async def put_taste(body: TasteIn, user: dict = Depends(current_user)) -> dict:
    return {"artists": await home.set_taste(user["id"], [a.model_dump() for a in body.artists])}


@api.get("/taste/suggestions")
async def taste_suggestions(seed: str | None = None, exclude: str = "", user: dict = Depends(current_user)) -> dict:
    """Sans `seed` : des portes d'entree ; avec : les artistes qui lui ressemblent (a inserer apres sa bulle)."""
    return {"artists": await home.suggestions(seed, [n for n in exclude.split("|") if n])}


@api.get("/home")
async def get_home(user: dict = Depends(current_user)) -> dict:
    return await home.home(user)


@api.get("/home/mixes/{mix_id}")
async def get_home_mix(mix_id: str, user: dict = Depends(current_user)) -> dict:
    return await home.mix(user, mix_id)


@api.get("/mixes")
async def get_mixes(user: dict = Depends(current_user)) -> dict:
    """{status: ready | building | error, mixes?: [...]} : la premiere construction du jour se fait en tache de fond."""
    return await mixes.mixes(user)


@api.get("/daylist")
async def get_daylist(tz: str = "Europe/Paris", user: dict = Depends(current_user)) -> dict:
    return await mixes.daylist(user, tz[:64])


# ---------- brique 5 : le son ----------

def _sound_worker(x_sound_token: str = Header(default="")) -> None:
    if not SOUND_TOKEN or not secrets.compare_digest(x_sound_token, SOUND_TOKEN):
        raise HTTPException(403, "reserve au Pi")


class SoundItem(BaseModel):
    id: str = Field(min_length=1, max_length=64)
    vector: list[float] | None = Field(default=None, max_length=64)
    version: str = Field(default="?", max_length=40)
    error: str | None = Field(default=None, max_length=300)


class SoundBatch(BaseModel):
    items: list[SoundItem] = Field(max_length=100)


@api.get("/sound/todo", dependencies=[Depends(_sound_worker)])
async def sound_todo(limit: int = 10) -> dict:
    return {"ids": await sound.todo(min(limit, 50))}


@api.post("/sound/vectors", dependencies=[Depends(_sound_worker)])
async def sound_vectors(body: SoundBatch) -> dict:
    return {"stored": await sound.store([i.model_dump() for i in body.items])}


@api.get("/sound/stats")
async def sound_stats(user: dict = Depends(current_user)) -> dict:
    return await sound.stats()


@api.get("/sound/similar/{track_id}")
async def sound_similar(track_id: str, limit: int = 30, user: dict = Depends(current_user)) -> dict:
    """{status: ready, tracks} ou {status: pending} (le titre passe en tete de la file du Pi)."""
    return await sound.similar(track_id, min(limit, 60))


@api.get("/sound/path")
async def sound_path(start: str, end: str, steps: int = 12, user: dict = Depends(current_user)) -> dict:
    return await sound.path(start, end, max(3, min(steps, 30)))


# ---------- brique 6 : le fil des potes ----------

@api.get("/friends/feed")
async def friends_feed(user: dict = Depends(current_user)) -> dict:
    return await friends.feed(user["id"])


class QrIn(BaseModel):
    link: str = Field(max_length=600)


@api.post("/invite/qr")
async def invite_qr(body: QrIn) -> Response:
    """QR code du lien hugzik:// (envoye dans le corps : le jeton ne passe ni dans l'URL ni dans les journaux).
    Scanne avec l'appareil photo de l'iPhone, il ouvre l'app deja connectee."""
    if not body.link.startswith("hugzik://connexion?token="):
        raise HTTPException(400, "lien hugzik://connexion attendu")
    import segno

    buf = io.BytesIO()
    segno.make(body.link, error="m").save(buf, kind="svg", scale=8, border=2, dark="#0b0b0d", light="#ffffff")
    return Response(buf.getvalue(), media_type="image/svg+xml", headers={"cache-control": "no-store"})


@api.get("/invite", response_class=HTMLResponse)
async def invite_page() -> str:
    """Page d'invitation : le jeton est dans le #fragment (jamais envoye au serveur ni dans les journaux)."""
    return (Path(__file__).parent / "invite.html").read_text(encoding="utf-8")


@api.get("/import", response_class=HTMLResponse)
async def import_page() -> str:
    return (Path(__file__).parent / "import.html").read_text(encoding="utf-8")


app.include_router(api)
