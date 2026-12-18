# PDF Exam Export Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let a parent export any non-empty question set from the exercise library to an A4 PDF through the browser print dialog, rebuilt from structured content and never from source photos.

**Architecture:** One reusable client print sheet/mount component (`components/print/PrintableExercise.tsx`) waits for fonts and figure images, sets the PDF filename from the set title, and opens `window.print()`. Library cards and the set detail page trigger it; Schedule's paper "In đề" reuses it. A pure `waitForPrintReady` helper handles the readiness timeout. No database, route, dependency or server-action changes.

**Tech Stack:** Next.js 16 App Router, React 19 client components, Tailwind v4 print CSS, Vitest, Playwright (WebKit iPad/iPhone).

**Spec:** `docs/superpowers/specs/2026-12-18-pdf-exam-export-design.md`

## Global Constraints

- PDF export is only for `exercise_sets.format !== "flashcard"` sets with at least one question; drafts may be exported.
- The printed sheet never references set `attachments` (source photos/PDFs). Only `QuestionPicture` figures (question/group cropped figures) may appear.
- Never print answers, `solution`, `rubric`, hints or grading UI.
- Library exports leave the name/class/date fields blank; Schedule paper assignments keep the assigned child's prefilled name.
- Use the browser print dialog ("Lưu thành PDF"); add no PDF library, server action, route, schema or migration.
- Wait for fonts and figure images with a short timeout (default 3 s) before printing; set `document.title` to the set title while printing and restore it afterwards.
- Only the library card (saved content) and set detail (current draft, including unsaved edits) get export controls; Schedule keeps its existing "In đề" behavior.
- All new UI copy is Vietnamese.
- The workspace already has unrelated uncommitted changes; do not stage or commit them. Do not commit at all unless the user asks.

## Review Focus

1. Empty and flashcard sets must not offer export; detail export is disabled with no questions.
2. A set created from photos/PDFs must never embed an attachment image/URL in the printed DOM.
3. Answer keys, solutions and rubrics must not leak into printed text.
4. A missing/slow image or a font promise that never settles must not hang export; printing starts within the capped wait.
5. Exporting from set detail must print unsaved edits, not stale saved content.

---

### Task 1: Print readiness helper

**Files:**
- Create: `src/lib/print-ready.ts`
- Test: `src/lib/print-ready.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export interface PrintImage {
    complete: boolean
    addEventListener: (type: string, listener: EventListenerOrEventListenerObject, options?: AddEventListenerOptions | boolean) => void
  }
  export function waitForPrintReady(options: {
    fonts?: { ready: Promise<unknown> } | null
    images?: Iterable<PrintImage>
    timeoutMs?: number
  }): Promise<void>
  ```
  Default `timeoutMs` is `3000`. It waits for `fonts.ready` (rejection ignored, bounded by `timeoutMs`), then for every image with `complete === false` to fire `load` or `error`, also bounded by `timeoutMs`; it never rejects.

- [ ] **Step 1: Write the failing tests** in `src/lib/print-ready.test.ts`

```ts
import { afterEach, describe, expect, it, vi } from "vitest"
import { waitForPrintReady, type PrintImage } from "./print-ready"

function fakeImage(complete = false) {
  const listeners = new Map<string, (() => void)[]>()
  const image: PrintImage = {
    complete,
    addEventListener(type, listener) {
      const fn = typeof listener === "function" ? () => listener(new Event(type)) : () => listener.handleEvent(new Event(type))
      listeners.set(type, [...(listeners.get(type) ?? []), fn])
    },
  }
  const fire = (type: "load" | "error") => {
    image.complete = true
    for (const fn of listeners.get(type) ?? []) fn()
  }
  return { image, load: () => fire("load"), fail: () => fire("error") }
}

describe("waitForPrintReady", () => {
  afterEach(() => vi.useRealTimers())

  it("resolves at once when fonts are ready and every image is loaded", async () => {
    await expect(waitForPrintReady({ fonts: { ready: Promise.resolve() }, images: [fakeImage(true).image] })).resolves.toBeUndefined()
  })

  it("waits for incomplete images to load or fail", async () => {
    const a = fakeImage()
    const b = fakeImage()
    const done = vi.fn()
    const pending = waitForPrintReady({ images: [a.image, b.image] }).then(done)
    await Promise.resolve()
    expect(done).not.toHaveBeenCalled()
    a.load()
    await Promise.resolve()
    expect(done).not.toHaveBeenCalled()
    b.fail()
    await pending
    expect(done).toHaveBeenCalledOnce()
  })

  it("stops waiting after the timeout", async () => {
    vi.useFakeTimers()
    const { image } = fakeImage()
    const done = vi.fn()
    void waitForPrintReady({ images: [image], timeoutMs: 3000 }).then(done)
    await vi.advanceTimersByTimeAsync(2999)
    expect(done).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(done).toHaveBeenCalledOnce()
  })

  it("ignores rejected fonts and a font promise that does not settle", async () => {
    await expect(waitForPrintReady({ fonts: { ready: Promise.reject(new Error("no font")) } })).resolves.toBeUndefined()
    vi.useFakeTimers()
    const done = vi.fn()
    void waitForPrintReady({ fonts: { ready: new Promise(() => {}) }, timeoutMs: 50 }).then(done)
    await vi.advanceTimersByTimeAsync(50)
    expect(done).toHaveBeenCalledOnce()
  })
})
```

- [ ] **Step 2: Run the test and verify it fails** because `./print-ready` does not exist

Run: `pnpm test src/lib/print-ready.test.ts`
Expected: FAIL — cannot resolve `./print-ready`.

- [ ] **Step 3: Implement `src/lib/print-ready.ts`**

Implement the exported interface and function exactly as above. Use a per-wait `settled` guard and clear timers so a `load`/`error` after timeout cannot resolve twice. `fonts.ready` must be raced against a timer and its rejection caught.

- [ ] **Step 4: Run the test and verify it passes**

Run: `pnpm test src/lib/print-ready.test.ts`
Expected: PASS (4 tests).

---

### Task 2: Shared A4 print sheet, readiness and filename; Schedule migration

**Files:**
- Create: `src/components/print/PrintableExercise.tsx`
- Delete: `src/components/schedule/PrintableExercise.tsx`
- Modify: `src/components/pages/Schedule.tsx` (import path and `PrintableExercise` props)
- Modify: `src/app/globals.css` (A4 page rule)
- Modify: `e2e/db.ts` (paper-assignment helper)
- Modify: `e2e/helpers.ts` (print-capture helpers)
- Create: `e2e/pdf-export.spec.ts` (Schedule regression test)

**Interfaces:**
- Consumes: `waitForPrintReady` from `@/lib/print-ready`.
- Produces:
  ```ts
  export interface PrintableExerciseProps {
    set: ExerciseSet
    questions: Question[]
    note?: string
    /** Prefills the name line; omit for a blank library sheet. */
    studentName?: string
    onDone: () => void
  }
  export function ExerciseSheet(props: Omit<PrintableExerciseProps, "onDone">): React.ReactElement
  export default function PrintableExercise(props: PrintableExerciseProps): React.ReactPortal
  ```
- `ExerciseSheet` renders `#homework-print` with the same question/option/passage/figure/writing-line rendering as today, no `p-8`, no `useRequiredStudent`, a centered bold title, a prefilled name line when `studentName` is present, and blank name/class/date fields otherwise.
- `PrintableExercise` portals `ExerciseSheet` into `document.body`, then on a `requestAnimationFrame` calls `waitForPrintReady({ fonts: document.fonts, images: document.querySelectorAll<HTMLImageElement>("#homework-print img") })`. It sets `document.title` to `set.title.trim() || "Bộ đề"` just before `window.print()`, restores the previous title afterwards, and calls `onDone()` if still mounted. Cleanup on unmount prevents a late readiness wait from printing.

**Test helper contract:**
```ts
export interface CapturedPrint { title: string; text: string; images: string[] }
/** Installs a window.print stub before app scripts load. */
export async function stubPrint(page: Page): Promise<void>
/** Waits for and returns the captured sheet. */
export async function waitForPrint(page: Page): Promise<CapturedPrint>
```
The stub records `document.title`, `#homework-print`'s `textContent`, and the `src` attributes of its `<img>` elements, without opening a real print dialog.

- [ ] **Step 1: Write the failing Schedule print E2E test**

Add `assignPaper(setId: string, note?: string): Promise<string>` to `e2e/db.ts`, inserting an assignment whose `available_from` is today 00:00 Asia/Ho_Chi_Minh and `due_at` is today 23:59 Asia/Ho_Chi_Minh, mode `paper`, max attempts 2, with the note. Add `stubPrint`/`waitForPrint` to `e2e/helpers.ts` per the contract above. Create `e2e/pdf-export.spec.ts`:

```ts
import { expect, test } from "@playwright/test"
import { assignPaper, createSetWithQuestions } from "./db"
import { open, stubPrint, trackPageErrors, waitForPrint } from "./helpers"

test("paper assignment In đề prints the child's name and note without answers", async ({ page }, testInfo) => {
  const title = `E2E in đề ${testInfo.project.name} ${Date.now()}`
  const note = "Con làm ra giấy nhé"
  const setId = await createSetWithQuestions(title, [
    { type: "tra-loi-ngan", prompt: "Tính 7 × 8 = ?", points: 1, skills: [], answer: "DAPAN-BIMAT" },
  ])
  await assignPaper(setId, note)
  await stubPrint(page)
  const errors = trackPageErrors(page)
  await open(page, "/parent/schedule")
  const card = page.locator('[data-slot="card"]').filter({ has: page.getByRole("button", { name: `Sửa bài giao: ${title}` }) })
  await card.getByRole("button", { name: "In đề" }).click()
  const printed = await waitForPrint(page)
  expect(printed.title).toBe(title)
  expect(printed.text).toContain(title)
  expect(printed.text).toContain("Họ và tên: Minh An")
  expect(printed.text).toContain(note)
  expect(printed.text).toContain("7 × 8 = ?")
  expect(printed.text).not.toContain("DAPAN-BIMAT")
  expect(errors).toEqual([])
})
```

- [ ] **Step 2: Run the test and verify it fails on the filename**

Run: `pnpm exec playwright test e2e/pdf-export.spec.ts --project=ipad`
Expected: FAIL — `printed.title` is not the set title yet.

- [ ] **Step 3: Implement the shared print components and migration**

- Move the file to `src/components/print/PrintableExercise.tsx`; keep all existing question rendering and group/blank logic.
- Remove the `useRequiredStudent` and `CardTitle` usage. Build the header:
  - `<h1 className="text-center text-2xl font-bold tracking-tight">{set.title}</h1>`
  - with `studentName`: `Họ và tên: {studentName} · Lớp {set.grade} · Ngày: ……………`
  - without it: a blank line with `Họ và tên: ……………………………………`, `Lớp: ………………`, `Ngày: ……/……/…………`
- Add the readiness/title/print/cleanup effect with the interface contract.
- Update `Schedule.tsx` to import `@/components/print/PrintableExercise` and pass `studentName={student.name}`.
- In `globals.css` add `@page { size: A4; margin: 15mm 14mm; }` and keep the existing body-child hiding rule. Remove the sheet's padding (the page margins now provide spacing).

- [ ] **Step 4: Run typecheck, the helper tests and the Schedule E2E test**

Run: `pnpm typecheck && pnpm test src/lib/print-ready.test.ts && pnpm exec playwright test e2e/pdf-export.spec.ts --project=ipad`
Expected: PASS.

---

### Task 3: Export PDF from library cards

**Files:**
- Modify: `src/state/library-store.tsx` (awaitable `ensureQuestions`)
- Modify: `src/components/library/ExerciseCard.tsx` (menu item)
- Modify: `src/components/pages/ExerciseLibrary.tsx` (export flow + print mount)
- Modify: `e2e/pdf-export.spec.ts` (library export test)

**Interfaces:**
- Consumes: `PrintableExercise`, existing `loadQuestions` server action, existing `unwrap`.
- Produces:
  - `LibraryStore.ensureQuestions: (id: string) => Promise<Question[]>` — returns cached questions, shares one in-flight promise per set, rejects with the action's error, and leaves failures retryable.
  - `ExerciseCardActions.onExport: (set: ExerciseSet) => void`.

- [ ] **Step 1: Add the failing library export E2E test**

Append to `e2e/pdf-export.spec.ts`, importing `sql` from `./db`:

```ts
test("library card exports structured questions but never source photos or keys", async ({ page }, testInfo) => {
  const title = `E2E xuất đề ${testInfo.project.name} ${Date.now()}`
  const group = { id: "bai-5", label: "Bài 5", prompt: "Đọc đoạn văn sau." }
  const setId = await createSetWithQuestions(title, [
    { type: "tu-luan", prompt: "Viết một câu về gia đình em.", points: 2, skills: [], rubric: "RUBRIC-BIMAT", group },
    { type: "tra-loi-ngan", prompt: "Tính 6 × 7 = ?", points: 1, skills: [], answer: "DAPAN-BIMAT", solution: "LOIGIAI-BIMAT", group },
  ])
  await sql(`update exercise_sets set source = 'tai-len' where id = $1`, [setId])
  await sql(
    `insert into attachments (set_id, name, kind, size_kb, external_url, position) values ($1, 'trang-nguon.jpg', 'image', 120, $2, 0)`,
    [setId, "https://example.com/trang-nguon.jpg"],
  )
  await stubPrint(page)
  const errors = trackPageErrors(page)
  await open(page, "/parent/library")
  await page.getByRole("button", { name: `Thao tác cho ${title}` }).click()
  await page.getByRole("menuitem", { name: "Xuất PDF" }).click()
  const printed = await waitForPrint(page)
  expect(printed.title).toBe(title)
  expect(printed.text).toContain("Họ và tên:")
  expect(printed.text).not.toContain("Minh An")
  expect(printed.text).toContain("Bài 5")
  expect(printed.text.split("Đọc đoạn văn sau.").length - 1).toBe(1)
  expect(printed.text).toContain("Câu 1")
  expect(printed.text).toContain("Câu 2")
  expect(printed.text).not.toContain("RUBRIC-BIMAT")
  expect(printed.text).not.toContain("DAPAN-BIMAT")
  expect(printed.text).not.toContain("LOIGIAI-BIMAT")
  expect(printed.images).not.toContain("https://example.com/trang-nguon.jpg")
  expect(errors).toEqual([])
})
```

- [ ] **Step 2: Run and verify it fails because the card menu has no "Xuất PDF" item**

Run: `pnpm exec playwright test e2e/pdf-export.spec.ts --project=ipad -g "library card exports"`
Expected: FAIL — menuitem not found.

- [ ] **Step 3: Implement the library store loader and UI**

- In `library-store.tsx`, replace the `loading` ref with a per-set pending map, add `ensureQuestions` using `loadQuestions(id).then(unwrap)`, cache successful results in `questions`, delete the pending entry in `finally`, and implement `getQuestions` on top of it (still returning `[]` while loading and swallowing background errors). Add it to the context and memo dependencies.
- In `ExerciseCard.tsx`, add `FileDown` from lucide-react and render `<DropdownMenuItem>` "Xuất PDF" only when `!flashcard && set.questionCount > 0`, calling `actions.onExport(set)`.
- In `ExerciseLibrary.tsx`, add a `printing` state `{ set, questions } | null`, a stable `finishPrint`, and an `exportPdf` handler:
  - ignore re-entrant clicks;
  - await `library.ensureQuestions(set.id)`;
  - after 300 ms show a loading toast `Đang chuẩn bị bản in…`; dismiss it in `finally`;
  - if the result is empty show `Bộ bài chưa có câu hỏi để xuất PDF`; on error show `Không tải được bộ đề để xuất PDF` with the error message;
  - on success set `printing` and render `<PrintableExercise set={...} questions={...} onDone={finishPrint} />` without `studentName`.
- Add `onExport: exportPdf` to the card actions.

- [ ] **Step 4: Run the library E2E test and typecheck**

Run: `pnpm typecheck && pnpm exec playwright test e2e/pdf-export.spec.ts --project=ipad -g "library card exports"`
Expected: PASS.

---

### Task 4: Export from set detail, including unsaved edits, plus guards

**Files:**
- Modify: `src/components/pages/ExerciseSetDetail.tsx`
- Modify: `e2e/pdf-export.spec.ts`

**Interfaces:**
- Uses `PrintableExercise` with `set={{ ...draft, title: draft.title.trim() || 'Bộ bài chưa đặt tên' }}` and the live `questions` state; no `studentName`.
- Adds `onDone` via `useCallback`.

- [ ] **Step 1: Add failing E2E tests for detail printing and hidden/disabled exports**

Append to `e2e/pdf-export.spec.ts`, importing `createFlashcardSet` from `./db`:

```ts
test("set detail exports unsaved edits from the current draft", async ({ page }, testInfo) => {
  const title = `E2E chi tiết ${testInfo.project.name} ${Date.now()}`
  const setId = await createSetWithQuestions(title, [
    { type: "tra-loi-ngan", prompt: "Tính 9 × 4 = ?", points: 1, skills: [], answer: "DAPAN-BIMAT" },
  ])
  await stubPrint(page)
  await open(page, `/parent/library/${setId}`)
  await page.getByLabel("Tên bộ bài").fill(`${title} (chưa lưu)`)
  await page.getByRole("button", { name: "Xuất PDF", exact: true }).filter({ visible: true }).first().click()
  const printed = await waitForPrint(page)
  expect(printed.title).toBe(`${title} (chưa lưu)`)
  expect(printed.text).toContain(`${title} (chưa lưu)`)
  expect(printed.text).toContain("Tính 9 × 4 = ?")
  expect(printed.text).not.toContain("DAPAN-BIMAT")
})

test("empty and flashcard sets do not offer PDF export", async ({ page }, testInfo) => {
  const emptyTitle = `E2E rỗng ${testInfo.project.name} ${Date.now()}`
  const flashTitle = `E2E flashcard ${testInfo.project.name} ${Date.now()}`
  const emptyId = await createSetWithQuestions(emptyTitle, [], "nhap")
  await createFlashcardSet(flashTitle, [{ word: "apple", explanation: "a red fruit" }])
  await open(page, "/parent/library")
  await page.getByRole("button", { name: `Thao tác cho ${emptyTitle}` }).click()
  await expect(page.getByRole("menuitem", { name: "Xuất PDF" })).toHaveCount(0)
  await page.keyboard.press("Escape")
  await page.getByRole("button", { name: `Thao tác cho ${flashTitle}` }).click()
  await expect(page.getByRole("menuitem", { name: "Xuất PDF" })).toHaveCount(0)
  await page.keyboard.press("Escape")
  await open(page, `/parent/library/${emptyId}`)
  await expect(page.getByRole("button", { name: "Xuất PDF", exact: true }).filter({ visible: true }).first()).toBeDisabled()
})
```

- [ ] **Step 2: Run and verify both fail**

Run: `pnpm exec playwright test e2e/pdf-export.spec.ts --project=ipad -g "unsaved edits|empty and flashcard"`
Expected: FAIL — no "Xuất PDF" button on detail, so the first clicks fail; empty/flashcard assertions may partially pass before detail disabled check fails.

- [ ] **Step 3: Implement the detail export controls**

- Import `FileDown` and `PrintableExercise`; use `useState(false)` and a stable `finishPrint`.
- Desktop header action group: add an outline button "Xuất PDF" with `FileDown`, disabled when `questions.length === 0 || saving !== null || printing`.
- Phone: add a `md:hidden` "Xuất PDF" outline button below the title block with the same disabled condition. Keep the existing responsive breakpoints.
- Render `<PrintableExercise ... onDone={finishPrint} />` when `printing` is true, using the trimmed draft title fallback above.
- Keep all existing save/assign behavior unchanged.

- [ ] **Step 4: Run the new E2E tests on both projects**

Run: `pnpm typecheck && pnpm exec playwright test e2e/pdf-export.spec.ts`
Expected: PASS on ipad and iphone.

---

### Task 5: Backlog/spec status and full verification

**Files:**
- Modify: `docs/backlog.md`
- Modify: `docs/superpowers/specs/2026-12-18-pdf-exam-export-design.md` (status line only)

- [ ] **Step 1: Update documentation**
  - In `docs/backlog.md` "Gợi ý tính năng khác (chưa chốt)", change the remaining suggestion to `xuất PDF báo cáo` (exam export is done; reports remain pending).
  - Add an "Đã xong" bullet: `- Xuất PDF đề từ Kho bài tập (A4 dựng lại từ nội dung đã bóc, không dùng ảnh chụp nguồn): \`specs/2026-12-18-pdf-exam-export-design.md\`.`
  - Update the spec status line to `Status: implemented · Backlog: ...`.

- [ ] **Step 2: Run the full required verification**

Run: `pnpm typecheck && pnpm lint && pnpm test && pnpm build`
Expected: all pass with no new warnings/errors.

- [ ] **Step 3: Run the PDF E2E spec on both projects and inspect a real print preview if a browser is available**

Run: `pnpm exec playwright test e2e/pdf-export.spec.ts --project=ipad --project=iphone`
Expected: PASS.

Manual check (desktop browser, Chromium/Safari): open a library set → "Xuất PDF" → in the print dialog choose Save as PDF; verify A4 pagination, Vietnamese diacritics, formulas, figures, writing lines, no answer text and no source attachment photos. Cancel leaves the app unchanged and the button usable again. Do not claim this manual check passed unless actually performed.

- [ ] **Step 4: Check the diff only touches the intended files**

Run: `git status --short`
Expected: new `src/lib/print-ready*`, `src/components/print/PrintableExercise.tsx`, removed `src/components/schedule/PrintableExercise.tsx`, edits to the listed UI/e2e/css/spec/backlog files, plus the user's pre-existing unrelated changes untouched.
