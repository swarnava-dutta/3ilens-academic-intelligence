3iLens: Academic Intelligence Platform (Docker package)
=========================================================

What you need
-------------
- Windows 10 or 11, 64-bit, with about 8 GB RAM free.
- Docker Desktop. If it is missing, start.bat installs it for you; Windows may ask for permission.

Start
-----
1. Unzip this folder anywhere.
2. Double-click start.bat. The first run loads the two images, which takes about a minute.
   If Docker Desktop was just installed, it may ask you to accept its terms, update WSL or restart
   Windows. Do that, then double-click start.bat again.
3. Your browser opens http://localhost:3000.

Stop
----
Double-click stop.bat. Your data is kept for the next start.

Sign in (demo accounts)
-----------------------
Pick the role tab on the sign-in page and press "Use the ... demo", or type the account below.

  Student          student@3ilens.test / demo-student   (signs in as the demo student Aditi Sharma)
  Faculty          faculty@3ilens.test / demo-faculty
  Institute owner  admin@3ilens.test   / demo-admin

What is inside
--------------
- 3ilens-images.tar.gz: two images. 3ilens-backend is the API on port 8000; 3ilens-frontend is the web app on port 3000.
- docker-compose.yml, start.bat, stop.bat, and .env (settings: paste your API keys there; it ships with no keys).
- A question bank of past NEET and AIPMT papers, inside the backend image, for mock tests and question papers.
- The first start fills a synthetic demo institute:
  - 4 branches in Kolkata, Delhi and Kota;
  - faculty for each branch;
  - demo students with graded tests.
  To start empty, set SEED_DEMO_INSTITUTE to "0" in docker-compose.yml before the first start.

Optional: API keys
------------------
The first start.bat run asks for the Anthropic key (press Enter to skip). Or open the .env file in this folder and set:
  ANTHROPIC_API_KEY=<your key>   grades newly uploaded answer sheets and drafts answer keys
  OPENAI_API_KEY=<your key>      transcribes spoken (voice) answers
Then run stop.bat and start.bat again. Without keys you can still sign in as every role, browse the demo
institute (dashboards, reports, branches, faculty, interventions), and take and assign online tests.

Notes
-----
- This package holds no real student data.
- To remove 3iLens completely, open a terminal in this folder and run: docker compose down -v
  This deletes the demo data.
