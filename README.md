# 3iLens Academic Intelligence - Proof of Concept

3iLens grades printed or typed answer sheets and voice answers against a test's
question paper or answer key. It turns the results into student reports, study
plans, cohort intelligence and institute performance views.

## Run in Docker

The app runs in Docker using two containers, `backend` and `frontend`, defined in
[docker-compose.yml](docker-compose.yml).

1. Double-click `start.bat`. It calls `scripts/docker-up.ps1` to install Docker
   Desktop if missing or start it if stopped. After a new installation, open
   Docker Desktop once to finish setup, then run `start.bat` again.
2. If `.env` is missing, the script creates it with empty `ANTHROPIC_API_KEY` and
   `OPENAI_API_KEY` entries. It creates and keeps the two container secrets,
   `INTERNAL_API_TOKEN` and `SESSION_SECRET`, in `.env.docker`.
3. The first run builds both images. Later runs rebuild only when code changed.
   Both containers start in parallel; once they respond, the browser opens
   <http://localhost:3000>.

Add the keys to `.env` for live grading and voice transcription. Every setting
and its default is documented in [API_CONTRACT.md](API_CONTRACT.md), under
**Settings**. Stop and start the containers after changing settings.

Double-click `stop.bat` to stop both containers. The containers and database
volume are kept for the next start. The web app uses port 3000 and the backend
uses port 8000; API documentation is at <http://localhost:8000/docs>.

The backend keeps its own SQLite database in a Docker volume. On its first start,
it imports `backend/3ilens.db` once; later starts keep using the volume's database.
The `uploads/` and `artifacts/` folders are shared between Docker and the repo.

## Demo accounts and roles

The sign-in page has role tabs. The demo accounts are unchanged:

| Role | Email | Password | Home | Main views |
| --- | --- | --- | --- | --- |
| Student | `student@3ilens.test` | `demo-student` | `/student` | Tests, results, study plan and progress. |
| Faculty | `faculty@3ilens.test` | `demo-faculty` | `/faculty` | Dashboard (cohort intelligence), assessment planning, intake, review and interventions. |
| Institute owner (admin account) | `admin@3ilens.test` | `demo-admin` | `/institute` | Branches in several cities, faculty per branch, and branch and faculty performance, with one branch selector. |

## What the demo covers

- Intake of single sheets, folders or batches: PDF, images, typed DOCX and voice
  recordings, with a question paper or answer key. Real answer sheets are printed
  or typed.
- MCQ scoring from the key, written-answer grading, reading review, re-grading and
  report release. Reports include scores, chapter mastery, exam behaviour and a
  Preparation ROI study plan.
- Tests built from NEET/AIPMT past-paper questions: approve, save, print and assign
  to a batch or directly to student emails. Students can take assigned tests
  online and build their own practice tests.
- Faculty's Today row, approval beside the preview, inline release checks and
  **Log intervention** with a deadline, status and retest.
- Student and cohort reports, PDF downloads, intervention outcomes and LMS
  exports; multi-branch institute views for branches, staff and performance.
- Sign-in role tabs and the approved demo look across the three roles.

Institute-graded reports stay hidden from students until released. Students' own
practice stays private until shared; worked solutions remain staff-only.
Sample data and simulated outputs are labelled in the app.

## Demo data

[scripts/seed_demo_institute.py](scripts/seed_demo_institute.py) seeds 4 branches,
11 faculty and 64 demo students. It can be run repeatedly; `DATABASE_URL` selects
the database and `--dry-run` previews counts without changing data. The running
app uses the Docker volume's database, separate from `backend/3ilens.db`.

## Developer note

With dependencies installed, developers can run `uvicorn main:app` from
`backend/` and `npm run dev` from `frontend/` in separate terminals.

## Reference and limits

See [STATUS.md](STATUS.md) for current features and remaining checks,
[API_CONTRACT.md](API_CONTRACT.md) for API details and settings, and
[docs/POC_SPEC.md](docs/POC_SPEC.md) for the original brief.

Demo credentials are public and the staff API remains open. Production
authentication and API authorization are outside this PoC. WhatsApp delivery is
simulated; Preparation ROI and what-if projections are illustrative.
