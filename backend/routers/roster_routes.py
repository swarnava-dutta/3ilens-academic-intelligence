"""Batch roster: the students a batch has before any of their sheets arrive.

- GET /api/batches/{id}/students   -> list[BatchStudentOut], in the order saved
- PUT /api/batches/{id}/students   BatchStudentsInput {students: [{name, email?, roll_no?}]} replaces
                                   the list (names trimmed, emails lowercased, duplicates dropped,
                                   at most 500) -> list[BatchStudentOut]

Errors: 404 unknown_batch; 422 body validation (blank name, invalid email, more than 500 students).
"""
from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from database import Batch, BatchStudent, get_db
from errors import ApiError
from schemas import BatchStudentOut, BatchStudentsInput

router = APIRouter(tags=["Batch roster"])
DbSession = Annotated[Session, Depends(get_db)]


def _roster(db: Session, batch_id: int) -> list[BatchStudentOut]:
    if db.get(Batch, batch_id) is None:
        raise ApiError(404, f"Batch {batch_id} not found.", "unknown_batch")
    rows = db.scalars(select(BatchStudent).where(BatchStudent.batch_id == batch_id).order_by(BatchStudent.id))
    return [BatchStudentOut.model_validate(row) for row in rows]


@router.get("/api/batches/{batch_id}/students", response_model=list[BatchStudentOut])
def get_batch_students(batch_id: int, db: DbSession) -> list[BatchStudentOut]:
    return _roster(db, batch_id)


@router.put("/api/batches/{batch_id}/students", response_model=list[BatchStudentOut])
def put_batch_students(batch_id: int, body: BatchStudentsInput, db: DbSession) -> list[BatchStudentOut]:
    _roster(db, batch_id)
    db.execute(delete(BatchStudent).where(BatchStudent.batch_id == batch_id))
    db.add_all(BatchStudent(batch_id=batch_id, **s.model_dump()) for s in body.students)
    db.commit()
    return _roster(db, batch_id)
