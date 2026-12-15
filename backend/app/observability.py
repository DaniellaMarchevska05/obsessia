"""Opt-in OTLP/Langfuse telemetry. Prompt text and image bytes are never recorded here."""

from __future__ import annotations

import base64
import json
import logging
import math
import os
import threading
import time
from collections import defaultdict
from contextlib import contextmanager, nullcontext
from datetime import UTC, datetime
from typing import Any

from opentelemetry import metrics, trace
from opentelemetry.sdk.resources import Resource
from opentelemetry.sdk.trace import Event, ReadableSpan
from opentelemetry.sdk.trace.export import SpanExporter
from opentelemetry.sdk.util.instrumentation import InstrumentationScope
from opentelemetry.trace import Link, SpanContext, Status, StatusCode, TraceState

_logger = logging.getLogger("obsessia.telemetry")
_configured = False
_langfuse = None
_lock = threading.Lock()
_totals: dict[str, dict[str, float]] = defaultdict(
    lambda: {
        "calls": 0,
        "errors": 0,
        "duration_ms": 0,
        "input_tokens": 0,
        "output_tokens": 0,
        "known_cost_usd": 0,
        "unpriced_calls": 0,
    }
)

# Export only operational fields. A denylist misses URL queries, custom captured
# headers, database statements and payloads nested inside arbitrary metadata.
_SPAN_ATTRIBUTES = frozenset(
    {
        "http.method",
        "http.request.method",
        "http.route",
        "http.status_code",
        "http.response.status_code",
        "error.type",
        "network.protocol.version",
        "langfuse.observation.type",
        "langfuse.observation.level",
        "langfuse.observation.model.name",
        "langfuse.observation.usage_details",
        "langfuse.observation.cost_details",
        "langfuse.internal.as_root",
        "langfuse.internal.is_app_root",
    }
)
_OPERATION_NAMES = frozenset(
    {
        "catalog.search",
        "catalog.get",
        "retrieval.embeddings",
        "model.structured",
        "model.usage",
        "discovery.run",
        "discovery.image",
    }
)


def metric_views():
    from opentelemetry.sdk.metrics.view import View

    # ASGI metrics include the client-controlled Host by default. Keep bounded
    # operational dimensions and exclude hosts, URLs, headers and private IDs.
    return [
        View(
            instrument_name="*",
            attribute_keys={
                "http.method",
                "http.request.method",
                "http.route",
                "http.status_code",
                "http.response.status_code",
                "operation",
                "success",
                "direction",
            },
        )
    ]


def telemetry_meter_provider(*, resource, metric_readers):
    from opentelemetry.sdk.metrics import AlwaysOffExemplarFilter, MeterProvider

    # Exemplars retain filtered attributes unless disabled, bypassing View's
    # attribute allowlist when a sampled request records a measurement.
    return MeterProvider(
        resource=resource,
        metric_readers=metric_readers,
        views=metric_views(),
        exemplar_filter=AlwaysOffExemplarFilter(),
    )


def sanitized_span(span: ReadableSpan) -> ReadableSpan:
    """Exporter boundary also covers exceptions recorded by third-party instrumentation."""
    attrs = {k: v for k, v in (span.attributes or {}).items() if k in _SPAN_ATTRIBUTES}
    events = [
        Event(
            event.name,
            {"exception.type": (event.attributes or {}).get("exception.type", "Error")},
            event.timestamp,
        )
        for event in span.events
        if event.name == "exception"
    ]
    method = attrs.get("http.request.method", attrs.get("http.method"))
    if method and method not in {
        "GET",
        "HEAD",
        "POST",
        "PUT",
        "PATCH",
        "DELETE",
        "OPTIONS",
        "CONNECT",
        "TRACE",
    }:
        method = "HTTP"
        for key in ("http.request.method", "http.method"):
            if key in attrs:
                attrs[key] = method
    # Instrumentation may use the raw request path as the span name for a 404.
    # Only a matched framework route or a fixed application name is exported.
    name = span.name if span.name in _OPERATION_NAMES else "operation"
    if method:
        name = f"{method} {attrs.get('http.route', 'HTTP request')}"
    resource = Resource(
        {
            k: v
            for k, v in span.resource.attributes.items()
            if k
            in {
                "service.name",
                "service.version",
                "telemetry.sdk.name",
                "telemetry.sdk.version",
                "telemetry.sdk.language",
            }
        }
    )

    def clean_context(context):
        # W3C tracestate is propagated from callers and can contain private vendor
        # data. Correlation needs IDs and flags, not these untrusted values.
        if context is None:
            return None
        return SpanContext(
            context.trace_id,
            context.span_id,
            context.is_remote,
            context.trace_flags,
            TraceState(),
        )

    return ReadableSpan(
        name=name,
        context=clean_context(span.context),
        parent=clean_context(span.parent),
        resource=resource,
        attributes=attrs,
        events=events,
        links=[Link(clean_context(link.context)) for link in span.links],
        kind=span.kind,
        status=Status(span.status.status_code),
        start_time=span.start_time,
        end_time=span.end_time,
        instrumentation_scope=(
            InstrumentationScope(
                span.instrumentation_scope.name, span.instrumentation_scope.version
            )
            if span.instrumentation_scope
            else None
        ),
    )


class SanitizingExporter(SpanExporter):
    def __init__(self, delegate):
        self.delegate = delegate

    def export(self, spans):
        return self.delegate.export([sanitized_span(span) for span in spans])

    def shutdown(self):
        return self.delegate.shutdown()

    def force_flush(self, timeout_millis=30000):
        return self.delegate.force_flush(timeout_millis)


class JSONFormatter(logging.Formatter):
    def format(self, record: logging.LogRecord) -> str:
        entry: dict[str, Any] = {
            "timestamp": datetime.now(UTC).isoformat(),
            "level": record.levelname,
            "logger": record.name,
            "message": record.getMessage(),
        }
        # A small allowlist prevents accidental serialization of prompts and auth headers.
        for key in (
            "operation",
            "duration_ms",
            "error_type",
            "input_tokens",
            "output_tokens",
            "cost_usd",
            "model",
            "request_id",
        ):
            if hasattr(record, key):
                entry[key] = getattr(record, key)
        span = trace.get_current_span().get_span_context()
        if span.is_valid:
            entry["trace_id"] = f"{span.trace_id:032x}"
        return json.dumps(entry, ensure_ascii=False)


def configure_observability(service_name: str = "obsessia-api") -> None:
    global _configured, _langfuse
    if _configured:
        return
    _configured = True
    handler = logging.StreamHandler()
    handler.setFormatter(JSONFormatter())
    root = logging.getLogger("obsessia")
    root.handlers = [handler]
    root.setLevel(os.getenv("LOG_LEVEL", "INFO").upper())
    root.propagate = False
    for noisy in ("httpx", "httpcore", "mcp", "langfuse"):
        logging.getLogger(noisy).setLevel(logging.WARNING)
    if os.getenv("OTEL_ENABLED", "false").lower() == "true":
        from opentelemetry.exporter.otlp.proto.http.metric_exporter import OTLPMetricExporter
        from opentelemetry.exporter.otlp.proto.http.trace_exporter import OTLPSpanExporter
        from opentelemetry.sdk.metrics.export import PeriodicExportingMetricReader
        from opentelemetry.sdk.resources import Resource
        from opentelemetry.sdk.trace import TracerProvider
        from opentelemetry.sdk.trace.export import BatchSpanProcessor

        resource = Resource({"service.name": service_name})
        provider = TracerProvider(resource=resource)
        provider.add_span_processor(
            BatchSpanProcessor(SanitizingExporter(OTLPSpanExporter(timeout=5)))
        )
        trace.set_tracer_provider(provider)
        metrics.set_meter_provider(
            telemetry_meter_provider(
                resource=resource,
                metric_readers=[
                    PeriodicExportingMetricReader(
                        OTLPMetricExporter(timeout=5), export_interval_millis=30000
                    )
                ],
            )
        )
    if (
        os.getenv("LANGFUSE_ENABLED", "false").lower() == "true"
        and os.getenv("LANGFUSE_PUBLIC_KEY")
        and os.getenv("LANGFUSE_SECRET_KEY")
    ):
        from langfuse import Langfuse
        from opentelemetry.exporter.otlp.proto.http.trace_exporter import OTLPSpanExporter

        # Only explicit application observations are exported to Langfuse.
        auth = base64.b64encode(
            f"{os.environ['LANGFUSE_PUBLIC_KEY']}:{os.environ['LANGFUSE_SECRET_KEY']}".encode()
        ).decode()
        endpoint = os.getenv("LANGFUSE_BASE_URL", "https://cloud.langfuse.com").rstrip("/")
        _langfuse = Langfuse(
            timeout=5,
            span_exporter=SanitizingExporter(
                OTLPSpanExporter(
                    endpoint=f"{endpoint}/api/public/otel/v1/traces",
                    timeout=5,
                    headers={"Authorization": f"Basic {auth}"},
                )
            ),
            should_export_span=lambda span: (
                span.instrumentation_scope is not None
                and span.instrumentation_scope.name.startswith("langfuse")
            ),
        )


def instrument_app(app: Any) -> None:
    if os.getenv("OTEL_ENABLED", "false").lower() != "true":
        return
    from opentelemetry.instrumentation.fastapi import FastAPIInstrumentor

    def request_hook(span: Any, scope: dict) -> None:
        if span and span.is_recording():
            # The default instrumentation may capture query strings; replace with path only.
            span.set_attribute("http.url", scope.get("path", "/"))
            span.set_attribute("url.query", "[redacted]")
            span.set_attribute("http.target", scope.get("path", "/"))

    FastAPIInstrumentor.instrument_app(app, server_request_hook=request_hook)


@contextmanager
def operation(name: str, *, kind: str = "span"):
    """Use fixed operation names, never a user query, title, email or thread ID."""
    start = time.perf_counter()
    failed = False
    tracer = trace.get_tracer("obsessia")
    lf_context = (
        _langfuse.start_as_current_observation(name=name, as_type=kind)
        if _langfuse
        else nullcontext()
    )
    try:
        caught = None
        with (
            tracer.start_as_current_span(
                name, record_exception=False, set_status_on_exception=False
            ) as span,
            lf_context as observation,
        ):
            try:
                yield
            except BaseException as exc:
                caught = exc
                failed = True
                span.set_status(Status(StatusCode.ERROR))
                span.set_attribute("error.type", type(exc).__name__)
                if observation:
                    observation.update(level="ERROR", status_message="Operation failed")
        # Rethrow only after both observation contexts have closed without an exception payload.
        if caught is not None:
            raise caught
    except Exception as exc:
        failed = True
        _logger.warning(
            "Operation failed", extra={"operation": name, "error_type": type(exc).__name__}
        )
        raise
    finally:
        duration = (time.perf_counter() - start) * 1000
        with _lock:
            _totals[name]["calls"] += 1
            _totals[name]["errors"] += int(failed)
            _totals[name]["duration_ms"] += duration
        meter = metrics.get_meter("obsessia")
        meter.create_histogram("obsessia.operation.duration", unit="ms").record(
            duration, {"operation": name, "success": not failed}
        )
        meter.create_counter("obsessia.operation.calls").add(
            1, {"operation": name, "success": not failed}
        )
        _logger.info(
            "Operation completed", extra={"operation": name, "duration_ms": round(duration, 2)}
        )


def record_model_usage(model: str, input_tokens: int, output_tokens: int) -> float | None:
    """Rates are deployment configuration, never guessed. None means unpriced, not free."""
    input_tokens, output_tokens = max(0, input_tokens), max(0, output_tokens)
    input_rate = os.getenv("AI_INPUT_USD_PER_MILLION")
    output_rate = os.getenv("AI_OUTPUT_USD_PER_MILLION")
    cost = None
    if input_rate and output_rate:
        try:
            rates = (float(input_rate), float(output_rate))
            if all(math.isfinite(rate) and rate >= 0 for rate in rates):
                computed = (input_tokens * rates[0] + output_tokens * rates[1]) / 1_000_000
                if math.isfinite(computed):
                    cost = computed
        except ValueError:
            pass
    with _lock:
        total = _totals["model"]
        total["input_tokens"] += input_tokens
        total["output_tokens"] += output_tokens
        total["known_cost_usd"] += cost or 0
        total["unpriced_calls"] += int(cost is None)
    meter = metrics.get_meter("obsessia")
    meter.create_counter("obsessia.model.tokens").add(input_tokens, {"direction": "input"})
    meter.create_counter("obsessia.model.tokens").add(output_tokens, {"direction": "output"})
    if cost is not None:
        meter.create_counter("obsessia.model.cost", unit="USD").add(cost)
    if _langfuse:
        with _langfuse.start_as_current_observation(
            name="model.usage",
            as_type="generation",
            model=model,
            usage_details={"input": input_tokens, "output": output_tokens},
            cost_details={"total": cost} if cost is not None else None,
        ):
            pass
    _logger.info(
        "Model usage",
        extra={
            "model": model,
            "input_tokens": input_tokens,
            "output_tokens": output_tokens,
            "cost_usd": cost,
        },
    )
    return cost


def metrics_snapshot() -> dict[str, dict[str, float]]:
    """Internal diagnostics for experiments/tests; do not expose publicly."""
    with _lock:
        return {key: dict(value) for key, value in _totals.items()}


def shutdown_observability() -> None:
    if _langfuse:
        _langfuse.flush()
