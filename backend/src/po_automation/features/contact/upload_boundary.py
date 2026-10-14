"""Bound public multipart bodies before buffering and add standard throttle response headers."""

from starlette.exceptions import HTTPException
from starlette.responses import JSONResponse


class ContactUploadBoundary:
    def __init__(self, app, *, max_bytes: int):
        self.app = app
        self.max_bytes = max_bytes + 65536

    async def __call__(self, scope, receive, send):
        if (
            scope["type"] != "http"
            or scope["method"] != "POST"
            or scope["path"].rstrip("/") != "/api/v1/contact-submissions"
        ):
            return await self.app(scope, receive, send)
        headers = dict(scope["headers"])
        length = headers.get(b"content-length", b"0")
        if not length.isdigit() or int(length) > self.max_bytes:
            response = JSONResponse(
                {
                    "type": "about:blank",
                    "title": "Payload too large",
                    "status": 413,
                    "detail": "The upload exceeds the request size limit.",
                    "code": "contact.too_large",
                },
                status_code=413,
                media_type="application/problem+json",
            )
            return await response(scope, receive, send)
        received = 0

        async def bounded_receive():
            nonlocal received
            message = await receive()
            if message["type"] == "http.request":
                received += len(message.get("body", b""))
                if received > self.max_bytes:
                    raise HTTPException(413, "The upload exceeds the request size limit.")
            return message

        async def response_send(message):
            if message["type"] == "http.response.start" and message["status"] == 429:
                message = {**message, "headers": [*message.get("headers", []), (b"retry-after", b"60")]}
            return await send(message)

        await self.app(scope, bounded_receive, response_send)
