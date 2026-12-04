"""Actual LangGraph routing, parallel bounded retrieval, verification and fallback.

The API persists user-scoped transcript/state in its database and supplies it to
run(). This engine retains no conversation or user state between requests.
"""

import asyncio
import operator
import os
import re
import shutil
from typing import Annotated, TypedDict

from app.catalog.mcp_client import MCPConfig, MCPConnection, structured
from app.catalog.normalize import deduplicate, key, safe_url
from app.catalog.service import CatalogService, category_matches
from app.domain import CatalogResult, DiscoveryResult, Recommendation, TasteProfile, Title
from app.observability import operation
from langgraph.graph import END, START, StateGraph

from .images import extract_text, validate_image
from .models import ModelGateway
from .parsing import GENRES, ParsedQuery, apply_query, parse_query
from .ranking import permitted, rank_titles
from .retrieval import CandidateRetriever


class State(TypedDict, total=False):
    query: str
    mode: str
    thread_id: str | None
    history: list[dict]
    profile: TasteProfile
    plan: ParsedQuery
    feedback: dict[str, str]
    round: int
    lexical: list[Title]
    descriptive: list[Title]
    verified: list[Title]
    items: list[Recommendation]
    retrieval_scores: dict[str, float]
    retrieval_strategy: str
    warnings: Annotated[list[str], operator.add]
    evidence: Annotated[list[str], operator.add]
    result: DiscoveryResult


class DiscoveryEngine:
    def __init__(self, catalog: CatalogService):
        self.catalog = catalog
        self.models = ModelGateway()
        self.retriever = CandidateRetriever()
        self.search = MCPConnection(MCPConfig.from_env("SEARCH"), "Web search", timeout=12)
        self.search_tool = os.getenv("SEARCH_MCP_TOOL", "search")
        self._slots = asyncio.Semaphore(3)
        self._ocr_slots = asyncio.Semaphore(1)
        graph = StateGraph(State)
        for name, node in [
            ("parse", self._parse),
            ("lexical", self._lexical),
            ("descriptive", self._descriptive),
            ("verify", self._verify),
            ("fallback", self._fallback),
            ("rank", self._rank),
            ("respond", self._respond),
        ]:
            graph.add_node(name, node)
        graph.add_edge(START, "parse")
        # Both retrieval nodes run in the same graph superstep; the join waits for both.
        graph.add_conditional_edges(
            "parse",
            lambda s: ["respond"] if s["plan"].route == "clarify" else ["lexical", "descriptive"],
        )
        graph.add_edge(["lexical", "descriptive"], "verify")
        graph.add_conditional_edges(
            "verify", lambda s: "fallback" if not s["verified"] and s["round"] < 1 else "rank"
        )
        graph.add_edge("fallback", "lexical")
        graph.add_edge("fallback", "descriptive")
        graph.add_edge("rank", "respond")
        graph.add_edge("respond", END)
        self.graph = graph.compile()

    def capabilities(self) -> dict:
        return {
            "vision": self.models.vision_available,
            "ocr": bool(shutil.which("tesseract")),
            "structured_parsing": self.models.parsing_available,
            "web_search": self.search.config.configured,
            "semantic_search": self.retriever.enabled,
            "vector_store": bool(self.retriever.enabled and self.retriever.qdrant_url),
            "workflow": "langgraph",
            "deterministic_fallback": True,
        }

    async def _parse(self, state: State):
        plan = parse_query(state["query"], state["profile"], state["mode"], state["history"])
        warnings = (
            ["Unsupported exclusion: please describe it using a more specific catalog tag."]
            if plan.unsupported_constraints
            else []
        )
        if self.models.parsing_available:
            try:
                plan = await self.models.parse(state["query"], plan)
            except Exception:
                warnings.append(
                    "Structured model parsing unavailable; used deterministic lexical parsing."
                )
        feedback = {}
        for entry in state["history"][-20:]:
            if entry.get("role") == "feedback" and isinstance(entry.get("signals"), dict):
                feedback.update(
                    {
                        k: v
                        for k, v in entry["signals"].items()
                        if isinstance(k, str) and isinstance(v, str)
                    }
                )
            if entry.get("role") in {"feedback", "library"} and isinstance(
                entry.get("title_id"), str
            ):
                signal = entry.get("signal") or entry.get("status")
                if isinstance(signal, str):
                    feedback[entry["title_id"]] = signal
        return {
            "plan": plan,
            "profile": apply_query(state["profile"], plan),
            "round": 0,
            "feedback": feedback,
            "warnings": warnings,
        }

    async def _retrieve(self, state: State, descriptive: bool):
        plan = state["plan"]
        terms = plan.search_terms[:2]
        if not terms:
            terms = [""]
        # Duplicate empty-query browse is wasteful; only lexical branch performs it.
        if descriptive and not any(terms):
            return {"descriptive": []}

        async def retrieve(term):
            async with self._slots:
                async with asyncio.timeout(85):
                    kwargs = {
                        "query": term,
                        "category": plan.category,
                        "hidden_gems": plan.hidden_gems,
                        "limit": 12,
                    }
                    if hasattr(self.catalog, "retrieve"):
                        genres = (
                            plan.genres
                            or [g for g in state["profile"].preferred_genres if g in GENRES][:2]
                        )
                        # Do not constrain title finding with unrelated profile genre preferences.
                        if plan.route == "title_finder":
                            genres = []
                        return await self.catalog.retrieve(
                            **kwargs,
                            search_type="description" if descriptive else "title",
                            filters={"genres": genres},
                        )
                    return await self.catalog.search(**kwargs)

        results = await asyncio.gather(*(retrieve(t) for t in terms), return_exceptions=True)
        titles, warnings = [], []
        for result in results:
            if isinstance(result, CatalogResult):
                titles.extend(result.items)
                warnings.extend(result.warnings)
            else:
                warnings.append("A retrieval branch was unavailable; other branches continued.")
        return {"descriptive" if descriptive else "lexical": titles[:24], "warnings": warnings}

    async def _lexical(self, state):
        return await self._retrieve(state, False)

    async def _descriptive(self, state):
        return await self._retrieve(state, True)

    async def _verify(self, state: State):
        candidates = deduplicate(state.get("lexical", []) + state.get("descriptive", []))
        # Preliminary ranking bounds detail work while respecting exclusions first.
        ranked = rank_titles(
            candidates, state["profile"], state["feedback"], state["plan"].hidden_gems, 24
        )
        retrieval = await self.retriever.score(state["query"], [r.title for r in ranked])
        ranked.sort(
            key=lambda r: (-r.score - 2.0 * retrieval.scores.get(r.title.id, 0), r.title.id)
        )
        ranked = ranked[:6]

        async def verify(title):
            async with self._slots:
                async with asyncio.timeout(75):
                    get = getattr(self.catalog, "verify", self.catalog.get)
                    resolved = await get(title.id)
                    if resolved is None or resolved.id != title.id or not resolved.sources:
                        return None
                    if not permitted(resolved, state["profile"], state["feedback"]):
                        return None
                    if not category_matches(resolved, state["plan"].category):
                        return None
                    observed_genres = {key(g) for g in resolved.genres}
                    if any(key(g) not in observed_genres for g in state["plan"].genres):
                        return None
                    return resolved

        results = await asyncio.gather(*(verify(r.title) for r in ranked), return_exceptions=True)
        verified = [r for r in results if isinstance(r, Title)]
        warnings = list(retrieval.warnings)
        if len(verified) < len(ranked):
            warnings.append(
                "Some candidates failed identity, source, or content verification and were omitted."
            )
        if candidates and not ranked:
            warnings.append(
                "Retrieved candidates were excluded by your content controls or dislikes; no controls were relaxed."
            )
        return {
            "verified": verified,
            "retrieval_scores": retrieval.scores,
            "retrieval_strategy": retrieval.strategy,
            "warnings": warnings,
            "evidence": [
                f"Verified catalog identity: {t.id}; source: {s.url}"
                for t in verified
                for s in t.sources
            ],
        }

    async def _fallback(self, state: State):
        plan = state["plan"].model_copy(deep=True)
        warnings, evidence = (
            ["No verified eligible matches on the first pass; tried one bounded fallback."],
            [],
        )
        terms = []
        if self.search.config.configured:
            try:
                data = structured(
                    await self.search.call(self.search_tool, {"query": state["query"][:400]})
                )
                for result in data.get("results", [])[:3]:
                    if isinstance(result, dict) and isinstance(result.get("title"), str):
                        terms.append(result["title"][:160])
                        url = safe_url(result.get("url"))
                        if url:
                            evidence.append(f"Search lead only, not identification evidence: {url}")
            except Exception:
                warnings.append("Optional web search unavailable; used local query refinement.")
        if not terms:
            for term in plan.search_terms[:2]:
                words = [w for w in re.findall(r"[^\W_]+", term) if len(w) > 2]
                if words:
                    terms.append(" ".join(words[:3]))
        plan.search_terms = list(dict.fromkeys(terms))[:2]
        # All content/dislike/category controls and explicit genre constraints remain.
        return {
            "plan": plan,
            "round": state["round"] + 1,
            "warnings": warnings,
            "evidence": evidence,
        }

    def _rank(self, state: State):
        items = rank_titles(
            state["verified"],
            state["profile"],
            state["feedback"],
            state["plan"].hidden_gems,
            12,
        )
        strategy = state.get("retrieval_strategy", "lexical")
        for item in items:
            weighted = 2.0 * state.get("retrieval_scores", {}).get(item.title.id, 0)
            item.signals[
                "semantic_cosine" if strategy.startswith("embedding") else "lexical_overlap"
            ] = weighted
            item.score = round(item.score + weighted, 6)
        items.sort(key=lambda r: (-r.score, key(r.title.title), r.title.id))
        return {"items": items}

    def _respond(self, state: State):
        items = state.get("items", [])
        route = state["plan"].route
        if route == "clarify":
            message = (
                "I could not reliably interpret an exclusion. Please name the specific trope to avoid."
                if state["plan"].unsupported_constraints
                else "Tell me a title, genre, trope, or a few details you remember."
            )
        elif not items:
            message = "I could not verify an eligible catalog match. Try a title fragment or adjust your explicit taste controls."
        elif route == "title_finder":
            message = "These are verified catalog candidates, not a confirmed identification. Compare the titles and source links."
        else:
            message = "These catalog titles match the available metadata and your preferences. Scores are ranking signals, not enjoyment probabilities."
        return {
            "result": DiscoveryResult(
                message=message,
                items=items,
                warnings=list(dict.fromkeys(state.get("warnings", []))),
                thread_id=state.get("thread_id"),
                route=route,
                memory=state["plan"].model_dump(),
                evidence=list(dict.fromkeys(state.get("evidence", [])))[:24],
            )
        }

    async def run(
        self,
        query: str,
        profile: TasteProfile,
        mode: str = "conversation",
        thread_id: str | None = None,
        history: list[dict] | None = None,
    ) -> DiscoveryResult:
        if mode not in {"conversation", "title_finder"}:
            raise ValueError("Unsupported discovery mode")
        with operation("discovery.run", kind="agent"):
            try:
                async with asyncio.timeout(180):
                    state = await self.graph.ainvoke(
                        {
                            "query": query[:2000],
                            "mode": mode,
                            "thread_id": thread_id,
                            "profile": profile.model_copy(deep=True),
                            "history": (history or [])[-20:],
                            "warnings": [],
                            "evidence": [],
                        },
                        config={"recursion_limit": 16},
                    )
                return state["result"]
            except TimeoutError:
                return DiscoveryResult(
                    message="Discovery timed out before it could verify eligible matches.",
                    warnings=["The bounded provider request budget expired. Please try again."],
                    thread_id=thread_id,
                    route=mode,
                    memory=parse_query(query, profile, mode, (history or [])[-20:]).model_dump(),
                )

    @staticmethod
    def state_handoff(
        query: str, result: DiscoveryResult, history: list[dict] | None = None
    ) -> dict:
        """Optional compact DB handoff; API must scope storage and history by user."""
        plan = parse_query(
            query,
            TasteProfile(),
            "title_finder" if result.route == "title_finder" else "conversation",
            history or [],
        )
        return {
            "version": 1,
            "query": query[:2000],
            "route": result.route,
            "candidate_ids": [r.title.id for r in result.items[:12]],
            "thread_id": result.thread_id,
            "plan": plan.model_dump(),
        }

    async def identify_image(
        self, image: bytes, mime_type: str, query: str, profile: TasteProfile
    ) -> DiscoveryResult:
        validate_image(image, mime_type)
        warnings, clues = [], []
        with operation("discovery.image", kind="agent"):
            if shutil.which("tesseract"):
                try:
                    async with self._ocr_slots:
                        text = await extract_text(image)
                    clues.extend(
                        line.strip()[:160]
                        for line in text.splitlines()
                        if len(key(line)) >= 3 and any(c.isalpha() for c in line)
                    )
                except Exception:
                    warnings.append("Local OCR was unavailable or could not read this image.")
            if self.models.vision_available:
                try:
                    result = await self.models.vision(image, mime_type, query)
                    clues = result.candidate_titles + clues
                    if not clues and result.visible_text.strip():
                        clues.append(result.visible_text[:160])
                except Exception:
                    warnings.append(
                        "Configured vision provider unavailable; no visual identification was assumed."
                    )
            if not self.capabilities()["ocr"] and not self.models.vision_available:
                return DiscoveryResult(
                    message="Image identification unavailable: configure a vision provider or install Tesseract OCR.",
                    warnings=["No visual analysis was performed."],
                    route="image_unavailable",
                )
            clues = list(dict.fromkeys(c for c in clues if c.strip()))[:2]
            if not clues:
                return DiscoveryResult(
                    message="I could not read a reliable title clue from this image.",
                    warnings=warnings + ["No image identification was made."],
                    route="image_unidentified",
                )
            result = await self.run(
                ". ".join([query[:1000], " ".join(f'"{c}"' for c in clues)]),
                profile,
                mode="title_finder",
            )
            result.route = "image_candidates" if result.items else "image_unidentified"
            result.message = (
                "These are catalog candidates retrieved from image clues, not a confirmed image identification."
                if result.items
                else "Image clues did not produce an eligible, verified catalog candidate."
            )
            result.warnings = (
                warnings
                + result.warnings
                + ["OCR/vision clues can be wrong; compare candidates with the original image."]
            )
            result.evidence = [
                "Image clues came from actual OCR or configured vision analysis."
            ] + result.evidence
            return result

    async def close(self):
        await self.search.close()
