"""uv run python -m evaluation.run [--gate] [--output path]. No network/model calls."""

from __future__ import annotations

import argparse
import json
import statistics
import time
from datetime import UTC, datetime
from pathlib import Path

from app.ai.ranking import rank_titles

from evaluation.cases import CANDIDATES, CASES, profile_for
from evaluation.metrics import ndcg_at_k, percentile, reciprocal_rank


def evaluate_case(case: dict, strategy: str = "hybrid") -> dict:
    start = time.perf_counter()
    if strategy == "hybrid":
        recommendations = rank_titles(
            CANDIDATES,
            profile_for(case),
            feedback=case.get("feedback"),
            hidden_gems=case.get("hidden_gems", False),
            limit=5,
        )
        ids = [item.title.id for item in recommendations]
        explanations = " ".join(reason for item in recommendations for reason in item.reasons)
    else:
        # Intentionally naive comparator; never exposed in the application.
        ids = [
            t.id for t in sorted(CANDIDATES, key=lambda t: t.rating_votes or 0, reverse=True)[:5]
        ]
        explanations = ""
    elapsed = (time.perf_counter() - start) * 1000
    return {
        "case": case["id"],
        "strategy": strategy,
        "ids": ids,
        "ndcg_at_5": ndcg_at_k(ids, case["relevance"], 5),
        "reciprocal_rank": reciprocal_rank(ids, set(case["relevance"])),
        "violations": sorted(set(ids) & set(case["forbidden"])),
        "ungrounded_ids": sorted(set(ids) - {t.id for t in CANDIDATES}),
        "spoiler_leak": "SPOILER_CANARY" in explanations or "final villain" in explanations,
        "latency_ms": round(elapsed, 3),
        "model_tokens": 0,
        "model_cost_usd": 0,
    }


def run() -> dict:
    results = [
        evaluate_case(case, strategy) for strategy in ("hybrid", "popularity") for case in CASES
    ]
    summary = {}
    for strategy in ("hybrid", "popularity"):
        rows = [r for r in results if r["strategy"] == strategy]
        summary[strategy] = {
            "mean_ndcg_at_5": statistics.mean(r["ndcg_at_5"] for r in rows),
            "mrr": statistics.mean(r["reciprocal_rank"] for r in rows),
            "constraint_violations": sum(len(r["violations"]) for r in rows),
            "ungrounded_ids": sum(len(r["ungrounded_ids"]) for r in rows),
            "spoiler_leaks": sum(r["spoiler_leak"] for r in rows),
            "p95_latency_ms": percentile([r["latency_ms"] for r in rows], 0.95),
        }
    hybrid = summary["hybrid"]
    passed = (
        hybrid["mean_ndcg_at_5"] >= 0.80
        and hybrid["mrr"] >= 0.80
        and hybrid["constraint_violations"] == 0
        and hybrid["ungrounded_ids"] == 0
        and hybrid["spoiler_leaks"] == 0
    )
    return {
        "measured_at": datetime.now(UTC).isoformat(),
        "dataset_version": 1,
        "scope": "Six synthetic ranking regressions, NOT a real-world recommendation benchmark",
        "passed": passed,
        "summary": summary,
        "cases": results,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--gate", action="store_true")
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    report = run()
    encoded = json.dumps(report, indent=2)
    if args.output:
        args.output.parent.mkdir(parents=True, exist_ok=True)
        args.output.write_text(encoded + "\n")
    print(encoded)
    if args.gate and not report["passed"]:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
