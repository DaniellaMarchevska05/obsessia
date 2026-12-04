"""Pure, inspectable ranking signals. Scores are never match probabilities."""

import math

from app.catalog.normalize import deduplicate, key
from app.domain import Recommendation, TasteProfile, Title


def _matches(wanted: list[str], tags: set[str]) -> list[str]:
    return [
        w for w in wanted if key(w) and any(key(w) == t or f" {key(w)} " in f" {t} " for t in tags)
    ]


def permitted(title: Title, profile: TasteProfile, feedback: dict[str, str] | None = None) -> bool:
    if title.content_rating == "unknown" and not profile.allow_unknown:
        return False
    if title.content_rating in {"erotica", "explicit"} and not profile.allow_adult:
        return False
    tags = {key(t) for t in title.genres + title.tropes}
    if _matches(profile.disliked_tropes + profile.dealbreakers, tags):
        return False
    # Feedback on any merged source identity must survive deduplication.
    ids = {title.id} | {
        f"{'mu' if s.provider == 'MangaUpdates' else 'md'}:{s.id}"
        for s in title.sources
        if s.provider in {"MangaUpdates", "MangaDex"}
    }
    return not any((feedback or {}).get(i) in {"dislike", "not_interested", "dropped"} for i in ids)


def rank_titles(
    titles: list[Title],
    profile: TasteProfile,
    feedback: dict[str, str] | None = None,
    hidden_gems: bool = False,
    limit: int = 24,
) -> list[Recommendation]:
    feedback = feedback or {}
    output = []
    for title in deduplicate(titles):
        if not permitted(title, profile, feedback):
            continue
        tags = {key(t) for t in title.genres + title.tropes}
        signals, reasons = {}, []
        for label, wishes, weight in [
            ("genres", profile.preferred_genres, 3.0),
            ("tropes", profile.preferred_tropes, 4.0),
            ("settings", profile.preferred_settings, 2.0),
            ("archetypes", profile.preferred_archetypes, 2.0),
        ]:
            matches = _matches(wishes, tags)
            signals[label] = weight * len(matches) / max(len(wishes), 1)
            if matches:
                # Only expose tags the user explicitly requested, never synopsis twists.
                reasons.append(f"Matches your {label}: {', '.join(matches[:3])}.")
        state = feedback.get(title.id)
        signals["feedback"] = 1.5 if state in {"like", "favorite"} else 0.0
        seen = state in {"like", "favorite", "reading", "completed", "on_hold", "wishlist", "seen"}
        signals["novelty"] = profile.novelty_weight * (-2.0 if seen else 2.0)
        if state in {"like", "favorite"}:
            reasons.append("You previously liked this title.")
        if seen:
            reasons.append("Already present in your reading or feedback history.")
        else:
            reasons.append("Not present in the history supplied for this request.")
        # Shrink rating evidence toward zero; missing evidence earns no quality boost.
        votes = max(title.rating_votes or 0, 0)
        signals["rating_evidence"] = (
            0.5 * (title.rating / 10) * votes / (votes + 100)
            if title.rating is not None and math.isfinite(title.rating) and 0 <= title.rating <= 10
            else 0.0
        )
        signals["low_vote_count"] = (
            2.0 / (1.0 + math.log1p(votes))
            if hidden_gems and title.rating_votes is not None
            else 0.0
        )
        cautions = []
        if title.content_rating == "unknown":
            cautions.append("Content rating unknown; included by your explicit preference.")
        if title.rating_votes is None:
            cautions.append("Popularity evidence unavailable.")
        if hidden_gems and title.rating_votes is not None:
            reasons.append(
                f"Provider reports {title.rating_votes} rating votes; lower counts receive a discovery boost."
            )
        output.append(
            Recommendation(
                title=title,
                score=round(sum(signals.values()), 6),
                reasons=reasons,
                signals=signals,
                cautions=cautions,
            )
        )
    return sorted(output, key=lambda r: (-r.score, key(r.title.title), r.title.id))[
        : max(0, min(limit, 100))
    ]
