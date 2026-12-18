from __future__ import annotations

from typing import Any

from ddtrace import tracer
from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

STATUS_FOR_CODE = {
    "validation_failed": 400,
    "unauthorized": 401,
    "forbidden": 403,
    "not_found": 404,
    "conflict": 409,
    "internal": 500,
    "upstream_error": 502,
}

_CODE_FOR_STATUS = {status: code for code, status in STATUS_FOR_CODE.items()}


class ApiError(Exception):
    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.status_code = STATUS_FOR_CODE[code]


def current_trace_id() -> str | None:
    span = tracer.current_root_span()
    return str(span.trace_id) if span is not None else None


def error_body(code: str, message: str) -> dict[str, Any]:
    return {"error": {"code": code, "message": message, "traceId": current_trace_id()}}


def install_error_handlers(app: FastAPI) -> None:
    @app.exception_handler(ApiError)
    async def _api_error(_: Request, exc: ApiError) -> JSONResponse:
        return JSONResponse(status_code=exc.status_code, content=error_body(exc.code, exc.message))

    @app.exception_handler(RequestValidationError)
    async def _validation(_: Request, exc: RequestValidationError) -> JSONResponse:
        first = exc.errors()[0] if exc.errors() else {}
        location = ".".join(str(part) for part in first.get("loc", ()) if part != "body")
        detail = first.get("msg", "invalid request")
        message = f"{location}: {detail}" if location else "Invalid request"
        return JSONResponse(status_code=400, content=error_body("validation_failed", message))

    @app.exception_handler(StarletteHTTPException)
    async def _http(_: Request, exc: StarletteHTTPException) -> JSONResponse:
        message = exc.detail if isinstance(exc.detail, str) else "Request failed"
        return JSONResponse(
            status_code=exc.status_code,
            content=error_body(_code_for_status(exc.status_code), message),
        )


def _code_for_status(status: int) -> str:
    if status >= 500:
        return "internal"
    return _CODE_FOR_STATUS.get(status, "validation_failed")
