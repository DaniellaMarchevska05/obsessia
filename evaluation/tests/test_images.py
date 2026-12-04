import shutil

import pytest
from app.ai.images import extract_text, validate_image

from evaluation.images import CASES, render_card


@pytest.mark.asyncio
@pytest.mark.parametrize("case", CASES, ids=[c["id"] for c in CASES])
async def test_real_ocr_title_card_and_blank(case):
    if not shutil.which("tesseract"):
        pytest.skip("Tesseract not installed; OCR fixture was not measured")
    from evaluation.live import normalized

    data = render_card(case["text"])
    validate_image(data, "image/png")
    assert normalized(await extract_text(data)) == normalized(case["text"])
