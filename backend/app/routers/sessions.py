from datetime import date

from fastapi import APIRouter, Depends, Query, Request
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.agents.graph import run_handoff_after_complete
from app.database import get_db
from app.deps import get_current_user
from app.domain import sessions as session_domain
from app.domain import sets as set_domain
from app.models import User, WorkoutSession
from app.rate_limit import check_rate_limit, client_key
from app.schemas import SessionDetailOut, SessionOut, SetCreate, SetLogOut


def _session_out(session: WorkoutSession, set_count: int = 0) -> SessionOut:
    return SessionOut.model_validate(session).model_copy(update={"set_count": set_count})

router = APIRouter(prefix="/sessions", tags=["sessions"])


class CompleteBody(BaseModel):
    summary: str | None = None
    run_handoff: bool = True


class CompleteResponse(BaseModel):
    session: SessionOut
    handoff: dict | None = None


@router.post("/start", response_model=SessionOut, status_code=201)
def start_session(
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> SessionOut:
    return _session_out(session_domain.start_workout(db, user.id), set_count=0)


@router.post("/{session_id}/complete", response_model=CompleteResponse)
def complete_session(
    session_id: int,
    request: Request,
    body: CompleteBody | None = None,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> CompleteResponse:
    summary = body.summary if body else None
    run_handoff = body.run_handoff if body else True
    session = session_domain.complete_workout(db, user.id, session_id, summary)
    handoff = None
    if run_handoff:
        check_rate_limit(client_key(request, user.id))
        handoff = run_handoff_after_complete(db, user, session_id)
    return CompleteResponse(session=_session_out(session), handoff=handoff)


@router.post("/{session_id}/cancel", response_model=SessionOut)
def cancel_session(
    session_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> SessionOut:
    return _session_out(session_domain.cancel_workout(db, user.id, session_id))


@router.get("/active", response_model=SessionOut | None)
def active_session(
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> SessionOut | None:
    session = session_domain.get_active_session(db, user.id)
    return _session_out(session) if session else None


@router.get("", response_model=list[SessionOut])
def list_sessions(
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
    from_date: date | None = Query(default=None, alias="from"),
    to_date: date | None = Query(default=None, alias="to"),
    limit: int = Query(default=50, ge=1, le=200),
) -> list[SessionOut]:
    rows = session_domain.list_sessions(
        db, user.id, limit=limit, from_date=from_date, to_date=to_date
    )
    return [_session_out(session, set_count=count) for session, count in rows]


@router.get("/{session_id}", response_model=SessionDetailOut)
def session_detail(
    session_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> SessionDetailOut:
    session = session_domain.get_session_detail(db, user.id, session_id)
    return SessionDetailOut.model_validate(session).model_copy(
        update={"set_count": len(session.set_logs)}
    )


@router.post("/{session_id}/sets", response_model=SetLogOut, status_code=201)
def create_session_set(
    session_id: int,
    payload: SetCreate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> SetLogOut:
    return set_domain.create_set(db, user.id, session_id, payload)
