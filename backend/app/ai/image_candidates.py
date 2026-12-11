"""Bounded image leads, with separate observed/user/hypothesis provenance.

Catalog support is not image identity. No vision title guess, search rank, reader
preference or popularity score is sufficient evidence on its own.
"""

import asyncio
import re
from dataclasses import dataclass

from app.catalog.normalize import deduplicate, key
from app.catalog.service import category_matches
from app.domain import DiscoveryResult, Recommendation, Title

from .parsing import NEGATION, apply_query, parse_query
from .ranking import permitted


# Language normalization only, never title metadata or permission inference.
def words(text: str) -> str:
    text = key(text)
    # A single stray trailing letter, only immediately before a person noun.
    text = re.sub(
        r"\b(older|younger)[a-z] (?=women?\b|men\b|man\b|female\b|male\b|ml\b|fl\b)", r"\1 ", text
    )
    replacements = {
        "women": "woman",
        "female": "woman",
        "men": "man",
        "male": "man",
        "ml": "man",
        "fl": "woman",
        "haired": "hair",
    }
    return " ".join(replacements.get(w, w) for w in text.split()).strip()


def glasses_subject(text: str) -> str | None:
    text = words(text)
    found = []
    for subject in ("woman", "man"):
        # Bind the feature within a short subject phrase, never across another person.
        if re.search(rf"\bglasses (?:wearing )?{subject}\b", text) or re.search(
            rf"\b{subject} (?:lead )?(?:with|wearing) (?:round |dark |thin |black |rimmed )*glasses\b",
            text,
        ):
            found.append(subject)
    return found[0] if len(found) == 1 else None


def contains(text: str, phrase: str) -> bool:
    return f" {words(phrase)} " in f" {words(text)} "


def positive_text(text: str) -> str:
    text = re.sub(r"\b(?:doesn't|isn't|aren't|don't|never)\b", "not", text, flags=re.I)
    return NEGATION.sub(" ", text)


@dataclass(frozen=True)
class Fact:
    phrase: str
    category: str | None = None
    visual: bool = False


def facts(query: str, visual: str) -> list[Fact]:
    """Small deterministic vocabulary; all other clues retain literal phrase fallback."""
    positive = positive_text(query)
    visual = positive_text(visual)
    normalized = words(positive)
    result = []
    for older, younger in (("woman", "man"), ("man", "woman")):
        if contains(normalized, f"older {older}") and contains(normalized, f"younger {younger}"):
            labels = {"woman": "Female", "man": "Male"}
            result.append(
                Fact(
                    f"older {older} younger {younger}",
                    f"Older {labels[older]} Younger {labels[younger]}",
                )
            )
    # Observable glasses are distinct from the user-supplied age/relationship clue.
    if "glasses" in words(visual).split():
        subject = glasses_subject(visual)
        if subject == "woman":
            result.append(Fact("glasses", "Glasses-Wearing Female Lead", True))
        elif subject == "man":
            result.append(Fact("glasses", "Glasses-Wearing Male Lead", True))
        else:
            result.append(Fact("glasses", visual=True))
    # Short literal phrases avoid sending an entire conversational paragraph as title text.
    if not any(not f.visual for f in result):
        stop = r"\b(?:about|with|and|but|some|a|an|the|is|of|in|het|romance|manga|manhwa|manhua|smut|please|find|story)\b"
        for chunk in re.split(stop, normalized):
            chunk = chunk.strip()
            if 2 <= len(chunk.split()) <= 6:
                result.append(Fact(chunk))
                if sum(not f.visual for f in result) >= 2:
                    break
    return result


def supports(title: Title, fact: Fact) -> bool:
    tags = title.genres + title.tropes
    if fact.category and any(key(t) == key(fact.category) for t in tags):
        return True
    text = " ".join(positive_text(t) for t in [title.description, *tags])
    if fact.category and fact.category.startswith("Glasses-Wearing"):
        expected = "woman" if "Female" in fact.category else "man"
        return glasses_subject(text) == expected
    # The age-direction clue is a conjunction, not a generic age-gap match.
    parts = fact.phrase.split()
    if len(parts) == 4 and parts[0] == "older" and parts[2] == "younger":
        return contains(text, " ".join(parts[:2])) and contains(text, " ".join(parts[2:]))
    return contains(text, fact.phrase)


def exact_title(title: Title, text: str) -> bool:
    return key(text) in {key(title.title), *(key(t) for t in title.alternative_titles)}


def rejected_context(title: Title, query: str, plan) -> bool:
    if not category_matches(title, plan.category):
        return True
    tags = {key(t) for t in title.genres + title.tropes}
    # Explicit relationship intent only. Never infer orientation from a panel.
    if re.search(r"\b(het|heterosexual|straight romance)\b", NEGATION.sub(" ", query), re.I):
        if tags & {"yaoi", "shounen ai", "boys love", "boy s love", "yuri", "shoujo ai"}:
            return True
    # Missing tags are uncertainty. Known incompatible medium is a contradiction.
    return key(title.kind) in {"novel", "light novel"}


def blocking_controls(title: Title, profile, query_exclusions: list[str]) -> set[str]:
    """Classify a supported candidate's denial without returning its metadata."""
    reasons = set()
    if title.content_rating in {"erotica", "explicit"} and not profile.allow_adult:
        reasons.add("Your taste: Allow adult content (off)")
    if title.content_rating == "unknown" and not profile.allow_unknown:
        reasons.add("Your taste: Allow unknown content ratings (off)")
    # This copy only isolates the diagnostic cause; output still uses the original
    # effective policy. Reuse the exact existing dislike/dealbreaker semantics.
    if not permitted(
        title, profile.model_copy(update={"allow_adult": True, "allow_unknown": True})
    ):
        reasons.add("Your taste: excluded themes or dealbreakers")
    if not permitted(
        title,
        profile.model_copy(
            update={
                "allow_adult": True,
                "allow_unknown": True,
                "disliked_tropes": query_exclusions,
                "dealbreakers": [],
            }
        ),
    ):
        reasons.add("themes excluded in your current request")
    return reasons


async def find_candidates(engine, query, profile, ocr, vision, warnings):
    plan = parse_query(query, profile, "title_finder", [])
    effective = apply_query(profile, plan)  # Only user text reaches constraint parsing.
    # A requested content theme is evidence, never consent to show restricted titles.
    requested_genres = list(plan.genres)
    if re.search(r"\bsmut\b", NEGATION.sub(" ", query), re.I):
        requested_genres.append("Smut")
    if plan.unsupported_constraints:
        return DiscoveryResult(
            message="Please describe the theme you want to avoid more specifically.",
            route="image_unidentified",
            warnings=warnings + ["Unsupported user exclusion."],
        )
    visual = vision.visual_description if vision else ""
    observed = list(
        dict.fromkeys(
            line.strip()[:160]
            for text in [ocr, vision.visible_text if vision else ""]
            for line in text.splitlines()
            if len(key(line)) >= 3 and any(c.isalpha() for c in line)
        )
    )[:3]
    clues = facts(query, visual)
    context = [f for f in clues if not f.visual]
    visual_facts = [f for f in clues if f.visual]
    hypotheses = list(
        dict.fromkeys(
            t.strip()[:160] for t in (vision.candidate_titles if vision else []) if t.strip()
        )
    )[:3]
    # Blank OCR without usable visual observations must not turn a text query into an image claim.
    if not observed and not visual.strip():
        return DiscoveryResult(
            message="I couldn't find a clear title clue in this image. Add a title fragment or a distinctive story detail.",
            route="image_unidentified",
            warnings=warnings + ["No image identification was made."],
        )
    if not observed and not context:
        return DiscoveryResult(
            message="I couldn't support a match from the image alone. Add a readable title or distinctive story details, such as the characters or setting.",
            route="image_unidentified",
            warnings=warnings
            + ["No readable title or usable story context; no image identification was made."],
        )

    async def resolve(fact):
        if not fact.category or not hasattr(engine.catalog, "image_categories"):
            return None
        try:
            async with engine._slots:
                async with asyncio.timeout(15):
                    names = await engine.catalog.image_categories(fact.category)
            # Category search is broad. Only the canonical requested concept may become a filter.
            return next((n for n in names if key(n) == key(fact.category)), None)
        except Exception:
            warnings.append("Category lookup unavailable; retained description search fallback.")
            return None

    resolved = await asyncio.gather(*(resolve(f) for f in clues if f.category))
    categories = [c for c in resolved if c]
    # At most 9 independent one-page searches: 3 OCR, 3 hypotheses, 3 contextual.
    jobs = [(t, "title", {}, "ocr") for t in observed]
    jobs += [(t, "title", {}, "hypothesis") for t in hypotheses if t not in observed]
    genres = requested_genres[:3]
    if categories:
        jobs.append(("", "description", {"genres": genres, "categories": categories}, "context"))
    if context:
        phrase = " ".join(f.phrase for f in context)[:300]
        if visual_facts:
            jobs.append(
                (f"{phrase} {visual_facts[0].phrase}", "description", {"genres": genres}, "context")
            )
        jobs.append((phrase, "description", {"genres": genres}, "context"))
    jobs = jobs[:9]
    if not jobs:
        return DiscoveryResult(
            message="I couldn't identify this image. A distinctive story detail or readable title would help.",
            route="image_unidentified",
            warnings=warnings,
        )

    async def retrieve(job):
        term, kind, filters, origin = job
        async with engine._slots:
            async with asyncio.timeout(30):
                if hasattr(engine.catalog, "image_search"):
                    result = await engine.catalog.image_search(
                        query=term, search_type=kind, filters=filters
                    )
                elif hasattr(engine.catalog, "retrieve"):
                    result = await engine.catalog.retrieve(
                        query=term, search_type=kind, filters=filters, limit=24
                    )
                else:
                    result = await engine.catalog.search(query=term, limit=24)
        return job, result

    responses = await asyncio.gather(*(retrieve(j) for j in jobs), return_exceptions=True)
    pool, origins = [], {}
    failures = 0
    for response in responses:
        if isinstance(response, BaseException):
            failures += 1
            continue
        (term, _, _, origin), result = response
        warnings.extend(result.warnings)
        for title in result.items[:50]:
            pool.append(title)
            origins.setdefault(title.id, []).append((origin, term))
    if failures:
        warnings.append("Some image catalog searches were unavailable; results may be incomplete.")
    merged = deduplicate(pool)
    blocked_controls: set[str] = set()

    def evidence(title):
        provenance = origins.get(title.id, [])
        direct = any(origin == "ocr" and exact_title(title, term) for origin, term in provenance)
        matched = [f for f in context if supports(title, f)]
        visible = [f for f in visual_facts if supports(title, f)]
        # A fuzzy hypothesis hit is not a title lead. A context branch can independently support it.
        valid_origin = any(
            origin == "context" or (origin == "hypothesis" and exact_title(title, term))
            for origin, term in provenance
        )
        supported = direct or (valid_origin and bool(context) and len(matched) == len(context))
        return supported, direct, matched, visible

    candidates = []
    for title in merged:
        # Restriction alone establishes neither relevance nor a blocked match.
        # Hydrate within the same budget, then check support before classifying denial.
        if rejected_context(title, query, plan):
            continue
        supported, direct, matched, visible = evidence(title)
        provenance = origins.get(title.id, [])
        # Summary hits omit aliases/tropes. Keep bounded provisional leads for detail
        # hydration; absence in a summary is not evidence against the candidate.
        provisional = any(origin in {"context", "ocr", "hypothesis"} for origin, _ in provenance)
        if supported or provisional:
            candidates.append((title, direct, matched, visible, supported))
    candidates.sort(key=lambda c: (-int(c[1]), -int(c[4]), -len(c[3]), -len(c[2])))

    def select(group, limit):
        # Round-robin provisional leads so one fuzzy hypothesis cannot use every slot.
        selected = [c for c in group if c[4]][:limit]
        ids = {c[0].id for c in selected}
        while len(selected) < limit:
            previous = len(selected)
            for term, _, _, origin in jobs:
                candidate = next(
                    (
                        c
                        for c in group
                        if c[0].id not in ids and (origin, term) in origins.get(c[0].id, [])
                    ),
                    None,
                )
                if candidate:
                    selected.append(candidate)
                    ids.add(candidate[0].id)
                if len(selected) == limit:
                    break
            if len(selected) == previous:
                break
        return selected

    eligible, restricted = [], []
    for candidate in candidates:
        title = candidate[0]
        # Unknown summaries can become authoritative safe details. This is a
        # scheduling hint only; no snapshot or final policy is changed here.
        probe = (
            title.model_copy(update={"content_rating": "safe"})
            if title.content_rating == "unknown"
            else title
        )
        (eligible if permitted(probe, effective) else restricted).append(candidate)
    # Most of the unchanged eight-detail budget goes to potentially permitted
    # leads; reserve two checks to distinguish supported blocked matches honestly.
    selected = select(eligible, 6 if restricted else 8)
    selected += select(restricted, 8 - len(selected))
    ids = {c[0].id for c in selected}
    selected += select([c for c in eligible if c[0].id not in ids], 8 - len(selected))

    async def verify(candidate):
        title = candidate[0]
        async with engine._slots:
            async with asyncio.timeout(25):
                fresh = await getattr(engine.catalog, "verify", engine.catalog.get)(title.id)
        if fresh is None or fresh.id != title.id or not fresh.sources:
            return None
        # Keep stricter observed policy evidence, but ground match evidence in refreshed details.
        snapshot = (
            title.model_copy(update={"content_rating": fresh.content_rating})
            if title.content_rating == "unknown"
            else title
        )
        conservative = deduplicate([fresh, snapshot])[0]
        if rejected_context(fresh, query, plan):
            return None
        if any(key(g) not in {key(tag) for tag in fresh.genres} for g in requested_genres):
            warnings.append(
                "A candidate lacked catalog support for a requested genre and was omitted."
            )
            return None
        supported, direct, matched, visible = evidence(fresh)
        if not supported:
            return None
        if not permitted(conservative, effective):
            blocked_controls.update(blocking_controls(conservative, profile, plan.excluded_tropes))
            return None
        return conservative, direct, matched, visible

    checked = await asyncio.gather(*(verify(c) for c in selected), return_exceptions=True)
    items, evidence_notes = [], []
    for candidate in checked:
        if isinstance(candidate, BaseException):
            failures += 1
            warnings.append("Some image candidates could not be checked against catalog details.")
            continue
        if candidate is None:
            continue
        title, direct, matched, visible = candidate
        # These are evidence weights, never calibrated probabilities or enjoyment scores.
        score = 10.0 * direct + 2.0 * len(matched) + len(visible) + len(requested_genres)
        reasons = []
        if direct:
            reasons.append("A catalog title or alternate title matches text read from the image.")
        if matched:
            reasons.append("Catalog details support the story clues you supplied.")
        if visible:
            reasons.append("Catalog details also mention a visible feature described in the image.")
        if requested_genres:
            reasons.append("Matches your request for " + " and ".join(requested_genres) + ".")
        cautions = ["This is a candidate, not a confirmed image match."]
        if title.content_rating == "unknown":
            cautions.append("The content rating is unknown.")
        items.append(
            Recommendation(
                title=title,
                score=score,
                reasons=reasons,
                signals={
                    "read_title": 10.0 * direct,
                    "user_context": 2.0 * len(matched),
                    "visual_detail": float(len(visible)),
                    "requested_genres": float(len(requested_genres)),
                },
                cautions=cautions,
            )
        )
        evidence_notes.append(
            f"Catalog identity checked: {title.id}; not image identity verification."
        )
        evidence_notes.extend(f"{title.id}: user-context support: {f.phrase}" for f in matched)
        evidence_notes.extend(f"{title.id}: observed-feature support: {f.phrase}" for f in visible)
        evidence_notes.extend(f"Catalog source: {s.url}" for s in title.sources)
    items.sort(key=lambda i: (-i.score, i.title.id))
    if failures:
        # Existing reader-notice allowlist; details remain internal diagnostics.
        warnings.append("A catalog provider is unavailable; results may be incomplete.")
    if blocked_controls:
        warnings.append(
            "Supported possible matches were hidden by: "
            + "; ".join(sorted(blocked_controls))
            + ". No controls were changed."
        )
    if items:
        message = (
            "These are possible matches based on image text or catalog details that fit your clues, "
            "not a confirmed identification. Compare them with the original image."
        )
    elif blocked_controls:
        message = (
            "I found possible matches supported by your clues, but they are hidden by: "
            + "; ".join(sorted(blocked_controls))
            + ". This is not a confirmed image identification."
        )
        if failures:
            message += " Some catalog checks also failed; please try again."
    elif failures or (not pool and any("unavailable" in w.lower() for w in warnings)):
        message = "I couldn't finish checking this image because catalog search was unavailable. Please try again."
    else:
        message = "I couldn't support a match for this image. Add a readable title or another distinctive story detail."
    return DiscoveryResult(
        message=message,
        items=items[:6],
        route="image_candidates" if items else "image_unidentified",
        warnings=list(dict.fromkeys(warnings)),
        evidence=evidence_notes,
    )
