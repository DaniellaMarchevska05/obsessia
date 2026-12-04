import pytest

from evaluation.metrics import ndcg_at_k, percentile, recall_at_k, reciprocal_rank


def test_ranking_metrics_known_examples():
    assert reciprocal_rank(["b", "a"], {"a"}) == 0.5
    assert recall_at_k(["b", "a"], {"a", "c"}) == 0.5
    assert ndcg_at_k(["a", "b"], {"a": 3, "b": 1}) == 1
    assert 0 < ndcg_at_k(["b", "a"], {"a": 3, "b": 1}) < 1
    assert ndcg_at_k(["a", "a"], {"a": 3}) == 1
    assert reciprocal_rank([], {"a"}) == 0
    assert recall_at_k([], set()) == 0
    assert ndcg_at_k([], {}) == 0
    assert percentile([], 0.95) is None
    assert percentile([1, 5, 2, 4, 3], 0.95) == 5


def test_ranker_regression_gate():
    from evaluation.run import run

    result = run()
    assert result["passed"], result["summary"]


@pytest.mark.parametrize("quantile,expected", [(0.5, 2), (1, 4)])
def test_percentile_nearest_rank(quantile, expected):
    assert percentile([1, 2, 3, 4], quantile) == expected
