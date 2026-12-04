"""Bounded real catalog identification probe; all failures remain in the denominator."""

import argparse
import asyncio
import json
import time
import unicodedata
from datetime import UTC, datetime
from pathlib import Path

from app.catalog.service import CatalogService

from evaluation.metrics import percentile


def normalized(text: str) -> str:
    return "".join(c for c in unicodedata.normalize("NFKD", text).casefold() if c.isalnum())


def matches_expected(title, case: dict) -> bool:
    """Use known source IDs; otherwise require both alias and publication kind."""
    if normalized(title.kind) != normalized(case["type"]):
        return False
    if "expected_id" in case:
        return any(
            s.provider == "MangaUpdates" and s.id == str(case["expected_id"]) for s in title.sources
        )
    expected = {normalized(t) for t in case["expected_titles"]}
    return bool(expected & {normalized(s) for s in [title.title, *title.alternative_titles]})


async def run(limit: int, bl_category: bool = False) -> dict:
    cases = json.loads(Path(__file__).with_name("catalog.json").read_text())["cases"][:limit]
    if bl_category:
        cases = [case for case in cases if case["bl"]]
    catalog = CatalogService()
    results = []
    try:
        for case in cases:
            start = time.perf_counter()
            error = None
            warnings = []
            titles = []
            try:
                result = await catalog.search(
                    query=case["query"], category="bl" if bl_category else "all", limit=10
                )
                warnings = result.warnings
                titles = result.items
                if not result.sources:
                    error = "ProviderUnavailable"
            except Exception as exc:
                error = type(exc).__name__
            ranks = [i + 1 for i, t in enumerate(titles) if matches_expected(t, case)]
            results.append(
                {
                    "case": case["key"],
                    "bl": case["bl"],
                    "stratum": case["stratum"],
                    "rank": min(ranks) if ranks else None,
                    "returned": len(titles),
                    "ids": [t.id for t in titles],
                    "latency_ms": round((time.perf_counter() - start) * 1000, 2),
                    "error": error,
                    "warnings": warnings,
                }
            )
            # MCP provider has its own global limiter; keep research deliberately gentle too.
            await asyncio.sleep(1)
    finally:
        await catalog.close()
    total = len(results)

    def summary(rows):
        n = len(rows)
        return {
            "cases": n,
            "top_1_accuracy": sum(r["rank"] == 1 for r in rows) / n if n else None,
            "recall_at_10": sum(r["rank"] is not None for r in rows) / n if n else None,
            "mrr": sum(1 / r["rank"] if r["rank"] else 0 for r in rows) / n if n else None,
            "errors": sum(r["error"] is not None for r in rows),
        }

    return {
        "measured_at": datetime.now(UTC).isoformat(),
        "scope": "live editorial title sample",
        "category": "bl" if bl_category else "all",
        "note": "Bounded page coverage, not full catalog coverage. Errors count as misses. Known source IDs required; otherwise alias and kind matching can still be ambiguous.",
        "model_cost_usd": 0,
        "model_tokens": 0,
        "summary": summary(results),
        "bl_summary": summary([r for r in results if r["bl"]]),
        "tool_response_rate": sum(r["error"] is None for r in results) / total,
        "p95_latency_ms": percentile([r["latency_ms"] for r in results], 0.95),
        "results": results,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--limit", type=int, default=6, choices=range(1, 20))
    parser.add_argument("--output", type=Path, default=Path("evaluation/results/live.json"))
    parser.add_argument(
        "--bl-category", action="store_true", help="Probe BL cases through the BL category union"
    )
    args = parser.parse_args()
    report = asyncio.run(run(args.limit, args.bl_category))
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(report, indent=2) + "\n")
    print(json.dumps({k: v for k, v in report.items() if k != "results"}, indent=2))


if __name__ == "__main__":
    main()
