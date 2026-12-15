"""Provider-independent data contracts. Catalog facts always retain their sources."""

from typing import Annotated, Literal

from pydantic import BaseModel, Field


class Source(BaseModel):
    provider: str
    id: str
    url: str
    attribution: str


class Title(BaseModel):
    id: str
    title: str
    alternative_titles: list[str] = Field(default_factory=list)
    description: str = ""
    cover_url: str | None = None
    kind: str = "Manga"
    year: int | None = None
    genres: list[str] = Field(default_factory=list)
    tropes: list[str] = Field(default_factory=list)
    content_rating: Literal["safe", "suggestive", "erotica", "explicit", "unknown"] = "unknown"
    rating: float | None = None
    rating_votes: int | None = None
    status: str | None = None
    sources: list[Source] = Field(default_factory=list)


PreferenceTerm = Annotated[str, Field(max_length=200)]


class TasteProfile(BaseModel):
    preferred_genres: list[PreferenceTerm] = Field(default_factory=list, max_length=50)
    preferred_tropes: list[PreferenceTerm] = Field(default_factory=list, max_length=50)
    disliked_tropes: list[PreferenceTerm] = Field(default_factory=list, max_length=50)
    preferred_settings: list[PreferenceTerm] = Field(default_factory=list, max_length=50)
    preferred_archetypes: list[PreferenceTerm] = Field(default_factory=list, max_length=50)
    dealbreakers: list[PreferenceTerm] = Field(default_factory=list, max_length=50)
    allow_adult: bool = False
    allow_unknown: bool = False
    spoiler_safe: bool = True
    novelty_weight: float = Field(default=0.25, ge=0, le=1)


class CatalogResult(BaseModel):
    items: list[Title] = Field(default_factory=list)
    warnings: list[str] = Field(default_factory=list)
    sources: list[str] = Field(default_factory=list)
    has_more: bool = False
    next_cursor: str | None = None


class Recommendation(BaseModel):
    title: Title
    score: float
    reasons: list[str] = Field(default_factory=list)
    signals: dict[str, float] = Field(default_factory=dict)
    cautions: list[str] = Field(default_factory=list)


class DiscoveryResult(BaseModel):
    message: str
    items: list[Recommendation] = Field(default_factory=list)
    warnings: list[str] = Field(default_factory=list)
    thread_id: str | None = None
    route: str = "conversation"
    evidence: list[str] = Field(default_factory=list)
    # Server-only compact intent, never serialized into the public HTTP response.
    memory: dict = Field(default_factory=dict, exclude=True)
