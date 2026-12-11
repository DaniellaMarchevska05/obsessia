"""Discovery reader copy remains honest across success, uncertainty and failure."""

import io

import pytest
from app.ai import workflow
from app.ai.parsing import ParsedQuery
from app.ai.workflow import DiscoveryEngine
from app.domain import CatalogResult, Source, TasteProfile, Title
from PIL import Image


class FixtureCatalog:
    def __init__(self):
        self.items = [
            Title(
                id="mu:1",
                title="Fixture Story",
                genres=["Romance"],
                content_rating="safe",
                sources=[
                    Source(
                        provider="MangaUpdates",
                        id="1",
                        url="https://example.test/1",
                        attribution="Fixture attribution",
                    )
                ],
            )
        ]

    async def search(self, **kwargs):
        return CatalogResult(items=self.items)

    async def get(self, title_id):
        return next((t for t in self.items if t.id == title_id), None)


@pytest.fixture
async def engine(monkeypatch):
    for name in (
        "AI_API_KEY",
        "AI_BASE_URL",
        "AI_MODEL",
        "AI_VISION_MODEL",
        "AI_EMBEDDING_MODEL",
        "SEARCH_MCP_URL",
        "SEARCH_MCP_COMMAND",
        "QDRANT_URL",
    ):
        monkeypatch.delenv(name, raising=False)
    instance = DiscoveryEngine(FixtureCatalog())
    yield instance
    await instance.close()


def reader_copy(message):
    for internal in (
        "metadata",
        "scoring",
        "ranking signals",
        "probabilities",
        "provider",
        "configure",
        "tesseract",
        "ocr",
        "budget",
        "explicit taste",
    ):
        assert internal not in message.lower()


@pytest.mark.parametrize(
    "mode,empty", [("conversation", False), ("conversation", True), ("title_finder", False)]
)
async def test_real_graph_messages_preserve_outcome_and_candidate_uncertainty(engine, mode, empty):
    if empty:
        engine.catalog.items.clear()
    result = await engine.run('"Fixture Story"', TasteProfile(), mode=mode)
    reader_copy(result.message)
    assert bool(result.items) is not empty
    if empty:
        assert "couldn't find" in result.message and "Try" in result.message
    elif mode == "title_finder":
        assert (
            "possible matches" in result.message
            and "not a confirmed identification" in result.message
        )
    else:
        assert "preferences" in result.message


async def test_clarification_keeps_diagnostics_separate_from_reader_message(engine):
    result = engine._respond(
        {
            "plan": ParsedQuery(route="clarify", unsupported_constraints=["unrecognized theme"]),
            "warnings": ["DIAGNOSTIC_CANARY"],
            "evidence": ["EVIDENCE_CANARY"],
        }
    )["result"]
    assert "avoid" in result.message and not result.items
    reader_copy(result.message)
    assert result.warnings == ["DIAGNOSTIC_CANARY"]
    assert result.evidence == ["EVIDENCE_CANARY"]
    assert "CANARY" not in result.message


async def test_timeout_remains_honest_and_retains_internal_diagnostics(engine, monkeypatch):
    async def timeout(*args, **kwargs):
        raise TimeoutError

    monkeypatch.setattr(engine.graph, "ainvoke", timeout)
    result = await engine.run("BL without cheating", TasteProfile())
    reader_copy(result.message)
    assert "too long" in result.message and "try again" in result.message.lower()
    assert not result.items and result.memory["category"] == "bl"
    assert any("budget" in w for w in result.warnings)


def png():
    data = io.BytesIO()
    Image.new("RGB", (40, 40), "white").save(data, format="PNG")
    return data.getvalue()


async def test_unavailable_image_search_never_claims_analysis_or_gives_setup_steps(
    engine, monkeypatch
):
    monkeypatch.setattr(workflow.shutil, "which", lambda _: None)
    result = await engine.identify_image(png(), "image/png", "", TasteProfile())
    assert result.route == "image_unavailable" and not result.items
    assert "unavailable" in result.message and "haven't analyzed" in result.message
    assert result.warnings == ["No visual analysis was performed."]
    reader_copy(result.message)


@pytest.mark.parametrize(
    "clue,blocked", [("", False), ("Fixture Story", False), ("Fixture Story", True)]
)
async def test_image_clues_keep_abstention_and_candidate_language(
    engine, monkeypatch, clue, blocked
):
    monkeypatch.setattr(workflow.shutil, "which", lambda _: "/fixture/tesseract")

    async def extract(image):
        return clue

    monkeypatch.setattr(workflow, "extract_text", extract)
    if blocked:
        engine.catalog.items[0].content_rating = "explicit"
    result = await engine.identify_image(png(), "image/png", "", TasteProfile())
    reader_copy(result.message)
    if clue and not blocked:
        assert result.items and result.route == "image_candidates"
        assert (
            "possible matches" in result.message
            and "not a confirmed identification" in result.message
        )
    else:
        assert not result.items and result.route == "image_unidentified"
        if blocked:
            assert "Allow adult content (off)" in result.message
            assert "not a confirmed" in result.message
            assert result.evidence == []
        else:
            assert "couldn't" in result.message
