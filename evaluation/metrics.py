"""Small auditable ranking metrics, shared by local CI and Langfuse experiments."""

import math
from collections.abc import Sequence


def reciprocal_rank(ids: Sequence[str], relevant: set[str]) -> float:
    return next((1.0 / (i + 1) for i, item in enumerate(ids) if item in relevant), 0.0)


def recall_at_k(ids: Sequence[str], relevant: set[str], k: int = 10) -> float:
    return len(set(ids[:k]) & relevant) / len(relevant) if relevant else 0.0


def ndcg_at_k(ids: Sequence[str], relevance: dict[str, int], k: int = 10) -> float:
    # Duplicate predictions receive zero additional gain, rather than gaming the metric.
    seen: set[str] = set()
    gains = []
    for i, item in enumerate(ids[:k]):
        value = relevance.get(item, 0) if item not in seen else 0
        seen.add(item)
        gains.append((2**value - 1) / math.log2(i + 2))
    ideal = sum(
        (2**value - 1) / math.log2(i + 2)
        for i, value in enumerate(sorted(relevance.values(), reverse=True)[:k])
    )
    return sum(gains) / ideal if ideal else 0.0


def percentile(values: Sequence[float], quantile: float) -> float | None:
    if not values:
        return None
    ordered = sorted(values)
    return ordered[max(0, math.ceil(len(ordered) * quantile) - 1)]
