from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.database import get_db
from app.deps import get_current_user
from app.models import User
from app.schemas import UserOut, UserPatch

router = APIRouter(tags=["auth"])


@router.get("/me", response_model=UserOut)
def me(user: User = Depends(get_current_user)) -> User:
    return user


@router.patch("/me", response_model=UserOut)
def patch_me(
    payload: UserPatch,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> User:
    user.unit_preference = payload.unit_preference
    db.add(user)
    db.commit()
    db.refresh(user)
    return user
