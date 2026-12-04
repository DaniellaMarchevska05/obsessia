import json
import logging

import pytest
from app.observability import JSONFormatter, metrics_snapshot, operation, record_model_usage


def test_usage_never_invents_cost(monkeypatch):
    monkeypatch.delenv("AI_INPUT_USD_PER_MILLION", raising=False)
    monkeypatch.delenv("AI_OUTPUT_USD_PER_MILLION", raising=False)
    assert record_model_usage("test-model", 100, 50) is None
    monkeypatch.setenv("AI_INPUT_USD_PER_MILLION", "1")
    monkeypatch.setenv("AI_OUTPUT_USD_PER_MILLION", "2")
    assert record_model_usage("test-model", 100, 50) == pytest.approx(0.0002)


def test_operation_records_errors_and_latency():
    with pytest.raises(ValueError), operation("test.failure"):
        raise ValueError("private data must not be logged")
    snapshot = metrics_snapshot()["test.failure"]
    assert snapshot["errors"] == 1
    assert snapshot["duration_ms"] > 0


def test_formatter_does_not_dump_extra_sensitive_fields():
    record = logging.LogRecord("obsessia", logging.INFO, "", 1, "Safe event", (), None)
    record.prompt = "private reading history"
    record.authorization = "Bearer secret"
    record.operation = "catalog.search"
    rendered = JSONFormatter().format(record)
    assert "private reading" not in rendered
    assert "secret" not in rendered
    assert json.loads(rendered)["operation"] == "catalog.search"


def test_exporter_redacts_exception_events_and_status():
    from app.observability import SanitizingExporter
    from opentelemetry.sdk.trace import TracerProvider
    from opentelemetry.sdk.trace.export import SimpleSpanProcessor
    from opentelemetry.sdk.trace.export.in_memory_span_exporter import InMemorySpanExporter

    memory = InMemorySpanExporter()
    provider = TracerProvider()
    provider.add_span_processor(SimpleSpanProcessor(SanitizingExporter(memory)))
    with pytest.raises(ValueError), provider.get_tracer("test").start_as_current_span("test"):
        raise ValueError("PRIVATE_PROMPT_CANARY")
    span = memory.get_finished_spans()[0]
    assert "PRIVATE_PROMPT_CANARY" not in span.to_json()
    assert span.events[0].attributes["exception.type"] == "ValueError"
    provider.shutdown()
