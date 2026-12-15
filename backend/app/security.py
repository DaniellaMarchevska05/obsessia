"""Bound request bytes before JSON or multipart parsers allocate storage."""

import asyncio

from starlette.datastructures import MutableHeaders
from starlette.responses import JSONResponse

SECURITY_HEADERS = {
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": "no-store",
    "Referrer-Policy": "no-referrer",
    "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
}


class PasswordWork:
    """Bound native Argon2 jobs, including jobs whose HTTP request was cancelled."""

    def __init__(self, concurrency=2):
        self._slots = asyncio.Semaphore(concurrency)
        self._tasks = set()

    async def run(self, function, *args):
        await self._slots.acquire()
        task = asyncio.create_task(asyncio.to_thread(function, *args))
        self._tasks.add(task)

        def finished(task):
            self._tasks.discard(task)
            self._slots.release()
            # A disconnected requester may no longer be awaiting this exception.
            if not task.cancelled():
                task.exception()

        task.add_done_callback(finished)
        # Cancelling to_thread does not stop its native worker. Keep the reservation
        # until the worker actually finishes, rather than freeing it on disconnect.
        return await asyncio.shield(task)

    async def close(self):
        if self._tasks:
            await asyncio.gather(*self._tasks, return_exceptions=True)


class SecurityHeadersMiddleware:
    """Apply response policy to early rejections and timeouts as well as routes."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)

        async def secured_send(message):
            if message["type"] == "http.response.start":
                headers = MutableHeaders(scope=message)
                headers.update(SECURITY_HEADERS)
            await send(message)

        await self.app(scope, receive, secured_send)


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
