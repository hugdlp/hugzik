"""Connexion Postgres et migrations SQL (fichiers migrations/NNN_*.sql, appliques une fois, dans l'ordre)."""
from __future__ import annotations

import os
from pathlib import Path

from psycopg.rows import dict_row
from psycopg_pool import AsyncConnectionPool

MIGRATIONS = Path(__file__).resolve().parent.parent / "migrations"

pool = AsyncConnectionPool(
    conninfo=os.environ.get("BRAIN_DATABASE_URL", "postgresql://hugzik@localhost/hugzik"),
    min_size=1,
    max_size=5,
    open=False,
    kwargs={"row_factory": dict_row},
)


async def migrate() -> None:
    async with pool.connection() as conn:
        await conn.execute(
            "CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz DEFAULT now())"
        )
        done = {r["name"] for r in await (await conn.execute("SELECT name FROM schema_migrations")).fetchall()}
        for f in sorted(MIGRATIONS.glob("*.sql")):
            if f.name in done:
                continue
            async with conn.transaction():
                await conn.execute(f.read_text(encoding="utf-8"))
                await conn.execute("INSERT INTO schema_migrations (name) VALUES (%s)", (f.name,))
