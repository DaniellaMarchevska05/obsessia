"""Official MCP SDK transport with task-owned lifespan and bounded calls."""

import asyncio
import json
import os
import shutil
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import httpx
from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client
from mcp.client.streamable_http import streamable_http_client


class ProviderUnavailable(RuntimeError):
    """Safe to expose; never includes upstream payloads or credentials."""


@dataclass(frozen=True)
class MCPConfig:
    url: str | None = None
    command: str | None = None
    args: tuple[str, ...] = ()
    host_header: str | None = None

    @property
    def configured(self) -> bool:
        return bool(self.url or self.command)

    @classmethod
    def from_env(cls, prefix: str, *, autodetect: bool = False) -> "MCPConfig":
        url = os.getenv(f"{prefix}_MCP_URL") or None
        command = os.getenv(f"{prefix}_MCP_COMMAND") or None
        raw = json.loads(os.getenv(f"{prefix}_MCP_ARGS", "[]"))
        if not isinstance(raw, list) or not all(isinstance(s, str) for s in raw):
            raise ValueError(f"{prefix}_MCP_ARGS must be a JSON string array")
        if url or command or not autodetect:
            host = os.getenv(f"{prefix}_MCP_HOST_HEADER") or None
            if host and any(c in host for c in "\r\n/\\"):
                raise ValueError(f"Invalid {prefix}_MCP_HOST_HEADER")
            return cls(url, command, tuple(raw), host)
        root = Path(__file__).resolve().parents[3]
        sibling = Path(os.getenv("MU_MCP_PROJECT") or str(root.parent / "mangaupdates-mcp"))
        uv = shutil.which("uv") or str(Path.home() / ".local/bin/uv")
        if (sibling / "pyproject.toml").is_file() and Path(uv).is_file():
            return cls(
                command=uv, args=("run", "--frozen", "--project", str(sibling), "mangaupdates-mcp")
            )
        return cls()


class MCPConnection:
    """A session's anyio contexts must enter/exit in the same asyncio task.

    A dedicated owner task retains the stdio process, limiter and provider cache
    across API requests. Requests queue serially per provider. Graph retrieval
    still runs concurrently across providers and branches, with bounded fanout.
    """

    def __init__(self, config: MCPConfig, name: str, timeout: float = 65):
        self.config, self.name, self.timeout = config, name, timeout
        self._queue: asyncio.Queue = asyncio.Queue(maxsize=32)
        self._owner: asyncio.Task | None = None
        self._ready: asyncio.Future | None = None
        self._lock = asyncio.Lock()
        self._closed = False
        self._shutdown_timeout = 5

    async def _serve(self):
        active = None
        http_client = httpx.AsyncClient(
            headers={"Host": self.config.host_header} if self.config.host_header else {},
            timeout=httpx.Timeout(self.timeout, read=self.timeout),
            follow_redirects=False,
        )
        try:
            transport = (
                streamable_http_client(self.config.url, http_client=http_client)
                if self.config.url
                else stdio_client(
                    StdioServerParameters(command=self.config.command, args=list(self.config.args))
                )
            )
            async with transport as streams:
                async with ClientSession(streams[0], streams[1]) as session:
                    async with asyncio.timeout(15):
                        await session.initialize()
                    self._ready.set_result(None)
                    while True:
                        job = await self._queue.get()
                        if job is None:
                            break
                        name, arguments, future = job
                        active = future
                        if future.cancelled():
                            continue
                        try:
                            async with asyncio.timeout(self.timeout):
                                result = await session.call_tool(name, arguments)
                            if result.isError:
                                raise ProviderUnavailable(f"{self.name} tool returned an error.")
                            if not future.done():
                                future.set_result(result)
                        except Exception:
                            if not future.done():
                                future.set_exception(
                                    ProviderUnavailable(f"{self.name} call unavailable.")
                                )
        except Exception:
            if self._ready and not self._ready.done():
                self._ready.set_exception(
                    ProviderUnavailable(f"{self.name} connection unavailable.")
                )
        finally:
            if active and not active.done():
                active.set_exception(ProviderUnavailable(f"{self.name} connection closed."))
            if self._ready and not self._ready.done():
                self._ready.set_exception(ProviderUnavailable(f"{self.name} connection closed."))
            while not self._queue.empty():
                job = self._queue.get_nowait()
                if job and not job[2].done():
                    job[2].set_exception(ProviderUnavailable(f"{self.name} connection closed."))
            await http_client.aclose()

    async def call(self, name: str, arguments: dict) -> Any:
        if not self.config.configured or self._closed:
            raise ProviderUnavailable(f"{self.name} is not configured.")
        async with asyncio.timeout(self.timeout + 20):
            async with self._lock:
                if self._owner is None or self._owner.done():
                    self._ready = asyncio.get_running_loop().create_future()
                    # The initiating caller can be canceled before startup fails.
                    self._ready.add_done_callback(
                        lambda future: future.exception() if not future.cancelled() else None
                    )
                    self._owner = asyncio.create_task(self._serve())
                await asyncio.shield(self._ready)
            future = asyncio.get_running_loop().create_future()
            await self._queue.put((name, arguments, future))
            try:
                return await future
            except BaseException:
                future.cancel()
                raise

    async def close(self):
        self._closed = True
        if self._owner and not self._owner.done():
            try:
                async with asyncio.timeout(self._shutdown_timeout):
                    await self._queue.put(None)
                    await asyncio.shield(self._owner)
            except TimeoutError:
                self._owner.cancel()
                await asyncio.gather(self._owner, return_exceptions=True)


def structured(result: Any) -> dict:
    value = result.structuredContent
    if value is None:
        for block in result.content:
            if block.type == "text":
                try:
                    value = json.loads(block.text)
                    break
                except (ValueError, TypeError):
                    continue
    if not isinstance(value, dict):
        raise ProviderUnavailable("Provider did not return structured catalog data.")
    return value
