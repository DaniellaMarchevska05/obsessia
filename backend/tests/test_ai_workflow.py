import asyncio
import io
import shutil

import httpx
import pytest
from app.ai import workflow
from app.ai.images import extract_text, validate_image
from app.ai.models import ModelGateway, VisionClues
from app.ai.parsing import apply_query, parse_query
from app.ai.ranking import rank_titles
from app.ai.workflow import DiscoveryEngine
from app.domain import CatalogResult, Source, TasteProfile, Title
from PIL import Image, ImageDraw, ImageFont


def title(sid="mu:1", **changes):
    values = dict(
        id=sid,
        title="Fixture Story",
        content_rating="safe",
        genres=["Romance"],
        tropes=["Slow Burn"],
        sources=[
            Source(
                provider="MangaUpdates",
                id=sid.split(":")[1],
                url="https://www.mangaupdates.com/series/test",
                attribution="MangaUpdates",
            )
        ],
    )
    values.update(changes)
    return Title(**values)


class TestCatalog:
    __test__ = False

    def __init__(self, titles=None):
        self.titles = titles or []
        self.calls = []
        self.active = self.peak = 0
        self.fail_search = False
        self.details = {t.id: t for t in self.titles}

    async def search(self, query="", category="all", hidden_gems=False, limit=24):
        self.calls.append((query, category))
        self.active += 1
        self.peak = max(self.peak, self.active)
        try:
            await asyncio.sleep(0.005)
            if self.fail_search:
                raise RuntimeError("PRIVATE_PROVIDER_PAYLOAD")
            return CatalogResult(items=self.titles)
        finally:
            self.active -= 1

    async def get(self, title_id):
        return self.details.get(title_id)


@pytest.fixture(autouse=True)
def no_optional_services(monkeypatch):
    for var in (
        "AI_API_KEY",
        "AI_BASE_URL",
        "AI_MODEL",
        "AI_VISION_MODEL",
        "AI_EMBEDDING_MODEL",
        "SEARCH_MCP_URL",
        "SEARCH_MCP_COMMAND",
        "QDRANT_URL",
    ):
        monkeypatch.delenv(var, raising=False)


def test_ranking_weights_feedback_novelty_and_spoiler_safety():
    romance = title(description="PLOT_CANARY murderer reveal")
    other = title("mu:2", title="Other", genres=["Action"], tropes=[])
    profile = TasteProfile(
        preferred_genres=["Romance"], preferred_tropes=["Slow Burn"], novelty_weight=1
    )
    ranked = rank_titles([other, romance], profile)
    assert ranked[0].title.id == romance.id
    assert ranked[0].score == pytest.approx(sum(ranked[0].signals.values()))
    assert "PLOT_CANARY" not in str(ranked[0].reasons)
    assert "%" not in str(ranked[0].reasons)
    assert rank_titles([romance], profile, {romance.id: "dislike"}) == []
    seen = rank_titles([romance], profile, {romance.id: "completed"})[0]
    assert seen.signals["novelty"] < ranked[0].signals["novelty"]
    assert rank_titles([romance], profile, {romance.id: "like"})[0].signals["feedback"] > 0


@pytest.mark.parametrize(
    "rating,adult,unknown,allowed",
    [
        ("safe", False, False, True),
        ("suggestive", False, False, True),
        ("erotica", False, True, False),
        ("explicit", True, False, True),
        ("unknown", True, False, False),
        ("unknown", False, True, True),
    ],
)
def test_separate_content_controls(rating, adult, unknown, allowed):
    result = rank_titles(
        [title(content_rating=rating, genres=["Yaoi"])],
        TasteProfile(allow_adult=adult, allow_unknown=unknown),
    )
    assert bool(result) is allowed


def test_full_capacity_exclusions_never_discarded():
    profile = TasteProfile(disliked_tropes=[f"Existing {i}" for i in range(50)])
    parsed = parse_query("romance without cheating", profile, "conversation", [])
    effective = apply_query(profile, parsed)
    assert set(profile.disliked_tropes) <= set(effective.disliked_tropes)
    assert "Cheating" in effective.disliked_tropes
    assert rank_titles([title(tropes=["Cheating"])], effective) == []
    assert len(profile.disliked_tropes) == 50


@pytest.mark.parametrize(
    "query,category,excluded,positive",
    [
        ("BL without sexual assault", "bl", "Sexual Assault", None),
        ("no BL please, recommend fantasy", "all", "Yaoi", "Fantasy"),
        ("romance without cheating but with found family", "all", "Cheating", "Found Family"),
    ],
)
def test_negation_scope(query, category, excluded, positive):
    parsed = parse_query(query, TasteProfile(), "conversation", [])
    assert parsed.category == category and excluded in parsed.excluded_tropes
    assert not parsed.unsupported_constraints
    if positive:
        assert positive in parsed.genres + parsed.preferred_tropes


async def test_real_graph_parallel_join_and_verification():
    catalog = TestCatalog([title()])
    engine = DiscoveryEngine(catalog)
    result = await engine.run(
        '"Fixture Story"', TasteProfile(), mode="title_finder", thread_id="user-thread"
    )
    assert catalog.peak == 2
    assert len(result.items) == 1 and result.route == "title_finder"
    assert result.thread_id == "user-thread" and result.evidence
    assert "not a confirmed" in result.message
    assert "lexical_overlap" in result.items[0].signals
    assert {"lexical", "descriptive", "verify", "fallback", "rank"} <= set(
        engine.graph.get_graph().nodes
    )
    await engine.close()


async def test_graph_fallback_reverifies_and_keeps_controls():
    blocked = title(tropes=["Sexual Assault"], genres=["Yaoi"])
    catalog = TestCatalog([blocked])
    engine = DiscoveryEngine(catalog)
    result = await engine.run(
        "BL without sexual assault", TasteProfile(allow_adult=True, allow_unknown=True)
    )
    assert result.items == [] and len(catalog.calls) == 2
    assert all(c[1] == "bl" for c in catalog.calls)
    assert any("fallback" in w for w in result.warnings)
    catalog.details[blocked.id] = title("mu:99")
    result = await engine.run("Fixture Story", TasteProfile())
    assert result.items == []
    await engine.close()


async def test_detail_new_dislike_and_adult_evidence_cannot_escape():
    catalog = TestCatalog([title()])
    catalog.details["mu:1"] = title(content_rating="explicit")
    engine = DiscoveryEngine(catalog)
    result = await engine.run("Fixture Story", TasteProfile())
    assert not result.items
    assert any("verification" in w for w in result.warnings)
    await engine.close()


async def test_three_turn_followup_and_restart_state_handoff():
    catalog = TestCatalog([title(genres=["Yaoi"], tropes=["Cheating"])])
    engine = DiscoveryEngine(catalog)
    history = [
        {"role": "user", "content": "BL without cheating"},
        {"role": "user", "content": "more"},
    ]
    result = await engine.run("more", TasteProfile(), history=history)
    assert not result.items and all(c[1] == "bl" for c in catalog.calls)
    state = engine.state_handoff("more", result, history)
    # Recreate engine to prove there is no process-local memory dependency.
    await engine.close()
    engine = DiscoveryEngine(catalog)
    result = await engine.run("more", TasteProfile(), history=[{"role": "state", "state": state}])
    assert not result.items and all(c[1] == "bl" for c in catalog.calls)
    assert "Cheating" in state["plan"]["excluded_tropes"]
    await engine.close()


async def test_unknown_exclusion_clarifies_without_provider_calls():
    catalog = TestCatalog([title()])
    engine = DiscoveryEngine(catalog)
    result = await engine.run("BL without interplanetary tractors", TasteProfile())
    assert result.route == "clarify" and not result.items and catalog.calls == []
    assert result.warnings
    await engine.close()


async def test_provider_errors_are_bounded_and_do_not_leak():
    catalog = TestCatalog()
    catalog.fail_search = True
    engine = DiscoveryEngine(catalog)
    result = await engine.run("Fixture Story", TasteProfile())
    assert result.items == [] and len(catalog.calls) == 4
    assert "PRIVATE_PROVIDER_PAYLOAD" not in result.model_dump_json()
    await engine.close()


def png(text=None):
    image = Image.new("RGB", (900, 200), "white")
    if text:
        draw = ImageDraw.Draw(image)
        draw.text((40, 60), text, fill="black", font=ImageFont.load_default(size=60))
    buffer = io.BytesIO()
    image.save(buffer, format="PNG")
    return buffer.getvalue()


def test_image_validation():
    validate_image(png(), "image/png")
    for data, mime in [
        (b"fake", "image/png"),
        (png(), "image/jpeg"),
        (b"a" * (5 * 1024 * 1024 + 1), "image/png"),
    ]:
        with pytest.raises(ValueError):
            validate_image(data, mime)


async def test_ocr_image_constraints_and_blank_abstention(monkeypatch):
    monkeypatch.setattr(workflow.shutil, "which", lambda _: "/test/tesseract")

    async def ocr(data):
        return "Fixture Story"

    monkeypatch.setattr(workflow, "extract_text", ocr)
    engine = DiscoveryEngine(TestCatalog([title(tropes=["Cheating"])]))
    result = await engine.identify_image(png(), "image/png", "no cheating", TasteProfile())
    assert not result.items and result.route == "image_unidentified"

    async def blank(data):
        return ""

    monkeypatch.setattr(workflow, "extract_text", blank)
    result = await engine.identify_image(png(), "image/png", "Fixture Story", TasteProfile())
    assert result.route == "image_unidentified" and not result.items
    await engine.close()


async def test_vision_constraints_and_unavailable_are_honest(monkeypatch):
    monkeypatch.setattr(workflow.shutil, "which", lambda _: None)
    engine = DiscoveryEngine(TestCatalog([title(tropes=["Cheating"])]))
    result = await engine.identify_image(png(), "image/png", "", TasteProfile())
    assert result.route == "image_unavailable"
    engine.models.enabled = True
    engine.models.vision_model = "fixture-vision"

    async def vision(*args):
        return VisionClues(
            candidate_titles=["Fixture Story"],
            visible_text="Fixture Story",
            visual_description="Title card",
        )

    monkeypatch.setattr(engine.models, "vision", vision)
    result = await engine.identify_image(png(), "image/png", "no cheating", TasteProfile())
    assert result.items == []
    await engine.close()


@pytest.mark.skipif(not shutil.which("tesseract"), reason="Optional local OCR binary not installed")
async def test_real_tesseract_on_own_text_card_and_blank():
    # Original text-only card, not manga art and not a manga-panel benchmark.
    text = await extract_text(png("Fixture Story"))
    assert "fixture" in text.lower() and "story" in text.lower()
    assert not (await extract_text(png())).strip()


async def test_structured_model_is_grounded_and_reports_usage(monkeypatch, respx_mock):
    monkeypatch.setenv("AI_BASE_URL", "http://local-model/v1")
    monkeypatch.setenv("AI_MODEL", "fixture-model")
    gateway = ModelGateway()
    plan = parse_query("romance without cheating", TasteProfile(), "conversation", [])
    malicious = plan.model_copy(
        update={
            "search_terms": ["Invented Title"],
            "category": "bl",
            "excluded_tropes": [],
            "genres": ["Horror"],
        }
    )
    respx_mock.post("http://local-model/v1/chat/completions").mock(
        return_value=httpx.Response(
            200,
            json={
                "choices": [{"message": {"content": malicious.model_dump_json()}}],
                "usage": {"prompt_tokens": 9, "completion_tokens": 7},
            },
        )
    )
    usages = []
    monkeypatch.setattr("app.ai.models.record_model_usage", lambda *a: usages.append(a))
    parsed = await gateway.parse("romance without cheating", plan)
    assert parsed.category == "all" and "Cheating" in parsed.excluded_tropes
    assert "Horror" not in parsed.genres and "Invented Title" not in parsed.search_terms
    assert usages == [("fixture-model", 9, 7)]


def test_quoted_title_negation_is_not_instruction():
    parsed = parse_query('"No Game No Life"', TasteProfile(), "title_finder", [])
    assert parsed.search_terms == ["No Game No Life"] and parsed.route == "title_finder"


async def test_explicit_genre_rechecked_after_provider_retrieval():
    catalog = TestCatalog([title(genres=["Action"])])
    engine = DiscoveryEngine(catalog)
    result = await engine.run("recommend romance", TasteProfile())
    assert result.items == []
    assert any("verification" in w for w in result.warnings)
    await engine.close()


async def test_compact_feedback_prevents_candidate_verification():
    catalog = TestCatalog([title()])
    engine = DiscoveryEngine(catalog)
    result = await engine.run(
        "Fixture Story",
        TasteProfile(),
        history=[{"role": "feedback", "signals": {"mu:1": "not_interested"}}],
    )
    assert not result.items
    await engine.close()


async def test_persistent_plan_survives_twelve_turns_and_never_serializes():
    catalog = TestCatalog([title(genres=["Yaoi"], tropes=["Cheating"])])
    engine = DiscoveryEngine(catalog)
    result = await engine.run("BL without cheating", TasteProfile())
    transcript = [{"role": "user", "content": "BL without cheating"}]
    for _ in range(13):
        result = await engine.run(
            "more",
            TasteProfile(),
            history=[
                {"role": "discovery_state", "plan": result.memory},
                {"role": "feedback", "signals": {}},
                *transcript[-16:],
            ],
        )
        transcript.extend(
            [{"role": "user", "content": "more"}, {"role": "assistant", "content": result.message}]
        )
        assert not result.items and result.memory["category"] == "bl"
        assert "Cheating" in result.memory["excluded_tropes"]
        assert "memory" not in result.model_dump() and "memory" not in result.model_dump_json()
    reset = await engine.run(
        "recommend fantasy",
        TasteProfile(),
        history=[{"role": "discovery_state", "plan": result.memory}],
    )
    assert reset.memory["category"] == "all" and reset.memory["excluded_tropes"] == []
    await engine.close()


def test_invalid_persistent_plan_is_ignored_defensively():
    parsed = parse_query(
        "more",
        TasteProfile(),
        "conversation",
        [{"role": "discovery_state", "plan": {"category": "invalid", "allow_adult": True}}],
    )
    assert parsed.category == "all"


async def test_semantic_signal_reranks_only_verified_eligible_titles(monkeypatch):
    from app.ai.retrieval import RetrievalSignals

    catalog = TestCatalog([title("mu:1", title="A Fixture"), title("mu:2", title="Z Fixture")])
    engine = DiscoveryEngine(catalog)

    async def score(query, candidates):
        return RetrievalSignals({"mu:1": 0.0, "mu:2": 1.0}, "embedding_cosine_local")

    monkeypatch.setattr(engine.retriever, "score", score)
    result = await engine.run("Fixture", TasteProfile())
    assert [r.title.id for r in result.items] == ["mu:2", "mu:1"]
    assert result.items[0].signals["semantic_cosine"] == 2.0
    assert result.items[0].score == pytest.approx(sum(result.items[0].signals.values()))
    catalog.details["mu:2"] = title("mu:2", content_rating="explicit")
    result = await engine.run("Fixture", TasteProfile())
    assert [r.title.id for r in result.items] == ["mu:1"]
    await engine.close()


async def test_timeout_keeps_persistent_constraints(monkeypatch):
    engine = DiscoveryEngine(TestCatalog())

    async def timeout(*args, **kwargs):
        raise TimeoutError

    monkeypatch.setattr(engine.graph, "ainvoke", timeout)
    result = await engine.run("BL without cheating", TasteProfile())
    assert not result.items and result.memory["category"] == "bl"
    assert "Cheating" in result.memory["excluded_tropes"]
    await engine.close()
