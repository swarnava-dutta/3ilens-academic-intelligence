from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends
from sqlalchemy import select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from database import Batch, BatchStudent, Branch, Institution, Staff, StudentSubmission, get_db
from errors import ApiError
from hashing import student_key
from owner import student_count
from schemas import BranchInput, BranchOut, BranchPatchInput, StaffInput, StaffOut, StaffPatchInput
from visibility import staff_visible_clause

router = APIRouter(tags=["Organisation"])
DbSession = Annotated[Session, Depends(get_db)]


def _institution(db: Session, institution_id: int | None) -> Institution:
    row = db.get(Institution, institution_id) if institution_id is not None else db.scalar(
        select(Institution).order_by(Institution.id).limit(1)
    )
    if row is None:
        raise ApiError(404, "Institution not found.", "unknown_institution")
    return row


def _branch(db: Session, branch_id: int, institution_id: int) -> Branch:
    row = db.get(Branch, branch_id)
    if row is None or row.institution_id != institution_id:
        raise ApiError(404, "Branch not found in this institution.", "unknown_branch")
    return row


def _branches_out(db: Session, institution_id: int) -> list[BranchOut]:
    branches = list(db.scalars(select(Branch).where(Branch.institution_id == institution_id).order_by(Branch.id)))
    batches = list(db.execute(select(Batch.id, Batch.branch_id).where(Batch.institution_id == institution_id)))
    faculty = list(db.execute(select(Staff.branch_id).where(
        Staff.institution_id == institution_id, Staff.role == "faculty"
    )))
    students: dict[int, set[str]] = {}
    for row in db.execute(select(Batch.branch_id, StudentSubmission.student_ref, StudentSubmission.student_name)
                          .join(StudentSubmission, StudentSubmission.batch_id == Batch.id)
                          .where(Batch.institution_id == institution_id, staff_visible_clause())):
        students.setdefault(row.branch_id, set()).add(student_key(row))
    roster: dict[int, list] = {}  # rostered students count too (owner.student_count)
    for row in db.execute(select(Batch.branch_id, BatchStudent.name, BatchStudent.email, BatchStudent.roll_no)
                          .join(BatchStudent, BatchStudent.batch_id == Batch.id)
                          .where(Batch.institution_id == institution_id).order_by(BatchStudent.id)):
        roster.setdefault(row.branch_id, []).append(row)
    return [BranchOut(id=b.id, name=b.name, city=b.city,
                      batch_ids=[r.id for r in batches if r.branch_id == b.id],
                      faculty_count=sum(r.branch_id == b.id for r in faculty),
                      student_count=student_count(students.get(b.id, set()), roster.get(b.id, []))) for b in branches]


def _staff_out(db: Session, row: Staff) -> StaffOut:
    branch = db.get(Branch, row.branch_id) if row.branch_id is not None else None
    ids = list(db.scalars(select(Batch.id).where(Batch.faculty_id == row.id,
                                               Batch.institution_id == row.institution_id).order_by(Batch.id)))
    return StaffOut(id=row.id, name=row.name, email=row.email, role=row.role,
                    branch_id=row.branch_id, branch_name=branch.name if branch else None,
                    subjects=row.subjects or [], batch_ids=ids)


@router.get("/api/branches", response_model=list[BranchOut])
def get_branches(db: DbSession, institution_id: int | None = None) -> list[BranchOut]:
    return _branches_out(db, _institution(db, institution_id).id)


@router.post("/api/branches", response_model=BranchOut, status_code=201)
def create_branch(body: BranchInput, db: DbSession, institution_id: int | None = None) -> BranchOut:
    institution = _institution(db, institution_id)
    row = Branch(institution_id=institution.id, **body.model_dump())
    db.add(row)
    db.commit()
    return next(b for b in _branches_out(db, institution.id) if b.id == row.id)


@router.patch("/api/branches/{branch_id}", response_model=BranchOut)
def update_branch(branch_id: int, body: BranchPatchInput, db: DbSession,
                  institution_id: int | None = None) -> BranchOut:
    institution = _institution(db, institution_id)
    row = _branch(db, branch_id, institution.id)
    for key, value in body.model_dump(exclude_unset=True).items():
        if value is None:
            raise ApiError(422, f"{key} cannot be null.", "invalid_request")
        setattr(row, key, value)
    db.commit()
    return next(b for b in _branches_out(db, institution.id) if b.id == row.id)


@router.get("/api/staff", response_model=list[StaffOut])
def get_staff(db: DbSession, branch_id: int | None = None,
              institution_id: int | None = None) -> list[StaffOut]:
    institution = _institution(db, institution_id)
    query = select(Staff).where(Staff.institution_id == institution.id).order_by(Staff.id)
    if branch_id is not None:
        _branch(db, branch_id, institution.id)
        query = query.where(Staff.branch_id == branch_id)
    rows = list(db.scalars(query))
    branches = {b.id: b.name for b in db.scalars(select(Branch).where(Branch.institution_id == institution.id))}
    batches = list(db.execute(select(Batch.id, Batch.faculty_id).where(Batch.institution_id == institution.id)
                             .order_by(Batch.id)))
    return [StaffOut(id=r.id, name=r.name, email=r.email, role=r.role, branch_id=r.branch_id,
                     branch_name=branches.get(r.branch_id), subjects=r.subjects or [],
                     batch_ids=[b.id for b in batches if b.faculty_id == r.id]) for r in rows]


@router.post("/api/staff", response_model=StaffOut, status_code=201)
def create_staff(body: StaffInput, db: DbSession, institution_id: int | None = None) -> StaffOut:
    institution = _institution(db, institution_id)
    if body.branch_id is not None:
        _branch(db, body.branch_id, institution.id)
    row = Staff(institution_id=institution.id, **body.model_dump())
    db.add(row)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise ApiError(409, "This email is already used by staff in this institution.", "staff_email_taken") from None
    return _staff_out(db, row)


@router.patch("/api/staff/{staff_id}", response_model=StaffOut)
def update_staff(staff_id: int, body: StaffPatchInput, db: DbSession,
                 institution_id: int | None = None) -> StaffOut:
    institution = _institution(db, institution_id)
    row = db.get(Staff, staff_id)
    if row is None or row.institution_id != institution.id:
        raise ApiError(404, "Staff not found in this institution.", "unknown_staff")
    if body.branch_id is not None:
        _branch(db, body.branch_id, institution.id)
    for key, value in body.model_dump(exclude_unset=True).items():
        if value is None and key != "branch_id":
            raise ApiError(422, f"{key} cannot be null.", "invalid_request")
        setattr(row, key, value)
    try:
        if "name" in body.model_fields_set:
            db.execute(update(Batch).where(Batch.institution_id == institution.id, Batch.faculty_id == row.id)
                       .values(faculty_lead=row.name))
        db.commit()
    except IntegrityError:
        db.rollback()
        raise ApiError(409, "This email is already used by staff in this institution.", "staff_email_taken") from None
    return _staff_out(db, row)
