# Export exam sets to PDF: design

Date: 2026-12-18 · Status: implemented (plan: `docs/superpowers/plans/2026-12-18-pdf-exam-export.md`) · Backlog: `docs/backlog.md` → "Gợi ý tính năng khác" → "xuất PDF đề và báo cáo" (exam part only)

## Why

The exercise library mixes hand-written sets and sets built from photographed or PDF pages. A parent cannot print a set from the library today: the only "In đề" action is on Schedule for assignments whose mode is "Làm trên giấy" (`components/pages/Schedule.tsx`). A set made from a scan should also be printable without going through an assignment.

The user's words: *"vì trong kho đề có cả ảnh chụp, nên khi muốn in đề ra giấy đang không có cách nào, không nên dùng ảnh để in ra giấy, muốn có tính năng in ra pdf các bài tập trong kho đề, format nên giống với đề từ ảnh chụp"* — the library contains photographed sets; printing to paper is impossible; do not print the photos as pages; add a print-to-PDF feature for sets in the library; the layout should resemble the photographed exam.

What "resemble the photographed exam" can mean with the data the app stores: the scan has already turned the photograph into the set's structured title, bài (shared instruction/passage/figure), câu, options and cropped figures. The PDF rebuilds that content as a clean exam paper. It cannot reproduce the photograph's exact tables, grid squares, fonts or pagination because those were never stored.

## Decisions made with the user

1. **PDF exam sets only this round.** Reports export is explicitly out of scope and stays in the backlog.
2. **Rebuilt from structured content, never the source photos.** The set's `attachments` (page photographs/PDFs) may be shown in the editor, but no source page image is printed. This applies whether the set came from a scan or was typed by hand.
3. **It must look like a paper exam**, not an app screen: set title, name/class fields, bài and passages, câu, options and answer space, with no answers, solutions or rubrics.
4. **Available in the library**, from a set's card and from its detail page, for any question set with questions.

## Goals

- A parent can export any non-empty question set from the library as an A4 PDF with one click from the card's menu or the set detail header.
- The PDF renders text, formulas, passages, figures, options and answer space cleanly, with sensible page breaks.
- Sets with `source = "tai-len"` (created from photos/PDFs) export the same way as every other set, and no attachment image appears in the PDF.
- The existing "In đề" action on paper-mode assignments in Schedule keeps working and shares the same print rendering.
- Vietnamese text, `$…$` formulas (KaTeX), inline formatting (`**bold**`, `<u>underline</u>`, `==highlight==`), split-blank passages and cropped figures all survive the print.
- Works on desktop and iPad; no database/schema change.

## Non-goals

- Reports PDF, student-facing PDF export, batch/zip export of many sets.
- Flashcards (`exercise_sets.format = "flashcard"`) are not exam papers; they get no PDF action.
- A direct `.pdf` file download generated on the server or client without the browser print dialog (see calls below).
- An answer key / teacher edition toggle.
- Pixel-identical recreation of the photographed page (tables, grid squares, original fonts, page-level margins of the paper photo).
- A new print route with its own shareable URL; no new navigation entry or `SUB_PAGE_TITLES` change.
- Editing the printed layout from the UI (e.g. choosing paper size or margins).

## Constraints from the codebase

- `components/schedule/PrintableExercise.tsx` is the only print renderer. It portals `#homework-print` to `document.body`, starts `window.print()` on the next animation frame, prints every question through `groupBlocks`/`Passage`/`RichText`/`QuestionPicture`, omits answers/rubrics/solutions, and is used only by `Schedule.tsx` for paper assignments. It hard-codes `useRequiredStudent()` for the name line and `CardTitle`.
- `globals.css` hides every `body > *` except `#homework-print` in `@media print`; there is no `@page` rule, and the printed sheet is a normal app-styled `div.hidden.p-8`.
- The library store (`src/state/library-store.tsx`) caches sets, lazily fetches questions through the `loadQuestions` server action (`getQuestions` / `questionsLoaded`), and exposes no awaitable fetch that reports failure. The server action is already parent-scoped.
- `ExerciseLibrary.tsx` wires `ExerciseCard` actions into its menu; `ExerciseSetDetail.tsx` owns live `draft`/`questions` state (including unsaved edits), with `dirty` tracking.
- Figures use signed Storage URLs (`QuestionPicture`), and split passages use `group.prompt` blanks numbered by câu number; both must keep working in print. The current print does not wait for web fonts or figure images before calling `window.print()`.
- The project has no PDF library and does not run a headless browser on the server. Browser print keeps text and formulas as vector content rather than rasterizing them.

## Design

### 1. One reusable print renderer and one print trigger

Split the current component into two pieces (names are a builder choice, the existing Schedule import must keep working):

- **The sheet** renders `#homework-print`: A4 exam layout from `set`, `questions`, optional `note`, and optional student details. It contains no side effects.
- **The print trigger** mounts the sheet in a portal, waits until it is print-ready, sets the document title for the PDF filename, calls `window.print()`, and removes the sheet when printing finishes.

Required prop behavior for the name line:

- From **Schedule / paper assignment**: keep the current prefilled line (`Họ và tên: {student.name} · Lớp {grade}`), using the viewing child as today.
- From the **library**: print blank fields (`Họ và tên: ……………  Lớp: ……………  Ngày: ……/……/…………`) because the set is not tied to the viewing child. The set's title remains the heading.

Print readiness: before calling `window.print()`, wait for `document.fonts.ready` and for the `<img>` elements inside `#homework-print` to finish loading, with a short timeout (e.g. 3 s) so a broken Storage URL cannot block printing forever. A failed figure prints as the existing "Không tải được hình" placeholder or is omitted, not as a source attachment. `document.title` is temporarily set to the set's title so "Lưu thành PDF" suggests the right filename, and restored afterwards.

### 2. Exam sheet layout (A4)

- Set `@page { size: A4; margin: … }` for the print sheet and move page spacing to the page margins (no double padding from `p-8`). Keep the existing print isolation (`body > *:not(#homework-print)` hidden).
- Centered title at the top, bold, text kept as typed (no forced uppercase because English titles exist). Below it the name/class/date line; for a library export the fields are blank as above.
- Questions in set order, matching what the app shows elsewhere:
  - A bài prints its title (`group.label` or "Bài n"), shared prompt through `Passage` (formatted passage/dialogue kept), and shared figure once.
  - Each answerable câu keeps its continuous set number ("Câu n", as on take/grading/result) so a parent can cross-reference screens and the paper.
  - Split-blank passages print the passage once with numbered blanks `(n) ……………` and no separate line for the blank câu, as today.
  - Multiple-choice and choose-and-rewrite options print with letters `A.` `B.` …, multi-answer gets its note; `dung-sai` prints "□ Đúng □ Sai"; `noi` prints the two columns; `sap-xep` prints tokens; short-answer/essay get writing lines (essay more lines), matching the existing renderer.
  - Figures are only cropped question/group figures (`QuestionPicture`), never `attachments`.
  - Answers, `solution`, `rubric`, hints and selection/answer-status badges are never printed.
- Page breaks: individual question blocks should avoid splitting across pages where they fit; a bài heading/shared prompt must not be left orphaned at the bottom of a page (keep heading with the following content, while allowing a genuinely long passage/group to flow rather than creating a mostly blank page). Figures and writing lines stay with their question where practical.
- Print colours: black text on white; highlighted text keeps its yellow highlight with print-color-adjust exact (already in `RichText`). No app shadows/rounded card chrome. Keep the app's font family for consistency.
- Do not add running headers/footers or page numbers unless they come from the browser's print settings; this is left out to avoid duplicate page chrome.

### 3. Entry points and flow

**Library card (`ExerciseCard` / `ExerciseLibrary`)**

- Add "Xuất PDF" to the card's dropdown menu (icon: printer/download), alongside Sửa/Giao bài/Nhân bản. Show it for question sets with at least one question; hide it for flashcard sets and for empty sets (or disable with a clear reason).
- Drafts may be exported too (parents use drafts to review a scan). Selecting the item fetches the set's questions if not cached, then opens the shared print trigger.
- The dropdown closes before the (possibly async) fetch. If loading takes long, show a loading toast/spinner indicator; on failure show a Vietnamese error toast and never call print.

**Set detail (`ExerciseSetDetail`)**

- Add an "Xuất PDF" button in the header actions (desktop) and a reachable compact action for phone, e.g. in the header or bottom action bar; disabled while the set has no questions or while a save is in progress.
- From the detail page, export the content currently on screen (`draft` + `questions`, including unsaved edits). The heading/brand uses the trimmed draft title with the existing fallback. No save is triggered by exporting.
- Keep the existing "Lưu nháp", "Lưu & sẵn sàng" and "Giao bài" behavior untouched.

**Schedule**

- Keep "In đề" on paper-mode assignments; refactor it onto the shared trigger/sheet. It continues to print the assigned child's name and the optional parent note.

### 4. Data loading and error handling

- Add an awaitable question loader to the library store (or equivalent local helper) backed by the existing `loadQuestions` server action, deduplicating in-flight loads and rejecting with the action's error. Reuse the existing cache so a second export is instant.
- Never add a new server action for this; `loadQuestions` is already parent-scoped and returns questions with signed figure URLs.
- On `loadQuestions` failure (network/offline, set deleted, out of scope): show `Không tải được bộ đề để xuất PDF` (or the server's Vietnamese message) as a toast; no print sheet is mounted.
- If the browser blocks `window.print` or the user cancels the dialog: the sheet is unmounted and the UI returns to normal; no state changes.
- Printing requires figures to be available from their signed URLs; if a URL fails, the existing placeholder prints and a new export retries via the fresh read.

## Calls Claude made (user can overrule)

- **Use the browser print dialog** (Chọn "Lưu thành PDF" / "Save as PDF") rather than adding a PDF library or server-side headless browser. This preserves vector text, Vietnamese diacritics, KaTeX formulas and images, and matches the existing Schedule print. A direct `.pdf` download would be a separate, much heavier feature.
- **Library exports have blank name/class fields**; paper-assignment prints keep the prefilled child.
- **Keep continuous "Câu n" numbering and "Bài" labels** as elsewhere in the app instead of inventing lettered sub-parts or copying tables/grids from photos.
- **Drafts may be exported**, and the detail page prints unsaved edits exactly as shown.
- **Flashcards are excluded** from this feature.
- **Wait for fonts and images with a short timeout** before `window.print()`, and use the set title as the PDF filename.
- **No new route**; the print sheet stays a portal on the current page, so permissions, layout and navigation are unchanged.

## Left to the builder

- Exact component names/file locations and whether the trigger is a hook plus portal component or a single component with props.
- Exact A4 margins, font sizes, spacing, writing-line counts per question type, and page-break CSS details within the rules above.
- Placement of the detail-page export button on phone and desktop, and the loading indicator style, within the existing visual language.
- How to make the awaitable question loader deduplicate with the existing `getQuestions` callers without breaking Schedule/offline/cache behavior.
- Whether to keep the current prop shape of `PrintableExercise` as a compatibility wrapper for Schedule.
- Exact test factoring.

## Verification

- From the library menu, a normal set exports: print is called only after the sheet has all questions; the printed DOM includes the set title, name/class line, bài titles, shared prompts/passages, numbered câu, options and writing lines; it excludes answers, solutions, rubrics and all app chrome.
- A set created from photos/PDFs (`source = "tai-len"`) exports the reconstructed questions and cropped figures only; none of its `attachments` image URLs appear in the printed DOM.
- From the detail page, a set with unsaved edits exports those edits; a set with no questions cannot export; a flashcard set has no export action.
- Long sets paginate without cutting a short question in half or orphaning a bài title; a long passage can continue onto the next page.
- Schedule's "In đề" still prints the paper assignment with the child's name and note.
- Browser print preview (Chromium/Safari or iPad) shows Vietnamese accents, formulas and figures on A4; saving to PDF suggests the set title as filename.
- `pnpm typecheck && pnpm lint && pnpm test && pnpm build`; add/update an E2E test stubbing `window.print` and asserting the printed DOM for a library export (and that no attachment image is in it) if practical.
