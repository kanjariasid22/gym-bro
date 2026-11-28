"""Program CRUD domain — archive-on-upsert, one active per user."""

from __future__ import annotations

from datetime import date, datetime, timedelta, timezone

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.domain.exercises import normalize_key, resolve_exercise_name, title_case_fallback
from app.models import PlannedExercise, Program, ProgramDay, ProgramStatus
from app.schemas import PlannedExerciseIn, ProgramDayIn, ProgramPut


def _with_days():
    return selectinload(Program.days).selectinload(ProgramDay.exercises)


def _daterange(start: date, end: date):
    cur = start
    while cur <= end:
        yield cur
        cur += timedelta(days=1)


# Hard cap so a far/typo end_date cannot insert unbounded rows.
MAX_PROGRAM_SPAN_DAYS = 180


def _copy_exercises(exercises: list[PlannedExerciseIn]) -> list[PlannedExerciseIn]:
    return [
        PlannedExerciseIn(
            raw_name=ex.raw_name,
            canonical_name=ex.canonical_name,
            normalized_key=ex.normalized_key,
            target_sets=ex.target_sets,
            target_reps=ex.target_reps,
            notes=ex.notes,
            order_index=ex.order_index,
        )
        for ex in exercises
    ]


def _clamp_end(start: date, end: date) -> date:
    if end < start:
        return start
    max_end = start + timedelta(days=MAX_PROGRAM_SPAN_DAYS - 1)
    return end if end <= max_end else max_end


def is_sparse_weekday_template(indices: list[int]) -> bool:
    """True only for gappy weekday slots in 0..6 (e.g. 0 and 3).

    Dense consecutive templates — including length 6 and 7, and typical 1..n
    Guide plans — must rotate day-by-day instead of mapping onto weekdays.
    """
    if not indices:
        return False
    if any(i < 0 or i > 6 for i in indices):
        return False
    unique = sorted(set(indices))
    span = unique[-1] - unique[0]
    # Gaps in the index set ⇒ weekday slots. Dense 0..n or 1..n ⇒ rotate.
    return span >= len(unique)


def pick_undated_template_day(
    days: list[ProgramDay],
    *,
    on: date,
    start: date | None = None,
) -> ProgramDay | None:
    """Pick today's template for a legacy undated program."""
    undated = [d for d in days if d.scheduled_date is None]
    if not undated:
        return None
    templates = sorted(undated, key=lambda d: d.day_index)
    indices = [d.day_index for d in templates]
    if is_sparse_weekday_template(indices):
        slots = {d.day_index: d for d in templates}
        return slots.get(on.weekday())
    origin = start or on
    offset = (on - origin).days
    if offset < 0:
        offset = 0
    return templates[offset % len(templates)]


def expand_program_days(
    days: list[ProgramDayIn],
    *,
    end_date: date | None,
    start_date: date | None = None,
) -> list[ProgramDayIn]:
    """Turn sparse/template days into one dated day per calendar date.

    - If every day already has ``scheduled_date``, fill any gaps through
      ``end_date`` (or the max scheduled date) with Rest, then return.
    - Otherwise expand templates from ``start_date`` (default: today) through
      ``end_date`` (default: start + len(templates) - 1).
    - Sparse weekday slots in 0..6 (e.g. 0 and 3) map onto weekdays; otherwise
      templates rotate across consecutive calendar days (include empty-exercise
      Rest days in the template when you want rest days in the rotation).
    - Expansion is capped at ``MAX_PROGRAM_SPAN_DAYS``.
    """
    if not days:
        return []

    start = start_date or date.today()

    if all(d.scheduled_date is not None for d in days):
        by_date = {d.scheduled_date: d for d in days if d.scheduled_date is not None}
        range_start = min(by_date)
        range_end = _clamp_end(range_start, end_date or max(by_date))
        filled: list[ProgramDayIn] = []
        for i, d in enumerate(_daterange(range_start, range_end)):
            existing = by_date.get(d)
            if existing is not None:
                filled.append(
                    ProgramDayIn(
                        day_index=i + 1,
                        label=existing.label,
                        scheduled_date=d,
                        exercises=_copy_exercises(existing.exercises),
                    )
                )
            else:
                filled.append(
                    ProgramDayIn(
                        day_index=i + 1,
                        label="Rest",
                        scheduled_date=d,
                        exercises=[],
                    )
                )
        return filled

    end = _clamp_end(
        start,
        end_date or (start + timedelta(days=max(0, len(days) - 1))),
    )

    templates = sorted(days, key=lambda d: d.day_index)
    indices = [d.day_index for d in templates]
    use_weekly = is_sparse_weekday_template(indices)

    expanded: list[ProgramDayIn] = []
    if use_weekly:
        slots = {d.day_index: d for d in templates}
        for i, d in enumerate(_daterange(start, end)):
            t = slots.get(d.weekday())
            if t is None or not t.exercises:
                expanded.append(
                    ProgramDayIn(
                        day_index=i + 1,
                        label=(t.label if t and t.label else "Rest"),
                        scheduled_date=d,
                        exercises=[],
                    )
                )
            else:
                expanded.append(
                    ProgramDayIn(
                        day_index=i + 1,
                        label=t.label or f"Day {t.day_index}",
                        scheduled_date=d,
                        exercises=_copy_exercises(t.exercises),
                    )
                )
    else:
        for i, d in enumerate(_daterange(start, end)):
            t = templates[i % len(templates)]
            rest = not t.exercises
            expanded.append(
                ProgramDayIn(
                    day_index=i + 1,
                    label=t.label or ("Rest" if rest else f"Day {t.day_index}"),
                    scheduled_date=d,
                    exercises=[] if rest else _copy_exercises(t.exercises),
                )
            )
    return expanded


def get_current_program(db: Session, user_id: int) -> Program | None:
    return db.scalar(
        select(Program)
        .options(_with_days())
        .where(
            Program.user_id == user_id,
            Program.status == ProgramStatus.active.value,
        )
        .order_by(Program.updated_at.desc())
    )


def list_programs(db: Session, user_id: int) -> list[Program]:
    return list(
        db.scalars(
            select(Program)
            .where(Program.user_id == user_id)
            .order_by(Program.created_at.desc())
        ).all()
    )


def get_program_detail(db: Session, user_id: int, program_id: int) -> Program:
    prog = db.scalar(
        select(Program)
        .options(_with_days())
        .where(Program.id == program_id, Program.user_id == user_id)
    )
    if prog is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Program not found")
    return prog


def _archive_active(db: Session, user_id: int) -> None:
    now = datetime.now(timezone.utc)
    actives = list(
        db.scalars(
            select(Program).where(
                Program.user_id == user_id,
                Program.status == ProgramStatus.active.value,
            )
        ).all()
    )
    for prog in actives:
        prog.status = ProgramStatus.archived.value
        prog.archived_at = now
        prog.updated_at = now


def upsert_program(db: Session, user_id: int, payload: ProgramPut) -> Program:
    """Archive current active program (if any), then insert a new active program."""
    _archive_active(db, user_id)
    db.flush()

    program = Program(
        user_id=user_id,
        status=ProgramStatus.active.value,
        goals=payload.goals,
        end_date=payload.end_date,
        notes=payload.notes,
    )
    db.add(program)
    db.flush()

    days = expand_program_days(
        list(payload.days),
        end_date=payload.end_date,
        start_date=date.today(),
    )

    for day_in in days:
        day = ProgramDay(
            program_id=program.id,
            day_index=day_in.day_index,
            label=day_in.label,
            scheduled_date=day_in.scheduled_date,
        )
        db.add(day)
        db.flush()

        for i, ex_in in enumerate(day_in.exercises):
            if ex_in.canonical_name and ex_in.normalized_key:
                raw = ex_in.raw_name
                canonical = ex_in.canonical_name
                key = ex_in.normalized_key
            else:
                resolved = resolve_exercise_name(db, user_id, ex_in.raw_name)
                raw = resolved.raw_name
                canonical = ex_in.canonical_name or resolved.canonical_name
                key = ex_in.normalized_key or resolved.normalized_key
                if not key:
                    key = normalize_key(canonical or title_case_fallback(raw))

            db.add(
                PlannedExercise(
                    program_day_id=day.id,
                    order_index=ex_in.order_index if ex_in.order_index else i,
                    raw_name=raw,
                    canonical_name=canonical,
                    normalized_key=key,
                    target_sets=ex_in.target_sets,
                    target_reps=ex_in.target_reps,
                    notes=ex_in.notes,
                )
            )

    db.commit()
    return get_current_program(db, user_id)  # type: ignore[return-value]
