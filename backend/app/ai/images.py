"""Validate actual image bytes and run optional, bounded local Tesseract OCR."""

import asyncio
import io
import os
import shutil
import warnings

from PIL import Image, UnidentifiedImageError


def ocr_environment() -> dict[str, str]:
    # The OCR parser processes untrusted bytes and needs no application credentials.
    allowed = (
        "PATH",
        "LANG",
        "LC_ALL",
        "LC_CTYPE",
        "SYSTEMROOT",
        "WINDIR",
        "TEMP",
        "TMP",
        "TMPDIR",
        "TESSDATA_PREFIX",
    )
    return {name: os.environ[name] for name in allowed if name in os.environ}


def validate_image(data: bytes, mime: str) -> None:
    if not data or len(data) > 5 * 1024 * 1024:
        raise ValueError("Image must be nonempty and at most 5 MB.")
    expected = {"image/png": "PNG", "image/jpeg": "JPEG", "image/webp": "WEBP"}
    if mime not in expected:
        raise ValueError("Supported image types are PNG, JPEG and WebP.")
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("error", Image.DecompressionBombWarning)
            with Image.open(io.BytesIO(data)) as image:
                if image.format != expected[mime] or image.width * image.height > 20_000_000:
                    raise ValueError("Image type mismatch or image exceeds 20 megapixels.")
                image.verify()
    except (
        UnidentifiedImageError,
        OSError,
        Image.DecompressionBombError,
        Image.DecompressionBombWarning,
    ) as exc:
        raise ValueError("Invalid image bytes.") from exc


async def extract_text(data: bytes) -> str:
    executable = shutil.which("tesseract")
    if not executable:
        raise RuntimeError("Local OCR is unavailable.")
    # stdin/stdout avoids keeping uploaded images in temporary files at all.
    process = await asyncio.create_subprocess_exec(
        executable,
        "stdin",
        "stdout",
        "--psm",
        "11",
        "-l",
        "eng",
        stdin=asyncio.subprocess.PIPE,
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.DEVNULL,
        env=ocr_environment(),
    )
    try:
        async with asyncio.timeout(8):
            stdout, _ = await process.communicate(data)
        if process.returncode:
            raise RuntimeError("Local OCR could not read this image.")
        return stdout.decode("utf-8", errors="replace").strip()[:1000]
    except BaseException:
        if process.returncode is None:
            process.kill()
        await process.wait()
        raise
