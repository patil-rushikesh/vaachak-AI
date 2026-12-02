"""Atomic, rolling 24-hour admission budget shared by both drafting routes.

Call reserve inside the caller's critical section and commit before provider I/O.
Failed provider requests consume budget too: they may already have incurred cost.
"""

import os
from datetime import datetime, timedelta, timezone

from fastapi import HTTPException


def reserve(conn, user_id: int, request_id: str) -> None:
    now = datetime.now(timezone.utc)
    since = (now - timedelta(days=1)).isoformat()
    total = conn.execute(
        "SELECT count(*) FROM generation_usage WHERE created_at>?", (since,)
    ).fetchone()[0]
    mine = conn.execute(
        "SELECT count(*) FROM generation_usage WHERE created_at>? AND user_id=?",
        (since, user_id),
    ).fetchone()[0]
    if total >= int(os.getenv("VAACHAK_GENERATION_DAILY_JOBS", "50")) or mine >= 10:
        raise HTTPException(
            429,
            "The draft-generation budget is reached. Existing practice and manual authoring are still available.",
            headers={"Retry-After": "3600"},
        )
    conn.execute(
        "INSERT INTO generation_usage(id,user_id,created_at) VALUES(?,?,?)",
        (request_id, user_id, now.isoformat()),
    )
