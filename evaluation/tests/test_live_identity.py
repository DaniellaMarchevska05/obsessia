from app.domain import Source, Title

from evaluation.live import matches_expected


def test_same_title_wrong_identity_or_kind_is_not_success():
    case = {"type": "Manga", "expected_titles": ["Naruto"], "expected_id": 17360452316}
    wrong = Title(
        id="mu:99",
        title="Naruto",
        kind="Manga",
        sources=[
            Source(
                provider="MangaUpdates",
                id="99",
                url="https://example.invalid",
                attribution="fixture",
            )
        ],
    )
    assert not matches_expected(wrong, case)
    right = wrong.model_copy(
        update={"sources": [wrong.sources[0].model_copy(update={"id": "17360452316"})]}
    )
    assert matches_expected(right, case)
    assert not matches_expected(right.model_copy(update={"kind": "Manhwa"}), case)


def test_alias_and_kind_required_when_source_id_unknown():
    case = {"type": "Manhwa", "expected_titles": ["Alias"]}
    candidate = Title(id="fixture", title="Another", alternative_titles=["Alias"], kind="Manhwa")
    assert matches_expected(candidate, case)
    assert not matches_expected(candidate.model_copy(update={"kind": "Manga"}), case)
