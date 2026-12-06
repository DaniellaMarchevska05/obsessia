"""Reader explanations retain grounded facts without changing ranking signals."""

import pytest
from app.ai.ranking import rank_titles
from app.domain import TasteProfile, Title


@pytest.mark.parametrize(
    "state,score,feedback,novelty",
    [
        (None, 9.5, 0.0, 0.5),
        ("like", 10.0, 1.5, -0.5),
        ("completed", 8.5, 0.0, -0.5),
        ("wishlist", 8.5, 0.0, -0.5),
        ("seen", 8.5, 0.0, -0.5),
    ],
)
def test_reader_reasons_keep_preferences_history_and_original_signals(
    state, score, feedback, novelty
):
    story = Title(
        id="mu:1",
        title="Fixture",
        content_rating="unknown",
        genres=["Romance"],
        tropes=["Slow Burn"],
        description="SPOILER_CANARY",
        rating=8,
        rating_votes=0,
    )
    profile = TasteProfile(
        allow_unknown=True, preferred_genres=["Romance"], preferred_tropes=["Slow Burn"]
    )
    result = rank_titles([story], profile, {story.id: state} if state else {}, hidden_gems=True)[0]
    assert result.score == score
    assert result.signals == {
        "genres": 3.0,
        "tropes": 4.0,
        "settings": 0.0,
        "archetypes": 0.0,
        "feedback": feedback,
        "novelty": novelty,
        "rating_evidence": 0.0,
        "low_vote_count": 2.0,
    }
    text = " ".join(result.reasons + result.cautions)
    assert "Romance" in text and "Slow Burn" in text
    assert "0 reader ratings" in text and "Content rating unknown" in text
    assert ("library or feedback history" in text) is bool(state)
    assert ("may not have tried yet" in text) is (state is None)
    assert ("previously liked" in text) is (state == "like")
    for internal in ("supplied", "request", "provider", "boost", "explicit", "SPOILER_CANARY"):
        assert internal not in text
    assert rank_titles([story], profile.model_copy(update={"allow_unknown": False})) == []


def test_missing_popularity_does_not_add_a_reader_warning_or_invent_a_rating():
    result = rank_titles(
        [Title(id="mu:1", title="Fixture", content_rating="unknown")],
        TasteProfile(allow_unknown=True),
        hidden_gems=True,
    )[0]
    assert result.cautions == ["Content rating unknown."]
    assert not any("reader ratings" in r for r in result.reasons)
    assert result.signals["rating_evidence"] == result.signals["low_vote_count"] == 0
    assert result.score == 0.5
