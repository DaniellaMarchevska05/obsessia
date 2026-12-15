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


def test_exporter_drops_private_http_metadata_links_and_unknown_paths():
    from app.observability import SanitizingExporter
    from opentelemetry.sdk.resources import Resource
    from opentelemetry.sdk.trace import TracerProvider
    from opentelemetry.sdk.trace.export import SimpleSpanProcessor
    from opentelemetry.sdk.trace.export.in_memory_span_exporter import InMemorySpanExporter
    from opentelemetry.trace import Link, SpanContext

    secret = "PRIVATE_EXPORT_CANARY"
    memory = InMemorySpanExporter()
    provider = TracerProvider(resource=Resource({"service.name": "obsessia", "private": secret}))
    provider.add_span_processor(SimpleSpanProcessor(SanitizingExporter(memory)))
    link = Link(SpanContext(1, 2, False), attributes={"metadata": secret})
    with provider.get_tracer("test").start_as_current_span(
        f"GET /{secret}",
        links=[link],
        attributes={
            "http.request.method": "GET",
            "http.response.status_code": 404,
            "url.full": f"https://example.test/?q={secret}",
            "url.query": secret,
            "http.request.header.x_api_key": secret,
            "db.statement": secret,
            "langfuse.observation.metadata": secret,
            "arbitrary": secret,
        },
    ):
        pass
    span = memory.get_finished_spans()[0]
    assert secret not in span.to_json()
    assert span.name == "GET HTTP request"
    assert span.attributes["http.response.status_code"] == 404
    assert span.resource.attributes["service.name"] == "obsessia"
    assert len(span.links) == 1 and not span.links[0].attributes
    provider.shutdown()


def test_exporter_retains_fixed_operations_and_usage():
    from app.observability import sanitized_span
    from opentelemetry.sdk.trace import ReadableSpan

    original = ReadableSpan(
        name="model.usage",
        attributes={
            "langfuse.observation.model.name": "fixture-model",
            "langfuse.observation.usage_details": '{"input":10,"output":5}',
            "langfuse.observation.cost_details": '{"total":0.01}',
        },
    )
    sanitized = sanitized_span(original)
    assert sanitized.name == "model.usage"
    assert sanitized.attributes == original.attributes


def test_custom_http_method_and_instrumentation_metadata_are_not_exported():
    from app.observability import sanitized_span
    from opentelemetry.sdk.trace import ReadableSpan
    from opentelemetry.sdk.util.instrumentation import InstrumentationScope

    secret = "PRIVATE_SCOPE_CANARY"
    span = ReadableSpan(
        name=secret,
        attributes={"http.request.method": secret},
        instrumentation_scope=InstrumentationScope("fixture", attributes={"metadata": secret}),
    )
    clean = sanitized_span(span)
    assert secret not in clean.to_json()
    assert clean.name == "HTTP HTTP request"


def test_exporter_removes_propagated_tracestate_without_breaking_correlation():
    from app.observability import sanitized_span
    from opentelemetry.exporter.otlp.proto.common.trace_encoder import encode_spans
    from opentelemetry.sdk.trace import ReadableSpan
    from opentelemetry.trace import Link, SpanContext, TraceFlags, TraceState

    secret = "PRIVATE_TRACESTATE_CANARY"
    context = SpanContext(123, 456, True, TraceFlags(1), TraceState([("vendor", secret)]))
    original = ReadableSpan(
        name="catalog.search",
        context=context,
        parent=context,
        links=[Link(context)],
        start_time=1,
        end_time=2,
    )
    clean = sanitized_span(original)
    for candidate in (clean.context, clean.parent, clean.links[0].context):
        assert candidate.trace_id == 123 and candidate.span_id == 456
        assert candidate.trace_flags == context.trace_flags
        assert not candidate.trace_state
    assert secret.encode() not in encode_spans([clean]).SerializeToString()


def test_metric_views_drop_untrusted_host_and_keep_operational_dimensions():
    from app.observability import telemetry_meter_provider
    from opentelemetry.sdk.metrics.export import InMemoryMetricReader
    from opentelemetry.sdk.resources import Resource
    from opentelemetry.trace import NonRecordingSpan, SpanContext, TraceFlags, use_span

    reader = InMemoryMetricReader()
    provider = telemetry_meter_provider(resource=Resource({}), metric_readers=[reader])
    meter = provider.get_meter("test")
    sampled = NonRecordingSpan(SpanContext(123, 456, False, TraceFlags(1)))
    with use_span(sampled):
        meter.create_histogram("http.server.duration").record(
            12,
            {
                "http.host": "PRIVATE_HOST_CANARY",
                "server.address": "PRIVATE_HOST_CANARY",
                "http.request.method": "GET",
                "http.route": "/api/health",
                "http.response.status_code": 200,
            },
        )
    meter.create_counter("obsessia.model.tokens").add(10, {"direction": "input"})
    data = reader.get_metrics_data()
    assert "PRIVATE_HOST_CANARY" not in data.to_json()
    points = {
        metric.name: metric.data.data_points[0]
        for resource in data.resource_metrics
        for scope in resource.scope_metrics
        for metric in scope.metrics
    }
    assert points["http.server.duration"].attributes["http.route"] == "/api/health"
    assert not points["http.server.duration"].exemplars
    assert points["obsessia.model.tokens"].attributes["direction"] == "input"
    provider.shutdown()


@pytest.mark.parametrize("rate", ["nan", "inf", "-1", "not-a-price"])
def test_invalid_rates_stay_unpriced(monkeypatch, rate):
    monkeypatch.setenv("AI_INPUT_USD_PER_MILLION", rate)
    monkeypatch.setenv("AI_OUTPUT_USD_PER_MILLION", "1")
    assert record_model_usage("test-model", 100, 50) is None
