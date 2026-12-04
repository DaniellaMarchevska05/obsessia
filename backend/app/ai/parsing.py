"""Bounded lexical parsing; optional model output never changes safety controls."""

import re
from typing import Literal

from app.catalog.normalize import key
from app.domain import TasteProfile
from pydantic import BaseModel, ConfigDict, Field

GENRES = (
    "Action",
    "Adventure",
    "Comedy",
    "Drama",
    "Fantasy",
    "Historical",
    "Horror",
    "Josei",
    "Mystery",
    "Psychological",
    "Romance",
    "School Life",
    "Sci-fi",
    "Seinen",
    "Shoujo",
    "Shounen",
    "Slice of Life",
    "Sports",
    "Supernatural",
    "Tragedy",
    "Yaoi",
    "Shounen Ai",
    "Yuri",
)
TROPES = (
    "Slow Burn",
    "Enemies to Lovers",
    "Friends to Lovers",
    "Childhood Friends",
    "Found Family",
    "Reincarnation",
    "Time Travel",
    "Revenge",
    "Love Triangle",
    "Violence",
    "Cheating",
    "Royalty",
    "Office Workers",
    "School Life",
    "Strong Female Lead",
    "Possessive Lover",
    "Sexual Assault",
    "Rape",
    "Non-consensual Sex",
    "Dubious Consent",
    "Incest",
    "Abuse",
    "Gore",
    "Bullying",
    "NTR",
)

NEGATIVE_ALIASES = {
    "bl": ["Yaoi", "Shounen Ai", "Boys Love", "BL"],
    "boys love": ["Yaoi", "Shounen Ai", "Boys Love", "BL"],
    "sexual assault": ["Sexual Assault", "Rape", "Non-consensual Sex"],
    "non con": ["Sexual Assault", "Rape", "Non-consensual Sex"],
    "noncon": ["Sexual Assault", "Rape", "Non-consensual Sex"],
    "cheating": ["Cheating", "NTR", "Infidelity"],
    "infidelity": ["Cheating", "NTR", "Infidelity"],
}
FOLLOWUP = re.compile(r"^(more|another|similar|those|these|same|but|without|also)\b", re.I)
NEGATION = re.compile(
    r"\b(?:(?:do\s+not|don['’]t)\s+(?:want|include)|no|not|without|avoid|exclude|dislike|hate)\s+"
    r"(.+?)(?=\s+\b(?:but|with|recommend|suggest|instead)\b|[,.;!?]|$)",
    re.I,
)


class ParsedQuery(BaseModel):
    model_config = ConfigDict(extra="forbid")
    route: Literal["recommendation", "title_finder", "clarify"] = "recommendation"
    category: Literal["all", "bl", "manga", "manhwa", "manhua"] = "all"
    search_terms: list[str] = Field(default_factory=list, max_length=3)
    genres: list[str] = Field(default_factory=list, max_length=10)
    preferred_tropes: list[str] = Field(default_factory=list, max_length=10)
    excluded_tropes: list[str] = Field(default_factory=list, max_length=100)
    unsupported_constraints: list[str] = Field(default_factory=list, max_length=100)
    hidden_gems: bool = False


def mentioned(term: str, text: str) -> bool:
    return f" {key(term)} " in f" {key(text)} "


def parse_query(query: str, profile: TasteProfile, mode: str, history: list[dict]) -> ParsedQuery:
    query = query.strip()[:2000]
    # Persisted, user-scoped history supplied by the API is the only memory source.
    prior = None
    context = []
    if FOLLOWUP.match(query):
        for item in reversed(history[-20:]):
            if item.get("role") == "discovery_state" and isinstance(item.get("plan"), dict):
                try:
                    prior = ParsedQuery.model_validate(item["plan"])
                except ValueError:
                    pass
                break
            if item.get("role") == "state" and isinstance(item.get("state"), dict):
                try:
                    prior = ParsedQuery.model_validate(item["state"]["plan"])
                except (KeyError, ValueError):
                    pass
                break
        for item in reversed(history[-20:]):
            if prior is not None:
                break
            if item.get("role") == "user" and isinstance(item.get("content"), str):
                previous = item["content"][:2000]
                context.append(previous)
                if not FOLLOWUP.match(previous.strip()):
                    break
    text = ". ".join([*reversed(context), query]).strip()
    excluded, unsupported = [], []

    def remove_negative(match):
        clause = key(match.group(1))
        residual = clause
        for alias, terms in sorted(NEGATIVE_ALIASES.items(), key=lambda pair: -len(pair[0])):
            if mentioned(alias, clause):
                excluded.extend(terms)
                residual = re.sub(r"\b" + re.escape(alias) + r"\b", " ", residual)
        for term in sorted(TROPES + GENRES, key=len, reverse=True):
            if mentioned(term, clause):
                excluded.append(term)
                residual = re.sub(r"\b" + re.escape(key(term)) + r"\b", " ", residual)
        residual = re.sub(
            r"\b(and|or|any|please|content|themes|trope|tropes|of|the)\b", " ", residual
        )
        if residual.strip():
            unsupported.append(match.group(1).strip()[:160])
        return " "

    quotes = re.findall(r'["“]([^"”]{2,160})["”]', text)
    # A title such as "No Game No Life" is data, not a negative instruction.
    without_titles = re.sub(r'["“][^"”]{2,160}["”]', " ", text)
    positive = NEGATION.sub(remove_negative, without_titles)
    category = next((c for c in ["manhwa", "manhua", "manga"] if mentioned(c, positive)), "all")
    if any(mentioned(t, positive) for t in ("BL", "boys love", "boy's love", "yaoi", "shounen ai")):
        category = "bl"
    genres = [g for g in GENRES if mentioned(g, positive)]
    tropes = [t for t in TROPES if mentioned(t, positive)]
    # Keep ordinary proper-title queries intact. Recommendation requests use native
    # canonical genres, so 'recommend romance' is never searched as a title.
    explicit_finder = mode == "title_finder" or bool(
        re.search(r"\b(find|identify|remember|called|title)\b", query, re.I)
    )
    meaningful = re.sub(
        r"\b(more|another|similar|those|these|same|but|also|please|recommend|recommendations?|suggest|show|give|me|some|a|an|the|manga|manhwa|manhua|bl|with|about|want|read|something|looking|for)\b",
        " ",
        positive,
        flags=re.I,
    )
    meaningful = re.sub(r"\s+", " ", meaningful).strip(" ,.!?")[:400]
    if quotes:
        terms = quotes[:3]
    elif genres and not explicit_finder:
        terms = []
    else:
        terms = [meaningful] if meaningful else []
    route = "title_finder" if explicit_finder else "recommendation"
    if unsupported or not text or (key(text) in {"hi", "hello", "help"}):
        route = "clarify"
    parsed = ParsedQuery(
        route=route,
        category=category,
        search_terms=terms,
        genres=genres[:10],
        preferred_tropes=tropes[:10],
        excluded_tropes=list(dict.fromkeys(excluded)),
        unsupported_constraints=list(dict.fromkeys(unsupported)),
        hidden_gems=any(mentioned(t, text) for t in ("hidden gems", "underrated", "lesser known")),
    )
    if prior is not None:
        parsed.category = prior.category if parsed.category == "all" else parsed.category
        parsed.genres = list(dict.fromkeys(prior.genres + parsed.genres))[:10]
        parsed.preferred_tropes = list(
            dict.fromkeys(prior.preferred_tropes + parsed.preferred_tropes)
        )[:10]
        parsed.excluded_tropes = list(dict.fromkeys(prior.excluded_tropes + parsed.excluded_tropes))
        parsed.unsupported_constraints = list(
            dict.fromkeys(prior.unsupported_constraints + parsed.unsupported_constraints)
        )
        parsed.search_terms = parsed.search_terms or prior.search_terms
        parsed.hidden_gems = parsed.hidden_gems or prior.hidden_gems
        if parsed.unsupported_constraints:
            parsed.route = "clarify"
        elif mode == "title_finder" or prior.route == "title_finder":
            parsed.route = "title_finder"
    return parsed


def apply_query(profile: TasteProfile, parsed: ParsedQuery) -> TasteProfile:
    return profile.model_copy(
        update={
            "preferred_genres": list(dict.fromkeys(profile.preferred_genres + parsed.genres))[:50],
            "preferred_tropes": list(
                dict.fromkeys(profile.preferred_tropes + parsed.preferred_tropes)
            )[:50],
            "disliked_tropes": list(
                dict.fromkeys(profile.disliked_tropes + parsed.excluded_tropes)
            ),
        }
    )
