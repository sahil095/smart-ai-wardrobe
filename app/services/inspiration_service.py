"""Style inspiration: similar outfit photos, never shopping."""
from __future__ import annotations

import logging
import re
from datetime import datetime, timedelta
from urllib.parse import quote_plus

import httpx
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import settings
from app.models import InspirationCache, WardrobeItem

logger = logging.getLogger(__name__)

PEXELS_SEARCH = "https://api.pexels.com/v1/search"


def normalize_query(query: str) -> str:
    return " ".join((query or "").lower().split())[:180]


def style_query(query: str) -> str:
    """Pinterest search text. Always ends in 'outfit'."""
    key = normalize_query(query)
    if not key:
        return ""
    if not re.search(r"\boutfit\b", key):
        key = f"{key} outfit"
    return key[:180]


def display_label(query: str) -> str:
    """Header text: the search words without the trailing 'outfit'."""
    key = style_query(query)
    if key.endswith(" outfit"):
        key = key[: -len(" outfit")]
    return key or "this piece"


def query_for_item(item: WardrobeItem) -> str:
    """Color + garment type + outfit, so results are styled looks not product shots."""
    color = (item.primary_color or "").strip()
    kind = (item.subcategory or "").strip() or (item.category or "").strip()
    if not kind:
        kind = (item.name or "clothes").strip()
    parts = [p for p in (color, kind, "outfit") if p]
    return normalize_query(" ".join(parts))


def pinterest_url(query: str) -> str:
    q = quote_plus(style_query(query) or "outfit ideas")
    return f"https://www.pinterest.com/search/pins/?q={q}"


def google_images_url(query: str) -> str:
    q = quote_plus(style_query(query) or "outfit ideas")
    return f"https://www.google.com/search?tbm=isch&q={q}"


def _photo(raw: dict) -> dict | None:
    src = (raw.get("src") or {}).get("medium") or (raw.get("src") or {}).get("large")
    if not src:
        return None
    return {
        "image_url": src,
        "alt": (raw.get("alt") or "Outfit inspiration")[:180],
        "photographer": raw.get("photographer") or "",
        "photographer_url": raw.get("photographer_url") or "",
        "source_url": raw.get("url") or "https://www.pexels.com",
    }


async def _fetch_pexels(query: str) -> list[dict]:
    if not settings.pexels_enabled:
        return []
    async with httpx.AsyncClient(timeout=15) as client:
        resp = await client.get(
            PEXELS_SEARCH,
            params={"query": query, "per_page": 6, "orientation": "portrait"},
            headers={"Authorization": settings.pexels_api_key},
        )
        resp.raise_for_status()
        data = resp.json()
    photos = []
    for raw in data.get("photos") or []:
        photo = _photo(raw)
        if photo:
            photos.append(photo)
    return photos[:6]


async def search(db: Session, query: str, commit: bool = True) -> dict:
    """Build the same outfit search for Pinterest and Google Images.

    No image API is called. Both sites open in the browser with this query.
    """
    key = style_query(query)
    search_text = key or "outfit ideas"
    return {
        "query": key,
        "photos": [],
        "pinterest_url": pinterest_url(search_text),
        "google_images_url": google_images_url(search_text),
        "cached": False,
        "note": None if key else "Add a color or garment type to search.",
    }
