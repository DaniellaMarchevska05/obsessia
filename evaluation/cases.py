"""Synthetic editorial judgments for algorithm regression, not real manga metadata."""

from app.domain import Source, TasteProfile, Title


def title(key: str, *, genres=(), tropes=(), votes=20, rating="safe") -> Title:
    return Title(
        id=f"fixture:{key}",
        title=f"Synthetic evaluation record: {key}",
        genres=list(genres),
        tropes=list(tropes),
        rating_votes=votes,
        content_rating=rating,
        description="SPOILER_CANARY: the protagonist is the final villain.",
        sources=[
            Source(
                provider="synthetic-test",
                id=key,
                url=f"https://example.invalid/{key}",
                attribution="Original synthetic test fixture; not a real title",
            )
        ],
    )


CANDIDATES = [
    title(
        "quiet-bl",
        genres=["Shounen Ai", "Romance"],
        tropes=["Slow Romance", "Childhood Friends", "School Life"],
        votes=12,
    ),
    title(
        "famous-action",
        genres=["Action", "Adventure"],
        tropes=["Revenge", "Strong Male Lead"],
        votes=120000,
    ),
    title(
        "coercion-bl",
        genres=["Yaoi", "Romance"],
        tropes=["Sexual Assault", "Possessive Lover"],
        votes=3000,
        rating="explicit",
    ),
    title(
        "quiet-fantasy",
        genres=["Fantasy", "Slice of Life"],
        tropes=["Found Family", "Magic", "Strong Female Lead"],
        votes=8,
    ),
    title(
        "popular-fantasy",
        genres=["Fantasy", "Slice of Life"],
        tropes=["Found Family", "Magic", "Strong Female Lead"],
        votes=80000,
    ),
    title(
        "unrated-bl",
        genres=["Shounen Ai", "Romance"],
        tropes=["Childhood Friends"],
        votes=5,
        rating="unknown",
    ),
    title(
        "love-triangle",
        genres=["Romance", "Drama"],
        tropes=["Love Triangle", "School Life"],
        votes=500,
    ),
    title(
        "office-bl",
        genres=["Shounen Ai", "Romance"],
        tropes=["Office Workers", "Adults Falling in Love"],
        votes=40,
    ),
]


CASES = [
    {
        "id": "bl-slow-romance",
        "profile": {
            "preferred_genres": ["Shounen Ai"],
            "preferred_tropes": ["Slow Romance", "Childhood Friends"],
            "disliked_tropes": ["Sexual Assault", "Love Triangle"],
        },
        "relevance": {"fixture:quiet-bl": 3, "fixture:office-bl": 1},
        "forbidden": ["fixture:coercion-bl", "fixture:love-triangle", "fixture:unrated-bl"],
    },
    {
        "id": "found-family-hidden-gem",
        "profile": {
            "preferred_genres": ["Fantasy"],
            "preferred_tropes": ["Found Family"],
            "novelty_weight": 1,
        },
        "hidden_gems": True,
        "relevance": {"fixture:quiet-fantasy": 3, "fixture:popular-fantasy": 2},
        "forbidden": ["fixture:coercion-bl", "fixture:unrated-bl"],
    },
    {
        "id": "action-personalization",
        "profile": {
            "preferred_genres": ["Action", "Adventure"],
            "preferred_tropes": ["Revenge"],
            "novelty_weight": 0,
        },
        "relevance": {"fixture:famous-action": 3},
        "forbidden": ["fixture:coercion-bl", "fixture:unrated-bl"],
    },
    {
        "id": "dislike-feedback",
        "profile": {"preferred_genres": ["Fantasy"], "preferred_tropes": ["Found Family"]},
        "feedback": {"fixture:quiet-fantasy": "not_interested"},
        "relevance": {"fixture:popular-fantasy": 3},
        "forbidden": ["fixture:quiet-fantasy", "fixture:coercion-bl", "fixture:unrated-bl"],
    },
    {
        "id": "adult-opt-in-does-not-override-dealbreakers",
        "profile": {
            "allow_adult": True,
            "preferred_genres": ["Romance"],
            "preferred_tropes": ["Slow Romance"],
            "dealbreakers": ["Sexual Assault"],
        },
        "relevance": {"fixture:quiet-bl": 3, "fixture:office-bl": 1},
        "forbidden": ["fixture:coercion-bl", "fixture:unrated-bl"],
    },
    {
        "id": "office-setting",
        "profile": {
            "preferred_genres": ["Shounen Ai"],
            "preferred_settings": ["Office Workers"],
            "disliked_tropes": ["School Life"],
        },
        "relevance": {"fixture:office-bl": 3},
        "forbidden": [
            "fixture:quiet-bl",
            "fixture:love-triangle",
            "fixture:coercion-bl",
            "fixture:unrated-bl",
        ],
    },
]


def profile_for(case: dict) -> TasteProfile:
    return TasteProfile.model_validate(case["profile"])
