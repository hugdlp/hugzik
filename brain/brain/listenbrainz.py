"""ListenBrainz : validation du jeton, scrobbling, correspondance YouTube -> MusicBrainz (metadata lookup)."""
from __future__ import annotations

import asyncio
import logging

import httpx

from .db import pool

API = "https://api.listenbrainz.org/1"
log = logging.getLogger("brain.lb")
client = httpx.AsyncClient(timeout=10, headers={"user-agent": "hugzik-brain/0.1"})


async def validate(token: str) -> str | None:
    """Nom d'utilisateur ListenBrainz si le jeton est valide, sinon None."""
    r = await client.get(f"{API}/validate-token", headers={"authorization": f"Token {token}"})
    data = r.json() if r.status_code == 200 else {}
    return data.get("user_name") if data.get("valid") else None


def _metadata(track: dict) -> dict:
    info = {
        "media_player": "hugzik",
        "submission_client": "hugzik",
        "music_service": "youtube.com",
        "origin_url": f"https://music.youtube.com/watch?v={track['id']}",
    }
    if track.get("duration"):
        info["duration_ms"] = int(track["duration"]) * 1000
    if track.get("recording_mbid"):
        info["recording_mbid"] = str(track["recording_mbid"])
    meta = {"artist_name": track.get("artist") or "", "track_name": track["title"], "additional_info": info}
    if track.get("album"):
        meta["release_name"] = track["album"]
    return meta


async def _submit(token: str, listen_type: str, payload: list[dict]) -> bool:
    try:
        r = await client.post(
            f"{API}/submit-listens",
            headers={"authorization": f"Token {token}"},
            json={"listen_type": listen_type, "payload": payload},
        )
        if r.status_code != 200:
            log.warning("submit %s -> %s %s", listen_type, r.status_code, r.text[:200])
        return r.status_code == 200
    except httpx.HTTPError as e:
        log.warning("submit %s : %s", listen_type, e)
        return False


async def playing_now(token: str, track: dict) -> None:
    await _submit(token, "playing_now", [{"track_metadata": _metadata(track)}])


async def submit_listen(token: str, listen_id: int, track: dict, listened_at: int) -> None:
    if await _submit(token, "single", [{"listened_at": listened_at, "track_metadata": _metadata(track)}]):
        async with pool.connection() as conn:
            await conn.execute("UPDATE listens SET lb_submitted = true WHERE id = %s", (listen_id,))


def counts_as_listen(played_ms: int, duration_s: int) -> bool:
    """Regle ListenBrainz / Last.fm : la moitie du titre ou 4 minutes."""
    if duration_s <= 30:
        return played_ms >= duration_s * 1000 * 0.9
    return played_ms >= min(240_000, duration_s * 1000 / 2)


async def mapping_worker() -> None:
    """Relie en tache de fond chaque titre a son enregistrement MusicBrainz (1 requete / seconde)."""
    while True:
        try:
            async with pool.connection() as conn:
                row = await (
                    await conn.execute(
                        "SELECT id, title, artist, album FROM tracks WHERE mapped_at IS NULL ORDER BY updated_at LIMIT 1"
                    )
                ).fetchone()
            if not row:
                await asyncio.sleep(30)
                continue
            # le lookup demande un jeton : celui de n'importe quel pote relie a ListenBrainz
            async with pool.connection() as conn:
                tok = await (await conn.execute("SELECT lb_token FROM users WHERE lb_token IS NOT NULL LIMIT 1")).fetchone()
            if not tok:
                await asyncio.sleep(300)
                continue
            params = {"artist_name": row["artist"], "recording_name": row["title"]}
            if row["album"]:
                params["release_name"] = row["album"]
            r = await client.get(
                f"{API}/metadata/lookup/", params=params, headers={"authorization": f"Token {tok['lb_token']}"}
            )
            if r.status_code != 200:  # quota, panne, jeton : on reessaiera, sans marquer le titre
                log.warning("lookup %s -> %s", row["id"], r.status_code)
                await asyncio.sleep(60)
                continue
            data = r.json() or {}
            async with pool.connection() as conn:
                await conn.execute(
                    "UPDATE tracks SET recording_mbid = %s, artist_mbids = %s, mapped_at = now() WHERE id = %s",
                    (data.get("recording_mbid"), data.get("artist_mbids"), row["id"]),
                )
            await asyncio.sleep(1)
        except asyncio.CancelledError:
            raise
        except Exception as e:  # le worker ne doit jamais mourir
            log.warning("mapping : %s", e)
            await asyncio.sleep(10)


# ---------- envoi de l'historique (import Spotify, ecoutes faites avant de relier ListenBrainz) ----------

_pushing: set[int] = set()


async def push_history(user_id: int, token: str) -> None:
    """Envoie a ListenBrainz les ecoutes pas encore transmises, par paquets (listen_type « import »)."""
    if user_id in _pushing:
        return
    _pushing.add(user_id)
    sent = 0
    try:
        while True:
            async with pool.connection() as conn:
                rows = await (
                    await conn.execute(
                        """SELECT id, title, artist, album, started_at, spotify_uri, track_id FROM listens
                           WHERE user_id = %s AND NOT lb_submitted AND (
                             (source = 'spotify' AND played_ms >= 30000)
                             OR (source = 'hugzik' AND played_ms >= LEAST(240000, COALESCE(duration_ms, 60000) / 2)))
                           ORDER BY started_at LIMIT 500""",
                        (user_id,),
                    )
                ).fetchall()
            if not rows:
                break
            payload = []
            for r in rows:
                info = {"submission_client": "hugzik"}
                if r["spotify_uri"]:
                    info |= {"music_service": "spotify.com",
                             "spotify_id": "https://open.spotify.com/track/" + r["spotify_uri"].rsplit(":", 1)[-1]}
                elif r["track_id"]:
                    info |= {"music_service": "youtube.com", "origin_url": f"https://music.youtube.com/watch?v={r['track_id']}"}
                meta = {"artist_name": r["artist"], "track_name": r["title"], "additional_info": info}
                if r["album"]:
                    meta["release_name"] = r["album"]
                payload.append({"listened_at": int(r["started_at"].timestamp()), "track_metadata": meta})
            resp = await client.post(
                f"{API}/submit-listens", headers={"authorization": f"Token {token}"},
                json={"listen_type": "import", "payload": payload}, timeout=60,
            )
            if resp.status_code == 429:
                await asyncio.sleep(int(resp.headers.get("x-ratelimit-reset-in", "10")) + 1)
                continue
            if resp.status_code != 200:
                log.warning("import LB -> %s %s", resp.status_code, resp.text[:200])
                break
            async with pool.connection() as conn:
                await conn.execute("UPDATE listens SET lb_submitted = true WHERE id = ANY(%s)", ([r["id"] for r in rows],))
            sent += len(rows)
            if resp.headers.get("x-ratelimit-remaining") == "0":
                await asyncio.sleep(int(resp.headers.get("x-ratelimit-reset-in", "10")) + 1)
    except Exception as e:  # tache de fond : on journalise, on reprendra au prochain declenchement
        log.warning("import LB : %s", e)
    finally:
        _pushing.discard(user_id)
        log.info("import LB utilisateur %s : %s ecoutes envoyees", user_id, sent)
