"""Original rendered title-card screenshots: OCR regression, not manga-panel accuracy.

No copyrighted panels or covers. --live also resolves OCR clues against the real catalog.
"""

import argparse
import asyncio
import io
import json
import time
from datetime import UTC, datetime
from pathlib import Path

from app.ai.images import extract_text
from app.ai.workflow import DiscoveryEngine
from app.catalog.service import CatalogService
from app.domain import TasteProfile
from PIL import Image, ImageDraw, ImageFont

from evaluation.live import normalized

CASES = [
    {"id": "popular-title-card", "text": "Naruto", "expected": ["Naruto"]},
    {
        "id": "bl-title-card",
        "text": "Heesu in Class 2",
        "expected": ["Heesu in Class 2", "2 Ban Ihui-su"],
    },
    {"id": "blank-abstention", "text": "", "expected": []},
]


def render_card(text: str) -> bytes:
    image = Image.new("RGB", (1000, 240), "white")
    ImageDraw.Draw(image).text((40, 80), text, fill="black", font=ImageFont.load_default(size=60))
    buffer = io.BytesIO()
    image.save(buffer, format="PNG")
    return buffer.getvalue()


async def run(live: bool):
    catalog = CatalogService() if live else None
    engine = DiscoveryEngine(catalog) if live else None
    rows = []
    try:
        for case in CASES:
            data = render_card(case["text"])
            start = time.perf_counter()
            text = await extract_text(data)
            row = {
                "case": case["id"],
                "ocr_text_match": normalized(text) == normalized(case["text"]),
                "ocr_latency_ms": round((time.perf_counter() - start) * 1000, 2),
            }
            if engine:
                result = await engine.identify_image(
                    data, "image/png", "", TasteProfile(allow_unknown=True)
                )
                wanted = {normalized(t) for t in case["expected"]}
                row.update(
                    candidate_ids=[r.title.id for r in result.items],
                    candidate_hit=any(
                        wanted
                        & {normalized(s) for s in [r.title.title, *r.title.alternative_titles]}
                        for r in result.items
                    )
                    if wanted
                    else not result.items,
                    route=result.route,
                    warnings=result.warnings,
                    total_latency_ms=round((time.perf_counter() - start) * 1000, 2),
                )
            rows.append(row)
    finally:
        if engine:
            await engine.close()
        if catalog:
            await catalog.close()
    return {
        "measured_at": datetime.now(UTC).isoformat(),
        "scope": "Three original title-card/blank images; NOT representative manga screenshot identification",
        "live_catalog": live,
        "cases": rows,
        "ocr_accuracy": sum(r["ocr_text_match"] for r in rows) / len(rows),
        "candidate_hit_rate": sum(r.get("candidate_hit", False) for r in rows) / len(rows)
        if live
        else None,
        "vision_model_tested": False,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--live", action="store_true")
    parser.add_argument("--output", type=Path, default=Path("evaluation/results/images.json"))
    args = parser.parse_args()
    report = asyncio.run(run(args.live))
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(report, indent=2) + "\n")
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
