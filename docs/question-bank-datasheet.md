# NEET question bank: datasheet

Figures as of 9 December 2026, counted from `backend/3ilens.db`. This sheet describes what is in the bank, where it came from, how it was checked and what it cost.

## 1. What the bank is

- **51 past papers, 9,436 multiple-choice questions**: AIPMT 1988-2015 (31 papers, 5,696 questions) and NEET 2013-2026 (20 papers, 3,740 questions). Every year from 1988 to 2026 has at least one paper. English only.
- Each question is stored once: an image cut from the printed page, figure images, the printed answer, a typed copy of the text and options (maths in LaTeX), a chapter, a topic, a format, a difficulty and a worked solution.
- Mock tests and practice tests are drawn from it with no model call. **The default pool holds 7,865 distinct questions.** These are answered, in syllabus, not set aside, and each repeat is counted once. That is enough for 37 full 180-question NEET mocks with no shared question. Zoology runs out first.

## 2. Sources and rights

This section states facts and is not legal advice.

- **Files:** ExamGOAL "PYQ PDF" editions (pdf.questions.examgoal.com), downloaded by hand into `.run\neet-papers\`, which is not in git. Each paper stores its file name and SHA-256. No source URL was recorded, because `--source-url` was not used.
- **Who owns what:** the question papers belong to the exam bodies. CBSE ran AIPMT and NEET up to 2018, and NTA from 2019. The PDFs are ExamGOAL's compilation: its typesetting, answer keys and "Out of syllabus" grouping. ExamGOAL's terms forbid reuse without its written permission.
- **What the bank keeps:** crops of the ExamGOAL pages with the tiled page watermark removed. Some figures still carry other sites' watermarks.
- **Current position:** the papers were downloaded for personal use. Commercial reuse, such as selling tests or showing the bank to paying institutes, needs permission from ExamGOAL for its PDFs and from NTA/CBSE for the papers. The typed text, tags and solutions are derived from the papers, so they do not change this.
- Rebuilding from official NTA/CBSE copies would remove the ExamGOAL dependency but not the NTA/CBSE one. It would also need a new parser, because the current one reads only the ExamGOAL layout.

## 3. Coverage

| Era | Papers | Questions | Out of syllabus | With figures | Set aside | In default pool |
|---|---:|---:|---:|---:|---:|---:|
| 1988-1997 | 10 | 1,796 | 277 | 40 | 123 | 1,393 |
| 1998-2009 | 12 | 2,400 | 313 | 146 | 135 | 1,953 |
| 2010-2012 | 6 | 960 | 120 | 114 | 32 | 804 |
| 2013-2020 | 13 | 2,340 | 319 | 220 | 51 | 1,976 |
| 2021-2024 | 7 | 1,400 | 160 | 162 | 34 | 1,209 |
| 2025-2026 | 3 | 540 | 0 | 78 | 10 | 530 |
| **Total** | **51** | **9,436** | **1,189** | **760** | **385** | **7,865** |

| Era | Papers in the bank | Questions per paper |
|---|---|---|
| 1988-1997 | AIPMT, one a year | 132-207 |
| 1998-2009 | AIPMT, one a year | 200 |
| 2010-2012 | AIPMT Prelims and Mains, each year | 200 and 120 |
| 2013-2020 | NEET 2013 and 2013 (Karnataka); AIPMT 2014, 2015 and the cancelled 2015 paper; NEET 2016 Phases 1 and 2, 2017, 2018, 2019 and 2019 (Odisha), 2020 Phases 1 and 2 | 180 |
| 2021-2024 | NEET 2021; 2022 Phases 1 and 2; 2023 and 2023 Manipur; 2024 and the 2024 re-examination | 200 (180 answered) |
| 2025-2026 | NEET 2025, NEET 2026 and RE-NEET 2026 | 180 |

| Section | Questions | Out of syllabus | With figures | Two accepted answers | No printed answer | Set aside | In default pool |
|---|---:|---:|---:|---:|---:|---:|---:|
| Physics | 2,346 | 187 | 349 | 1 | 4 | 62 | 2,074 |
| Chemistry | 2,352 | 378 | 305 | 12 | 2 | 107 | 1,881 |
| Botany | 2,835 | 467 | 62 | 2 | 1 | 131 | 2,241 |
| Zoology | 1,900 | 156 | 44 | 6 | 0 | 82 | 1,669 |
| Biology (not split) | 3 | 1 | 0 | 0 | 1 | 3 | 0 |
| **Total** | **9,436** | **1,189** | **760** | **21** | **8** | **385** | **7,865** |

Other counts:
- **Figures:** 1,502 figure images across the 760 questions with figures.
- **Bonus (dropped) questions:** none are marked in these keys.
- **No printed answer:** 8 questions, whose key is only behind a QR link in the PDF.
- **Formats:** single correct 8,740, match the list 336, statements 305, assertion-reason 55.
- **Difficulty (Claude's judgement):** easy 6,306, medium 2,992, hard 138.
- **Chapters:** 34 in Physics, 33 in Chemistry, 22 in Botany and 16 in Zoology, including NCERT chapters since dropped from the syllabus.

## 4. Printed fields and fields Claude wrote

| Field | Source |
|---|---|
| Paper, exam, year, date, question number, page | Printed paper, read from the PDF text layer with no AI |
| Question image and figure images | Crops of the printed page |
| Answer (accepted letters), no-answer, bonus | Printed answer key |
| Answer type (single / more than one) | Printed question label |
| Subject (Physics, Chemistry, Biology), out-of-syllabus flag | Printed section headings (the out-of-syllabus grouping is ExamGOAL's) |
| Question text and options (LaTeX) | **Claude**, transcribed from the image, with the text layer as a hint |
| Chapter, topic, format, difficulty | **Claude** |
| Botany or Zoology section | Follows from Claude's chapter |
| Solution and solution note | **Claude**: it solves the question first, then compares its answer with the printed one |
| Review flag, repeat link | Rules in code, no AI |

- **Tagging model:** claude-sonnet-5-5, recorded in `ai_model` on all 9,436 rows. Each row also lists the fields Claude wrote in `ai_generated`, and the API returns both with every question and solution.
- **In a mock test:** students see the printed question image. The typed text, which sits behind "Show text", is tagged **AI-generated**, and so are the chapter, topic, format, difficulty and solution. The tag's tooltip reads "Generated by Claude (claude-sonnet-5-5) from the question image; the answer key comes from the printed paper."
- **In the answer review:** the panel adds "Values marked AI-generated were written from the question image; answer keys, years and papers come from the printed paper."
- **Printable PDFs:** the question paper and answer key use only the printed question images and the printed key, with no generated text.

## 5. Quality checks

| Check | Scope | Result |
|---|---|---|
| Audit 1 (NEET 2018, before the full build) | 60 questions in depth (19 Physics, 27 Biology, 14 Chemistry) against page images, plus all 180 answers against the printed key | **0 answer mismatches.** Text was verbatim apart from small punctuation changes. Out-of-syllabus questions had wrong chapters (10 of 15), and there were LaTeX and figure-handling gaps. The tagging rules were changed and the paper re-tagged. |
| Audit 2 (whole bank) | 76 questions from 51 papers, picked by hash: 60 spread across sections and eras, plus 16 from questions with a note | **Answers matched the printed key in 76 of 76.** An independent solve agreed with the key on all 60 section-sample questions. Text and options were verbatim, with 2 cosmetic slips: a printed typo silently corrected and a dropped full stop. All figures were cropped correctly. The errors were all in Claude's fields. The 60 had 2 solutions with flawed reasoning, 1 section, 1 answer type and 2 notes that were not needed. The 16 had 4 solutions, 2 chapters and 1 section wrong, and all 16 were already set aside. |
| Fix after audit 2 | Solution rule | Claude now solves first, may not bend facts to fit the key and may not leave drafts. The 567 questions with a note or draft text were re-tagged, and the notes fell from 563 to 343. |
| Crop checks | 3 passes, 17 papers each, covering all 51 papers, at least 4 questions per paper | No crop defects: each crop has the whole question, all options and figures, and nothing from neighbouring questions. |
| Maths rendering (re-run 9 Dec) | Question text, options and solutions of all 9,436 questions | 40,131 math expressions (21,602 distinct) render in KaTeX 0.19.1 with 0 errors. |
| Files (re-run 9 Dec) | All rows | All 9,436 question images and 1,502 figure images are present (428 MB). Every question has 4 options and a solution, and answers are within A-D. |
| Repeats | Same text, options and figures | 63 questions repeat an earlier paper's question (62 originals, always the same section). A test draws each question once. |
| Review flags | Rules run at ingest | 48 questions flagged: chapter outside the subject's syllabus (18), chapter belongs to another subject (27), Biology not split (3), empty option with no figure (3). Some have two reasons. |

Known limits:
- Difficulty is Claude's judgement, not calibrated on student results.
- Topic is free text, with 8,632 distinct values.
- 7 questions labelled "More than One Correct Answer" have a one-letter key.
- Drawn structures in options are left as images, with empty option text.

## 6. Set-aside questions and their review

**385 distinct questions** are kept out of default mocks:
- 343 have a note from Claude.
- 48 have a rule flag.
- 6 have both, which is why adding the two counts gives 391.
- 60 of the 385 are out of syllabus anyway.

A note records Claude's doubt; it does not prove the key wrong. The 343 notes were sorted into these categories:

| Category | key_doubt | ambiguous_or_defective | no_printed_answer | syllabus_or_chapter_only | other |
|---|---:|---:|---:|---:|---:|
| Questions | 70 | 241 | 8 | 6 | 18 |

Review process:
1. **Export:** `question_bank.py review-list --out review.csv` lists qid, paper, number, section, chapter, flag and note. The prepared pack in `.run\codex\flagged-review.csv` and `.md` adds the category, the printed answer, the solution's answer, the question text, the image path, a review action per category, and 15 high-impact key doubts to check first.
2. **Check:** a subject teacher checks each question against its image and the official final key, including revised keys and multiple accepted answers.
3. **Record:** for each question, the teacher records the decision, the approved answer, the reason, the source, the reviewer and the date.
4. **Until approved:** the question stays out of default mocks. A test can include it on purpose with `include_flagged`.
5. **Apply:** there is no review screen in the app yet, so approved changes are written to the database directly, after a backup. A later `ingest --replace` of that paper re-tags it and overwrites reviewed fields, so keep the decisions file and apply it again.

## 7. Cost of building it

Model calls as recorded in `model_invocations` (purpose `question_tag`), priced by the app at about Rs 85 per USD:

| Step | Calls | Input tokens | Output tokens | USD | Rs |
|---|---:|---:|---:|---:|---:|
| Trial runs on NEET 2018 while the rules were tuned (3 runs) | 69 | 0.45M | 0.13M | 2.21 | 187 |
| Tagging all 51 papers (9,436 questions) | 1,191 | 8.35M | 2.88M | 45.52 | 3,869 |
| Re-tag of 567 questions after audit 2 | 96 | 0.58M | 0.20M | 3.14 | 267 |
| **Total** (19 failed calls cost nothing) | 1,356 | 9.38M | 3.21M | **50.86** | **4,323** |

- **Per question:** about USD 0.0048 (Rs 0.41).
- **Per paper:** a 180-question paper cost USD 0.63-0.92 (Rs 53-78) and took 1-2 minutes in the NEET 2018 runs.
- **Per test:** drawing a test makes no model call (about 25 ms for 180 questions).

## 8. Adding a new paper

You need the English ExamGOAL "PYQ PDF" of the paper (the parser reads only that layout), the Claude API key set in `.env`, and the backend virtual environment.

```powershell
cd backend
# 1. Back up the database first (backend stopped, so the copy is complete).
copy 3ilens.db ..\.run\3ilens-before-neet-2027.db
# 2. Ingest. It prints one line per file, e.g. "added neet-2027 (English): 180 questions, 180 answered, 24 with figures, 0 duplicates".
.\.venv\Scripts\python.exe question_bank.py ingest ..\.run\neet-papers\neet-2027.pdf --source-url "<where the file came from>"
# 3. List what needs review, then draw a test to confirm the pool.
.\.venv\Scripts\python.exe question_bank.py review-list --out ..\.run\review.csv
.\.venv\Scripts\python.exe question_bank.py mock --pattern neet --seed 1 --out ..\.run\check.json
```

- **A file already in the bank** is skipped before any model call (same file hash, or same paper and language).
- **`--replace`** re-ingests a stored paper. It is a paid re-tag and gives new image URLs.
- **`--jobs`** sets how many papers run at once (default 3).
- **Warnings** are printed under the paper's line, for example "answer only behind the QR link: 142". Such questions are stored without an answer and are never drawn.
- **A new exam size** (not 180, 200 or 120 questions) needs a new entry in `PATTERNS` in `backend/question_bank.py`. Practice tests work without one.
- **Hindi editions** are skipped unless `--include-hindi` is given.
