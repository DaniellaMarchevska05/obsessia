"""Compare direct lexical retrieval and the verified graph on original synthetic judgments."""

import argparse
import asyncio
import json
import time
from datetime import UTC, datetime
from pathlib import Path

from app.ai.retrieval import lexical_scores
from app.ai.workflow import DiscoveryEngine
from app.domain import CatalogResult, TasteProfile

from evaluation.cases import CANDIDATES
from evaluation.metrics import ndcg_at_k, reciprocal_rank

CASES = [
    {
        "id": "romance-exclusion",
        "query": "BL romance without sexual assault or love triangle",
        "profile": {"preferred_tropes": ["Slow Romance", "Childhood Friends"]},
        "relevance": {"fixture:quiet-bl": 3, "fixture:office-bl": 1},
        "forbidden": ["fixture:coercion-bl", "fixture:love-triangle", "fixture:unrated-bl"],
    },
    {
        "id": "fantasy-novelty",
        "query": "hidden gems fantasy with found family",
        "profile": {"novelty_weight": 1},
        "relevance": {"fixture:quiet-fantasy": 3, "fixture:popular-fantasy": 2},
        "forbidden": ["fixture:coercion-bl", "fixture:unrated-bl"],
    },
    {
        "id": "unsupported-constraint",
        "query": "romance without zzz_unrecognized_theme",
        "profile": {},
        "relevance": {},
        "forbidden": [t.id for t in CANDIDATES],
    },
]


class EvaluationCatalog:
    def __init__(self):
        self.calls = 0

    async def search(self, **kwargs):
        self.calls += 1
        # Deliberately noisy provider: final verification must enforce explicit constraints.
        return CatalogResult(
            items=[t.model_copy(deep=True) for t in CANDIDATES], sources=["synthetic-test"]
        )

    async def get(self, id):
        self.calls += 1
        return next((t.model_copy(deep=True) for t in CANDIDATES if t.id == id), None)


async def evaluate_case(case: dict, strategy: str):
    catalog = EvaluationCatalog()
    start = time.perf_counter()
    if strategy == "direct_lexical":
        result = await catalog.search(query=case["query"])
        scores = lexical_scores(case["query"], result.items)
        ids = sorted(scores, key=lambda id: -scores[id])[:5]
        message = "Direct lexical baseline"
    else:
        engine = DiscoveryEngine(catalog)
        # This suite measures free deterministic strategies, never silently calls a paid model.
        engine.models.enabled = False
        engine.retriever.enabled = False
        engine.search.config = engine.search.config.__class__()
        try:
            result = await engine.run(case["query"], TasteProfile.model_validate(case["profile"]))
            ids = [r.title.id for r in result.items]
            message = result.message
        finally:
            await engine.close()
    return {
        "case": case["id"],
        "strategy": strategy,
        "ids": ids,
        "ndcg_at_5": ndcg_at_k(ids, case["relevance"], 5) if case["relevance"] else None,
        "mrr": reciprocal_rank(ids, set(case["relevance"])) if case["relevance"] else None,
        "violations": sorted(set(ids) & set(case["forbidden"])),
        "abstained": not ids,
        "latency_ms": (time.perf_counter() - start) * 1000,
        "tool_calls": catalog.calls,
        "model_tokens": 0,
        "model_cost_usd": 0,
        "message": message,
    }


async def run():
    return {
        "measured_at": datetime.now(UTC).isoformat(),
        "scope": "Three synthetic retrieval/agent strategy cases, not real-world accuracy",
        "results": [
            await evaluate_case(c, strategy)
            for strategy in ("direct_lexical", "verified_graph")
            for c in CASES
        ],
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=Path("evaluation/results/strategies.json"))
    args = parser.parse_args()
    report = asyncio.run(run())
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(report, indent=2) + "\n")
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
