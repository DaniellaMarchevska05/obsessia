"""Opt-in single-panel identification check; never pass the answer into discovery.

Supply a local image you have permission to use. Images and their paths are not
included in reports. This is a smoke case, not an accuracy benchmark.
"""

import argparse
import asyncio
import hashlib
import io
import json
import time
from datetime import UTC, datetime
from pathlib import Path

from app.ai.workflow import DiscoveryEngine
from app.catalog.service import CatalogService
from app.domain import TasteProfile
from PIL import Image

from evaluation.live import normalized


async def run(image: Path, query: str, expected: str, profile: TasteProfile) -> dict:
    raw = await asyncio.to_thread(image.read_bytes)
    with Image.open(io.BytesIO(raw)) as opened:
        mime = Image.MIME.get(opened.format, "")
    catalog = CatalogService()
    engine = DiscoveryEngine(catalog)
    started = time.perf_counter()
    try:
        result = await engine.identify_image(raw, mime, query, profile)
        matches = [
            i + 1
            for i, item in enumerate(result.items)
            if normalized(expected)
            in {normalized(t) for t in [item.title.title, *item.title.alternative_titles]}
        ]
        return {
            "measured_at": datetime.now(UTC).isoformat(),
            "scope": "One supplied panel; candidate retrieval, not confirmed visual identity",
            "image_sha256": hashlib.sha256(raw).hexdigest(),
            "query": query,
            "expected_title": expected,
            "expected_title_sent_to_model": False,
            "vision_model": engine.models.vision_model or None,
            "content_controls": {
                "allow_adult": profile.allow_adult,
                "allow_unknown": profile.allow_unknown,
            },
            "candidate_hit": bool(matches),
            "expected_rank": matches[0] if matches else None,
            "latency_ms": round((time.perf_counter() - started) * 1000, 2),
            "route": result.route,
            "message": result.message,
            "candidates": [
                {"id": r.title.id, "title": r.title.title, "reasons": r.reasons}
                for r in result.items
            ],
            "warnings": result.warnings,
        }
    finally:
        await engine.close()
        await catalog.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--live", action="store_true", required=True)
    parser.add_argument("--image", type=Path, required=True)
    parser.add_argument("--query", default="")
    parser.add_argument("--expected-title", required=True)
    parser.add_argument("--allow-adult", action="store_true")
    parser.add_argument("--allow-unknown", action="store_true")
    parser.add_argument("--output", type=Path, default=Path("evaluation/results/panel.json"))
    args = parser.parse_args()
    profile = TasteProfile(allow_adult=args.allow_adult, allow_unknown=args.allow_unknown)
    report = asyncio.run(run(args.image, args.query, args.expected_title, profile))
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(report, indent=2) + "\n")
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
