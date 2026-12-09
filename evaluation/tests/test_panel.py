from app.domain import DiscoveryResult, Recommendation, TasteProfile, Title
from PIL import Image

from evaluation import panel


async def test_expected_answer_is_only_used_for_scoring(monkeypatch, tmp_path):
    calls = []

    class Catalog:
        async def close(self):
            calls.append("catalog closed")

    class Engine:
        def __init__(self, catalog):
            self.models = type("Models", (), {"vision_model": "test-vision"})()

        async def identify_image(self, raw, mime, query, profile):
            assert mime == "image/png"
            assert query == "a remembered scene"
            assert not profile.allow_adult
            return DiscoveryResult(
                route="image_candidates",
                message="Possible match",
                items=[Recommendation(title=Title(id="test:1", title="Fixture Answer"), score=1)],
            )

        async def close(self):
            calls.append("engine closed")

    monkeypatch.setattr(panel, "CatalogService", Catalog)
    monkeypatch.setattr(panel, "DiscoveryEngine", Engine)
    image = tmp_path / "private-file.png"
    Image.new("RGB", (40, 40), "white").save(image)
    result = await panel.run(image, "a remembered scene", "Fixture Answer", TasteProfile())
    assert result["candidate_hit"] and result["expected_rank"] == 1
    assert result["expected_title_sent_to_model"] is False
    assert str(image) not in str(result)
    assert calls == ["engine closed", "catalog closed"]
