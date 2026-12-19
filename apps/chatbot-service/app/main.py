from __future__ import annotations

import logging
import uuid
from collections.abc import AsyncIterator
from typing import Annotated, Any

from fastapi import APIRouter, Depends, FastAPI, Request, Response
from fastapi.responses import JSONResponse, StreamingResponse
from pydantic import BaseModel, Field, field_validator

from app import observability
from app.auth import Principal, require_principal
from app.chat import run_chat_turn
from app.config import Settings
from app.container import Container, build_container
from app.errors import ApiError, install_error_handlers
from app.sse import sse_event
from app.store import text_of

router = APIRouter(prefix="/api/v1")
PrincipalDep = Annotated[Principal, Depends(require_principal)]


class ChatRequest(BaseModel):
    sessionId: str | None = None
    message: str = Field(min_length=1, max_length=4000)

    @field_validator("message")
    @classmethod
    def _not_blank(cls, value: str) -> str:
        stripped = value.strip()
        if not stripped:
            raise ValueError("message must not be blank")
        return stripped


def _parse_session_id(raw: str) -> str:
    try:
        return str(uuid.UUID(raw))
    except ValueError as exc:
        raise ApiError("validation_failed", "sessionId must be a UUID") from exc


def _container(request: Request) -> Container:
    return request.app.state.container


async def _require_owned(container: Container, session_id: str, member_id: int) -> None:
    if not await container.store.is_owned(session_id, member_id):
        raise ApiError("not_found", "Session not found")


@router.post("/chat")
async def post_chat(
    body: ChatRequest,
    request: Request,
    principal: PrincipalDep,
) -> StreamingResponse:
    container = _container(request)
    if body.sessionId is None:
        session_id = await container.store.create_session(principal.member_id)
    else:
        session_id = _parse_session_id(body.sessionId)
        await _require_owned(container, session_id, principal.member_id)

    async def stream() -> AsyncIterator[str]:
        yield sse_event("session", {"sessionId": session_id})
        async for event, data in run_chat_turn(
            container.deps,
            session_id=session_id,
            member_id=principal.member_id,
            token=principal.token,
            message=body.message,
        ):
            yield sse_event(event, data)

    return StreamingResponse(
        stream(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@router.get("/chat/sessions/{session_id}")
async def get_session(
    session_id: str,
    request: Request,
    principal: PrincipalDep,
) -> dict[str, Any]:
    container = _container(request)
    sid = _parse_session_id(session_id)
    await _require_owned(container, sid, principal.member_id)
    messages = []
    for item in await container.store.all_messages(sid):
        text = text_of(item.content)
        if text is None:
            continue
        messages.append(
            {
                "role": item.role,
                "content": text,
                "createdAt": item.created_at.isoformat().replace("+00:00", "Z"),
            }
        )
    return {"sessionId": sid, "messages": messages}


@router.delete("/chat/sessions/{session_id}", status_code=204)
async def delete_session(
    session_id: str,
    request: Request,
    principal: PrincipalDep,
) -> Response:
    container = _container(request)
    sid = _parse_session_id(session_id)
    if not await container.store.delete(sid, principal.member_id):
        raise ApiError("not_found", "Session not found")
    return Response(status_code=204)


def create_app(settings: Settings | None = None, container: Container | None = None) -> FastAPI:
    settings = settings or Settings.from_env()
    observability.configure(settings)
    container = container or build_container(settings)

    app = FastAPI(title="HealthWeb Chatbot", version=settings.dd_version)
    app.state.settings = settings
    app.state.container = container
    install_error_handlers(app)

    @app.get("/healthz")
    async def healthz() -> dict[str, str]:
        return {"status": "ok"}

    @app.get("/readyz")
    async def readyz() -> JSONResponse:
        try:
            await container.store.ping()
        except Exception as exc:
            observability.log(
                logging.ERROR, "readyz.failed", exc=exc, route="/readyz", code=type(exc).__name__
            )
            return JSONResponse(status_code=503, content={"status": "unavailable"})
        return JSONResponse(content={"status": "ready"})

    app.include_router(router)
    return app


app = create_app()
