"""Bound request bytes before JSON or multipart parsers allocate storage."""

import asyncio

from starlette.responses import JSONResponse


class BodyLimitMiddleware:
    def __init__(self, app, limit=6 * 1024 * 1024):
        self.app, self.limit = app, limit

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        body = bytearray()
        while True:
            message = await receive()
            if message["type"] == "http.disconnect":
                return
            chunk = message.get("body", b"")
            if len(body) + len(chunk) > self.limit:
                return await JSONResponse({"detail": "Request too large"}, status_code=413)(
                    scope, receive, send
                )
            body.extend(chunk)
            if not message.get("more_body", False):
                break

        sent = False

        async def replay():
            nonlocal sent
            if not sent:
                sent = True
                message = {"type": "http.request", "body": bytes(body), "more_body": False}
                body.clear()
                return message
            return await receive()

        await self.app(scope, replay, send)


class RequestDeadlineMiddleware:
    """Cancel the entire ASGI request, including BaseHTTPMiddleware child tasks."""

    def __init__(self, app, default_seconds=45, discovery_seconds=190):
        self.app = app
        self.default_seconds = default_seconds
        self.discovery_seconds = discovery_seconds

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        started = False

        async def tracked_send(message):
            nonlocal started
            if message["type"] == "http.response.start":
                started = True
            await send(message)

        budget = (
            self.discovery_seconds
            if scope.get("path") in ("/api/discover", "/api/identify-image")
            else self.default_seconds
        )
        try:
            async with asyncio.timeout(budget):
                await self.app(scope, receive, tracked_send)
        except TimeoutError:
            if not started:
                await JSONResponse({"detail": "Request deadline exceeded"}, status_code=504)(
                    scope, receive, send
                )
