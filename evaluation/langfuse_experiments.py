"""Publish/run reproducible synthetic strategy comparisons in a configured Langfuse project.

Explicitly opt in: uv run python -m evaluation.langfuse_experiments
Only original synthetic inputs are uploaded; no private reading history.
"""

import os

from langfuse import Evaluation, Langfuse

from evaluation.cases import CASES
from evaluation.run import evaluate_case
from evaluation.strategies import CASES as DISCOVERY_CASES
from evaluation.strategies import evaluate_case as evaluate_strategy


def main():
    if not os.getenv("LANGFUSE_PUBLIC_KEY") or not os.getenv("LANGFUSE_SECRET_KEY"):
        raise SystemExit("Langfuse credentials missing; no experiment was uploaded or run.")
    client = Langfuse(timeout=15)
    data = [
        {
            "input": case,
            "expected_output": case["relevance"],
            "metadata": {"scope": "synthetic regression", "dataset_version": "1"},
        }
        for case in CASES
    ]

    def quality(*, output, **kwargs):
        return [
            Evaluation(name="ndcg_at_5", value=output["ndcg_at_5"]),
            Evaluation(name="mrr", value=output["reciprocal_rank"]),
            Evaluation(name="constraint_violations", value=len(output["violations"])),
            Evaluation(name="latency_ms", value=output["latency_ms"]),
            Evaluation(name="grounded_ids", value=int(not output["ungrounded_ids"])),
            Evaluation(name="spoiler_safe", value=int(not output["spoiler_leak"])),
        ]

    try:
        for strategy in ("popularity", "hybrid"):

            def task(*, item, _strategy=strategy, **kwargs):
                return evaluate_case(item["input"], _strategy)

            result = client.run_experiment(
                name=f"obsessia-ranking-v1-{strategy}",
                data=data,
                task=task,
                evaluators=[quality],
                max_concurrency=1,
                description="Original synthetic fixtures; not real-world quality claims",
            )
            print(result.format())
        # Compare actual graph orchestration to a direct lexical strategy on the same fixtures.
        # Live semantic strategies are tested separately only when a model endpoint is configured.
        discovery_data = [
            {"input": case, "expected_output": case["relevance"]} for case in DISCOVERY_CASES
        ]

        def discovery_quality(*, output, **kwargs):
            scores = [
                Evaluation(name="constraint_violations", value=len(output["violations"])),
                Evaluation(name="tool_calls", value=output["tool_calls"]),
                Evaluation(name="latency_ms", value=output["latency_ms"]),
            ]
            if output["ndcg_at_5"] is not None:
                scores.append(Evaluation(name="ndcg_at_5", value=output["ndcg_at_5"]))
            return scores

        for strategy in ("direct_lexical", "verified_graph"):

            async def discovery_task(*, item, _strategy=strategy, **kwargs):
                return await evaluate_strategy(item["input"], _strategy)

            result = client.run_experiment(
                name=f"obsessia-discovery-v1-{strategy}",
                data=discovery_data,
                task=discovery_task,
                evaluators=[discovery_quality],
                max_concurrency=1,
                description="Original synthetic retrieval/agent fixtures; no model/network catalog calls",
            )
            print(result.format())
    finally:
        client.flush()


if __name__ == "__main__":
    main()
