"""Real optional embeddings/cosine retrieval, with explicitly lexical fallback.

Only the bounded, already retrieved candidates are embedded. This is not a
prebuilt semantic index of an entire upstream catalog.
"""

import asyncio
import logging
import math
import os
import uuid
from dataclasses import dataclass, field

import httpx
from app.catalog.http_json import read_json
from app.catalog.normalize import key
from app.domain import Title
from app.observability import operation, record_model_usage
from qdrant_client import AsyncQdrantClient, models


@dataclass
class RetrievalSignals:
    scores: dict[str, float] = field(default_factory=dict)
    strategy: str = "lexical"
    warnings: list[str] = field(default_factory=list)


def cosine(a: list[float], b: list[float]) -> float:
    if len(a) != len(b) or not a:
        raise ValueError("Embedding dimension mismatch")
    if not all(type(v) in {int, float} and math.isfinite(v) for v in [*a, *b]):
        raise ValueError("Embedding values must be finite numbers")
    scale_a, scale_b = max(map(abs, a)), max(map(abs, b))
    if not scale_a or not scale_b:
        raise ValueError("Zero embedding has no cosine similarity")
    a, b = [v / scale_a for v in a], [v / scale_b for v in b]
    norm_a, norm_b = math.hypot(*a), math.hypot(*b)
    return max(
        -1.0, min(1.0, math.fsum(x * y for x, y in zip(a, b, strict=True)) / (norm_a * norm_b))
    )


def metadata(title: Title) -> str:
    # No synopsis or reviews enter semantic explanations or model retrieval.
    return " ".join([title.title, *title.alternative_titles[:5], *title.genres, *title.tropes])[
        :1500
    ]


def lexical_scores(query: str, titles: list[Title]) -> dict[str, float]:
    query_tokens = set(key(query).split())
    scores = {}
    for title in titles:
        tokens = set(key(metadata(title)).split())
        scores[title.id] = len(query_tokens & tokens) / max(1, len(query_tokens | tokens))
    return scores


class CandidateRetriever:
    def __init__(self):
        self.model = os.getenv("AI_EMBEDDING_MODEL", "")
        self.key = os.getenv("AI_API_KEY", "")
        self.base_url = (os.getenv("AI_BASE_URL") or "https://api.openai.com/v1").rstrip("/")
        self.qdrant_url = os.getenv("QDRANT_URL", "")
        self.qdrant_key = os.getenv("QDRANT_API_KEY") or None
        self.enabled = bool(self.model and (self.key or os.getenv("AI_BASE_URL")))

    async def _embed(self, texts: list[str]) -> list[list[float]]:
        with operation("retrieval.embeddings", kind="tool"):
            async with httpx.AsyncClient(timeout=15, follow_redirects=False) as client:
                payload = await read_json(
                    client,
                    "POST",
                    f"{self.base_url}/embeddings",
                    max_bytes=8 * 1024 * 1024,
                    deadline=15,
                    headers={"Authorization": f"Bearer {self.key}"} if self.key else {},
                    json={"model": self.model, "input": texts, "encoding_format": "float"},
                )
        record_model_usage(self.model, int(payload.get("usage", {}).get("prompt_tokens", 0)), 0)
        raw = payload["data"]
        if len(raw) != len(texts) or sorted(r["index"] for r in raw) != list(range(len(texts))):
            raise ValueError("Embedding response cardinality mismatch")
        vectors = [r["embedding"] for r in sorted(raw, key=lambda r: r["index"])]
        dimensions = len(vectors[0])
        if not 1 <= dimensions <= 8192:
            raise ValueError("Invalid embedding size")
        for vector in vectors:
            if len(vector) != dimensions or not all(
                isinstance(v, (int, float)) and math.isfinite(v) for v in vector
            ):
                raise ValueError("Invalid embedding values")
            cosine(vector, vector)
        return vectors

    async def _qdrant(self, query, vectors, titles):
        collection = f"obsessia_ephemeral_{uuid.uuid4().hex}"
        client = AsyncQdrantClient(url=self.qdrant_url, api_key=self.qdrant_key, timeout=5)
        warnings = []
        scores = None
        try:
            async with asyncio.timeout(15):
                await client.create_collection(
                    collection_name=collection,
                    vectors_config=models.VectorParams(
                        size=len(query), distance=models.Distance.COSINE
                    ),
                )
                await client.upsert(
                    collection_name=collection,
                    wait=True,
                    points=[
                        models.PointStruct(id=i, vector=vector, payload={"title_id": title.id})
                        for i, (title, vector) in enumerate(zip(titles, vectors, strict=True))
                    ],
                )
                result = await client.query_points(
                    collection_name=collection, query=query, limit=len(titles), with_payload=True
                )
                scores = {point.payload["title_id"]: float(point.score) for point in result.points}
                if set(scores) != {t.id for t in titles} or not all(
                    math.isfinite(s) for s in scores.values()
                ):
                    raise ValueError("Incomplete vector retrieval")
        except Exception:
            scores = None
            warnings.append("Qdrant unavailable; used actual embedding cosine similarity locally.")
        finally:
            # Attempt deletion even if collection creation timed out after server commit.
            # Shield the bounded cleanup so canceled HTTP requests also remove state.
            async def cleanup():
                try:
                    async with asyncio.timeout(6):
                        await client.delete_collection(collection_name=collection)
                except Exception:
                    warnings.append(
                        "Temporary vector cleanup could not be confirmed; operator cleanup may be required."
                    )
                    logging.getLogger("obsessia.retrieval").warning(
                        "Temporary vector cleanup could not be confirmed."
                    )
                finally:
                    try:
                        async with asyncio.timeout(3):
                            await client.close()
                    except Exception:
                        warnings.append("Temporary vector client shutdown could not be confirmed.")
                        logging.getLogger("obsessia.retrieval").warning(
                            "Temporary vector client shutdown could not be confirmed."
                        )

            task = asyncio.create_task(cleanup())
            try:
                await asyncio.shield(task)
            except asyncio.CancelledError:
                await task
                raise
        return scores, warnings

    async def score(self, query: str, titles: list[Title]) -> RetrievalSignals:
        titles = titles[:24]
        if not titles or not query.strip() or not self.enabled:
            return RetrievalSignals(lexical_scores(query, titles))
        try:
            vectors = await self._embed([query[:1000], *[metadata(t) for t in titles]])
            local = {
                t.id: cosine(vectors[0], vector)
                for t, vector in zip(titles, vectors[1:], strict=True)
            }
        except Exception:
            return RetrievalSignals(
                lexical_scores(query, titles),
                warnings=[
                    "Embedding retrieval unavailable; used literal lexical overlap, not semantic similarity."
                ],
            )
        if self.qdrant_url:
            try:
                scores, warnings = await self._qdrant(vectors[0], vectors[1:], titles)
                return RetrievalSignals(
                    scores if scores is not None else local,
                    "embedding_cosine_qdrant" if scores is not None else "embedding_cosine_local",
                    warnings,
                )
            except Exception:
                return RetrievalSignals(
                    local,
                    "embedding_cosine_local",
                    ["Qdrant unavailable; used actual embedding cosine similarity locally."],
                )
        return RetrievalSignals(local, "embedding_cosine_local")
