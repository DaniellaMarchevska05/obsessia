"""Test-only real stdio MCP peer. Never used as application catalog data."""

from mcp.server.fastmcp import FastMCP

server = FastMCP("test-catalog")


@server.tool()
def discover_series(request: dict) -> dict:
    return {
        "results": [
            {
                "record": {
                    "series_id": 1,
                    "title": "Fixture Story",
                    "type": "Manga",
                    "genres": [{"genre": "Romance"}],
                    "url": "https://www.mangaupdates.com/series/fixture",
                }
            }
        ],
        "next_page": None,
        "warnings": [],
    }


@server.tool()
def get_series(series_id: int) -> dict:
    return {
        "record": {
            "series_id": series_id,
            "title": "Fixture Story",
            "type": "Manga",
            "url": "https://www.mangaupdates.com/series/fixture",
            "categories": [{"category": "Slow Burn"}],
        }
    }


if __name__ == "__main__":
    server.run()
