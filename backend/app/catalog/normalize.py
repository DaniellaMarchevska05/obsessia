"""Conservative normalization and identity resolution, without inferred facts."""

import html
import math
import re
import unicodedata
from urllib.parse import urlparse

from app.domain import Source, Title


def key(value: str) -> str:
    return " ".join(re.findall(r"\w+", unicodedata.normalize("NFKC", value).casefold()))


def clean(value) -> str:
    return html.unescape(re.sub(r"<[^>]*>", "", str(value or ""))).strip()


def safe_url(value) -> str | None:
    if not isinstance(value, str):
        return None
    parsed = urlparse(value)
    return (
        value
        if parsed.scheme in {"https", "http"} and parsed.hostname and not parsed.username
        else None
    )


def number(value, lower=0, upper=10):
    try:
        parsed = float(value)
        return parsed if math.isfinite(parsed) and lower <= parsed <= upper else None
    except (ValueError, TypeError):
        return None


def names(records, field):
    if records is None:
        return []
    if not isinstance(records, list):
        raise ValueError("Invalid provider name collection")
    if field in {"genre", "category"} and any(
        not isinstance(row, dict) or not isinstance(row.get(field), str) or not row[field].strip()
        for row in records
    ):
        # Dropping malformed classification data could turn restricted content
        # into unknown and expose it when only unknown ratings are allowed.
        raise ValueError("Invalid provider classification")
    return list(
        dict.fromkeys(
            clean(x[field]) for x in records or [] if isinstance(x, dict) and x.get(field)
        )
    )


def from_mu(record: dict) -> Title:
    sid = str(record["series_id"])
    if not sid.isdecimal() or int(sid) <= 0 or not clean(record.get("title")):
        raise ValueError("Invalid MangaUpdates identity")
    genres = names(record.get("genres"), "genre")
    tropes = names(record.get("categories"), "category")
    tags = {key(t) for t in genres + tropes}
    # MU has no authoritative safe rating. BL/Yaoi/Shounen Ai are not ratings.
    # An explicit upstream Adult tag must never be treated as merely unrated.
    # The conservative restricted bucket does not infer a rating from BL or Ecchi.
    content = (
        "explicit" if tags & {"hentai", "adult"} else "erotica" if "smut" in tags else "unknown"
    )
    image = record.get("image") or {}
    cover = image.get("url", {}) if isinstance(image, dict) else {}
    cover = cover.get("original") or cover.get("thumb") if isinstance(cover, dict) else cover
    year = str(record.get("year") or "")
    votes = number(record.get("rating_votes"), 0, 10**12)
    return Title(
        id=f"mu:{sid}",
        title=clean(record["title"]),
        alternative_titles=names(record.get("associated"), "title"),
        description=clean(record.get("description")),
        cover_url=safe_url(cover),
        kind=clean(record.get("type")) or "Unknown",
        year=int(year) if re.fullmatch(r"\d{4}", year) else None,
        genres=genres,
        tropes=tropes,
        content_rating=content,
        rating=number(record.get("bayesian_rating")),
        rating_votes=int(votes) if votes is not None else None,
        status=clean(record.get("status")) or None,
        sources=[
            Source(
                provider="MangaUpdates",
                id=sid,
                url=safe_url(record.get("url")) or f"https://api.mangaupdates.com/v1/series/{sid}",
                attribution="Data provided by MangaUpdates.",
            )
        ],
    )


def from_mangadex(record: dict) -> Title:
    from uuid import UUID

    sid = str(UUID(record["id"]))
    attrs = record["attributes"]
    localized = attrs.get("title") or {}
    title = localized.get("en") or next(iter(localized.values()), "")
    if not title:
        raise ValueError("Missing MangaDex title")
    genre, tropes = [], []
    for tag in attrs.get("tags", []):
        a = tag.get("attributes", {})
        name = a.get("name", {}).get("en")
        if name:
            (genre if a.get("group") == "genre" else tropes).append(clean(name))
    cover = None
    for relation in record.get("relationships", []):
        filename = relation.get("attributes", {}).get("fileName", "")
        if relation.get("type") == "cover_art" and re.fullmatch(r"[\w.-]+", filename):
            cover = f"https://uploads.mangadex.org/covers/{sid}/{filename}.256.jpg"
    rating = attrs.get("contentRating", "unknown")
    rating = "explicit" if rating == "pornographic" else rating
    if rating not in {"safe", "suggestive", "erotica", "explicit"}:
        rating = "unknown"
    year = number(attrs.get("year"), 1000, 9999)
    return Title(
        id=f"md:{sid}",
        title=clean(title),
        alternative_titles=list(
            dict.fromkeys(clean(v) for a in attrs.get("altTitles", []) for v in a.values())
        ),
        description=clean(attrs.get("description", {}).get("en")),
        cover_url=cover,
        kind={"ja": "Manga", "ko": "Manhwa", "zh": "Manhua", "zh-hk": "Manhua"}.get(
            attrs.get("originalLanguage"), "Unknown"
        ),
        year=int(year) if year is not None else None,
        genres=genre,
        tropes=tropes,
        content_rating=rating,
        status=attrs.get("status"),
        sources=[
            Source(
                provider="MangaDex",
                id=sid,
                url=f"https://mangadex.org/title/{sid}",
                attribution="Metadata and cover provided by MangaDex; rights belong to their respective owners.",
            )
        ],
    )


def same_identity(a: Title, b: Title) -> bool:
    left = {(s.provider, s.id) for s in a.sources}
    right = {(s.provider, s.id) for s in b.sources}
    if a.id == b.id or left & right:
        return True
    # A provider assigns distinct IDs to adaptations/editions. Never alias-merge those.
    if {s.provider for s in a.sources} & {s.provider for s in b.sources}:
        return False
    aliases_a = {key(s) for s in [a.title, *a.alternative_titles] if len(key(s)) >= 5}
    aliases_b = {key(s) for s in [b.title, *b.alternative_titles] if len(key(s)) >= 5}
    return bool(
        a.year
        and a.year == b.year
        and a.kind == b.kind
        and a.kind != "Unknown"
        and len(aliases_a & aliases_b) >= 2
    )


def deduplicate(titles: list[Title]) -> list[Title]:
    output: list[Title] = []
    severity = {"safe": 0, "suggestive": 1, "unknown": 2, "erotica": 3, "explicit": 4}
    for title in titles:
        index = next(
            (i for i, existing in enumerate(output) if same_identity(existing, title)), None
        )
        if index is None:
            output.append(title.model_copy(deep=True))
            continue
        existing = output[index]
        source_map = {(s.provider, s.id): s for s in existing.sources + title.sources}
        existing.sources = list(source_map.values())
        existing.alternative_titles = list(
            dict.fromkeys(existing.alternative_titles + [title.title] + title.alternative_titles)
        )
        existing.genres = list(dict.fromkeys(existing.genres + title.genres))
        existing.tropes = list(dict.fromkeys(existing.tropes + title.tropes))
        existing.cover_url = existing.cover_url or title.cover_url
        existing.content_rating = max(
            [existing.content_rating, title.content_rating], key=severity.get
        )
    return output
