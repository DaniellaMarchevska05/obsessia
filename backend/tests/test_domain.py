import pytest
from app.domain import TasteProfile
from pydantic import ValidationError


@pytest.mark.parametrize(
    "field",
    [
        "preferred_genres",
        "preferred_tropes",
        "disliked_tropes",
        "preferred_settings",
        "preferred_archetypes",
        "dealbreakers",
    ],
)
def test_preference_limits_bound_each_term_as_well_as_list_size(field):
    term = "界" * 200
    assert getattr(TasteProfile(**{field: [term] * 50}), field) == [term] * 50
    for values in ([term + "x"], ["Romance"] * 51):
        with pytest.raises(ValidationError):
            TasteProfile(**{field: values})
