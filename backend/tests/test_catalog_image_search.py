"""Image search obeys the actual MCP schema and its separate one-page budget."""

from types import SimpleNamespace

import pytest
from app.catalog.mcp_client import MCPConfig, ProviderUnavailable
from app.catalog.service import CatalogService


@pytest.fixture
async def catalog():
    service = CatalogService()
    service.mu.config = MCPConfig(command="unused-fixture")
    service.md.config = MCPConfig()
    yield service
    await service.close()


def response(data):
    return SimpleNamespace(structuredContent=data, content=[])


async def test_image_category_lookup_uses_supported_schema_and_bounds(catalog, monkeypatch):
    calls = []

    async def call(tool, args):
        calls.append((tool, args))
        return response(
            {
                "results": [
                    {"record": {"category": "Older Female Younger Male"}},
                    {"record": {"category": "Other Broad Hit"}},
                    {"record": {"category": "Older Female Younger Male"}},
                    {"record": {}},
                ]
            }
        )

    monkeypatch.setattr(catalog.mu, "call", call)
    assert await catalog.image_categories("Older Female Younger Male") == [
        "Older Female Younger Male",
        "Other Broad Hit",
    ]
    assert calls == [
        (
            "search_categories",
            {
                "request": {
                    "search": "Older Female Younger Male",
                    "per_page": 25,
                    "page": 1,
                    "order_by": "usage",
                }
            },
        )
    ]


async def test_image_search_one_page_filters_attribution_and_strict_dedup(catalog, monkeypatch):
    calls = []

    async def call(tool, args):
        calls.append((tool, args))
        return response(
            {
                "results": [
                    {
                        "record": {
                            "series_id": 1,
                            "title": "Synthetic Story",
                            "genres": [{"genre": "Romance"}],
                        }
                    },
                    {
                        "record": {
                            "series_id": 1,
                            "title": "Synthetic Story",
                            "genres": [{"genre": "Adult"}],
                        }
                    },
                ],
                "next_page": 2,
            }
        )

    monkeypatch.setattr(catalog.mu, "call", call)
    filters = {"genres": ["Romance", "Smut"], "categories": ["Older Female Younger Male"]}
    result = await catalog.image_search(query="", search_type="description", filters=filters)
    assert len(calls) == 1
    request = calls[0][1]["request"]
    assert request["search_type"] == "description" and request["order_by"] == "date_added"
    assert request["per_page"] == 25 and request["page"] == 1
    assert request["genres"] == filters["genres"] and request["categories"] == filters["categories"]
    assert len(result.items) == 1 and result.items[0].content_rating == "explicit"
    assert result.items[0].sources[0].attribution and result.has_more


async def test_malformed_image_provider_responses_fail_honestly(catalog, monkeypatch):
    async def call(*args):
        return response({"unexpected": []})

    monkeypatch.setattr(catalog.mu, "call", call)
    with pytest.raises(ProviderUnavailable):
        await catalog.image_categories("Fixture")
    with pytest.raises(ProviderUnavailable):
        await catalog.image_search(query="Fixture")
