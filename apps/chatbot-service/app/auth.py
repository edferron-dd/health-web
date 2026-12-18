from __future__ import annotations

from dataclasses import dataclass

import jwt
from fastapi import Request

from app.config import Settings
from app.errors import ApiError

_INVALID = "Invalid or missing bearer token"


@dataclass(frozen=True)
class Principal:
    member_id: int
    token: str


def bearer_token(authorization: str | None) -> str:
    if not authorization or not authorization.lower().startswith("bearer "):
        raise ApiError("unauthorized", _INVALID)
    token = authorization[7:].strip()
    if not token:
        raise ApiError("unauthorized", _INVALID)
    return token


def verify_token(token: str, settings: Settings) -> Principal:
    try:
        claims = jwt.decode(
            token,
            settings.jwt_signing_key,
            algorithms=["HS256"],
            audience=settings.jwt_audience,
            issuer=settings.jwt_issuer,
            options={"require": ["exp", "iat", "sub"]},
        )
        member_id = int(claims["sub"])
    except (jwt.PyJWTError, KeyError, TypeError, ValueError) as exc:
        raise ApiError("unauthorized", _INVALID) from exc
    return Principal(member_id=member_id, token=token)


def require_principal(request: Request) -> Principal:
    token = bearer_token(request.headers.get("authorization"))
    return verify_token(token, request.app.state.settings)
