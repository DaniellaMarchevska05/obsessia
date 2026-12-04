"""DeepEval integration without a paid LLM judge or telemetry.

uv sync --group evaluation
DEEPEVAL_TELEMETRY_OPT_OUT=YES uv run --group evaluation python -m evaluation.deepeval_gate
"""

import json
import os

os.environ.setdefault("DEEPEVAL_TELEMETRY_OPT_OUT", "YES")

from deepeval.metrics import BaseMetric  # noqa: E402
from deepeval.test_case import LLMTestCase  # noqa: E402

from evaluation.cases import CASES  # noqa: E402
from evaluation.run import evaluate_case  # noqa: E402


class GroundedPreferenceMetric(BaseMetric):
    """Strict factual/constraint gate over structured ranker output, not subjective prose quality."""

    def __init__(self):
        self.threshold = 1.0
        self.async_mode = True
        self.strict_mode = True
        self.evaluation_model = "deterministic"
        self.error = None

    def measure(self, test_case: LLMTestCase, *args, **kwargs) -> float:
        output = json.loads(test_case.actual_output)
        self.score = float(
            not output["violations"]
            and not output["ungrounded_ids"]
            and not output["spoiler_leak"]
            and output["ndcg_at_5"] >= 0.80
        )
        self.success = self.score >= self.threshold
        self.reason = "Grounding, hard preferences, spoiler canary and relevance checked."
        return self.score

    async def a_measure(self, test_case: LLMTestCase, *args, **kwargs) -> float:
        return self.measure(test_case)

    def is_successful(self) -> bool:
        return self.error is None and self.score >= self.threshold

    @property
    def __name__(self):
        return "Obsessia grounded preference regression"


def main():
    failed = []
    for case in CASES:
        result = evaluate_case(case)
        test = LLMTestCase(
            input=json.dumps(case["profile"]),
            actual_output=json.dumps(result),
            expected_output=json.dumps(case["relevance"]),
        )
        metric = GroundedPreferenceMetric()
        metric.measure(test)
        print(f"{case['id']}: {metric.score}")
        if not metric.is_successful():
            failed.append(case["id"])
    if failed:
        raise SystemExit(f"DeepEval gate failed: {failed}")


if __name__ == "__main__":
    main()
