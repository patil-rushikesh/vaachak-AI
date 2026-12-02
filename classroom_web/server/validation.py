"""Shared input and legacy-data validation at application boundaries."""

from typing import Annotated
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from pydantic import StringConstraints

NonBlankText = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1)]


def progress_timezone(value: str) -> ZoneInfo:
    """Old invalid preferences must not make learning evidence unreadable."""
    try:
        return ZoneInfo(value)
    except (ZoneInfoNotFoundError, ValueError):
        return ZoneInfo("UTC")
