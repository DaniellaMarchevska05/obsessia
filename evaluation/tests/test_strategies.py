import pytest

from evaluation.strategies import CASES, evaluate_case


@pytest.mark.asyncio
@pytest.mark.parametrize("case", CASES, ids=[c["id"] for c in CASES])
async def test_verified_discovery_strategy_respects_noisy_provider_constraints(case):
    result = await evaluate_case(case, "verified_graph")
    assert not result["violations"]
    if case["relevance"]:
        assert result["ndcg_at_5"] >= 0.8
        assert result["mrr"] == 1
    else:
        assert result["abstained"]
        assert result["tool_calls"] == 0
