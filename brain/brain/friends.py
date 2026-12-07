"""Brique 6 : le fil des potes.

Tous les comptes du cerveau sont des potes (instance privee). On montre ce que les autres font, jamais soi-meme :
- « decouvertes » : un artiste ecoute en entier pour la premiere fois cette semaine (dans hugzik) ;
- « en boucle » : un titre ecoute en entier 3 fois ou plus en 7 jours ;
- « likes » recents et « albums notes » recemment.
"""
from __future__ import annotations

from . import musike
from .db import pool
from .sources import cover

_TRACK = 't.id, t.title, t.artist, t.album, t.artist_id AS "artistId", t.duration, t.art, t.thumb'


def _track(r: dict) -> dict:
    keys = ("id", "title", "artist", "album", "artistId", "duration", "art", "thumb")
    return musike.as_track({k: r[k] for k in keys})


async def feed(user_id: int) -> dict:
    async with pool.connection() as conn:
        discoveries = await (
            await conn.execute(
                f"""SELECT DISTINCT ON (l.user_id, lower(t.artist)) u.name AS who, l.started_at AS at, {_TRACK}
                    FROM listens l JOIN tracks t ON t.id = l.track_id JOIN users u ON u.id = l.user_id
                    WHERE l.user_id <> %s AND l.outcome = 'complete' AND l.started_at > now() - interval '7 days'
                      AND t.artist <> ''
                      AND NOT EXISTS (
                        SELECT 1 FROM listens p
                        WHERE p.user_id = l.user_id AND lower(p.artist) = lower(t.artist)
                          AND p.started_at < now() - interval '7 days')
                    ORDER BY l.user_id, lower(t.artist), l.started_at""",
                (user_id,),
            )
        ).fetchall()
        loops = await (
            await conn.execute(
                f"""SELECT u.name AS who, max(l.started_at) AS at, count(*) AS plays, {_TRACK}
                    FROM listens l JOIN tracks t ON t.id = l.track_id JOIN users u ON u.id = l.user_id
                    WHERE l.user_id <> %s AND l.outcome = 'complete' AND l.started_at > now() - interval '7 days'
                    GROUP BY u.name, t.id HAVING count(*) >= 3
                    ORDER BY count(*) DESC, max(l.started_at) DESC LIMIT 20""",
                (user_id,),
            )
        ).fetchall()
        likes = await (
            await conn.execute(
                f"""SELECT u.name AS who, k.created_at AS at, {_TRACK}
                    FROM likes k JOIN tracks t ON t.id = k.track_id JOIN users u ON u.id = k.user_id
                    WHERE k.user_id <> %s AND k.created_at > now() - interval '30 days'
                    ORDER BY k.created_at DESC LIMIT 40""",
                (user_id,),
            )
        ).fetchall()
        ratings = await (
            await conn.execute(
                """SELECT u.name AS who, r.created_at AS at, r.rating, a.mbid::text AS mbid, a.title, a.artist, a.year
                   FROM ratings r JOIN albums a ON a.mbid = r.album JOIN users u ON u.id = r.user_id
                   WHERE r.user_id <> %s AND r.created_at > now() - interval '60 days'
                   ORDER BY r.created_at DESC LIMIT 30""",
                (user_id,),
            )
        ).fetchall()
        friends = (await (await conn.execute("SELECT count(*) AS n FROM users WHERE id <> %s", (user_id,))).fetchone())["n"]

    discoveries.sort(key=lambda r: r["at"], reverse=True)
    return {
        "friends": friends,
        "discoveries": [{"who": r["who"], "at": r["at"], "track": _track(r)} for r in discoveries[:30]],
        "loops": [{"who": r["who"], "at": r["at"], "plays": r["plays"], "track": _track(r)} for r in loops],
        "likes": [{"who": r["who"], "at": r["at"], "track": _track(r)} for r in likes],
        "ratings": [
            {
                "who": r["who"],
                "at": r["at"],
                "rating": r["rating"],
                "album": {"mbid": r["mbid"], "title": r["title"], "artist": r["artist"], "year": r["year"],
                          "cover": cover(r["mbid"])},
            }
            for r in ratings
        ],
    }
