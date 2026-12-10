# 3iLens PoC - Project status

_Last updated: 2026-12-10._

## Running the app

The app runs in Docker: `backend` and `frontend` from `docker-compose.yml`.
Double-click `start.bat` to install or start Docker Desktop, create a minimal
`.env` if missing (`ANTHROPIC_API_KEY`, `OPENAI_API_KEY`), and keep the two container
secrets in `.env.docker`. It builds on the first run, rebuilds only when code
changed, starts both containers in parallel and opens <http://localhost:3000>.
After a new Docker Desktop installation, finish its setup and run `start.bat`
again. `stop.bat` stops both containers and keeps their data.

The backend has its own SQLite database in a Docker volume, imported once from
`backend/3ilens.db`. `uploads/` and `artifacts/` are shared with the repo. Every
setting and default is in [API_CONTRACT.md](API_CONTRACT.md), under **Settings**.

Developer note: with dependencies installed, run `uvicorn main:app` in `backend/`
and `npm run dev` in `frontend/` in separate terminals.

## Implemented

- Student area: `/student`, with assigned tests, private practice, results, study
  plan and progress. Institute-graded reports appear only after release.
- Faculty area: `/faculty`; **Dashboard** is cohort intelligence. Assessment
  planning, intake, review, students and interventions are available here.
- Institute owner area: `/institute`, using the unchanged admin demo account.
  Multi-branch institutes support branches in several cities, staff and faculty
  per branch, branch and faculty analytics, and one branch selector.
- Tests can be assigned to a batch or directly to student emails, with deadlines
  and result-release policies. Saved papers can be printed or taken online.
- Faculty workflow: a **Today** row, **Approve** beside the preview, inline release
  checks, and **Log intervention** with a deadline, status and retest.
- Demo seed: `scripts/seed_demo_institute.py` adds 4 branches, 11 faculty and
  64 demo students.
- Sign-in role tabs and the approved demo look. Student, faculty and institute
  owner credentials are unchanged; see [README.md](README.md).
- Printed or typed sheets and voice intake, answer keys per intake, MCQ and
  written-answer grading, reading review, retries and re-grading.
- Student and cohort reports, chapter mastery, exam behaviour, Preparation ROI,
  intervention outcomes, PDF downloads, LMS exports and owner what-if views.
  Sample data and simulated outputs are labelled.

## Verification and remaining checks

Recorded checks from 2026-12-09 include backend tests and targeted rechecks, plus
frontend types, lint and a production build. Earlier live pipeline, UI and PDF
checks are partial, dated evidence. They do not establish a full walkthrough of
the current Docker and multi-branch flows.

- Complete a live Docker walkthrough of all three roles, assignments, review,
  release, interventions and branch/faculty analytics.
- Finish live checks for voice intake, DOCX, retries, edited answer keys, cohort
  PDFs, LMS key handling and the remaining sample-data walkthrough.
- Review required-step rounding, grading drift, and differences between the web
  and PDF study-plan ordering. Confirm exam date, pricing and pattern thresholds.

## PoC limits

Demo credentials are public; the staff API remains open. Production
authentication, API authorization, cloud infrastructure and India-only data
residency remain outside the PoC. WhatsApp delivery is simulated. Preparation
ROI and what-if projections are illustrative, and intervention outcomes are
observational.
