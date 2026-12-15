"""Bound JSON HTTP responses before parsing untrusted provider/model data."""

import asyncio
import json

import httpx


async def read_json(
    client: httpx.AsyncClient,
    method: str,
    url: str,
    *,
    max_bytes: int = 2 * 1024 * 1024,
    deadline: float = 25,
    **kwargs,
) -> dict:
    headers = dict(kwargs.pop("headers", None) or {})
    # Avoid allocating a large decompressed body before our streaming byte limit.
    headers["Accept-Encoding"] = "identity"
    async with asyncio.timeout(deadline):
        async with client.stream(method, url, headers=headers, **kwargs) as response:
            response.raise_for_status()
            if response.headers.get("content-encoding", "identity").lower() not in {"", "identity"}:
                raise ValueError("Provider returned unsupported content encoding.")
            length = response.headers.get("content-length")
            if length and (not length.isdecimal() or int(length) > max_bytes):
                raise ValueError("Provider response exceeds the permitted size.")
            body = bytearray()
            async for chunk in response.aiter_bytes(chunk_size=65536):
                if len(body) + len(chunk) > max_bytes:
                    raise ValueError("Provider response exceeds the permitted size.")
                body.extend(chunk)
    try:
        value = json.loads(body)
    except (ValueError, RecursionError):
        raise ValueError("Provider returned invalid JSON.") from None
    if not isinstance(value, dict):
        raise ValueError("Provider returned an unsupported JSON shape.")
    return value
