import { expect, test } from "@playwright/test"
import { assignPaper, createFlashcardSet, createSetWithQuestions, sql } from "./db"
import { clearPrint, open, stubPrint, trackPageErrors, waitForPrint } from "./helpers"

/*
 * PDF export: the printed sheet is rebuilt from structured content on A4,
 * never from source photo attachments, and never includes answers.
 */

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
  await card.getByRole("button", { name: "In đề", exact: true }).click()
  const printed = await waitForPrint(page)
  expect(printed.title).toBe(title)
  expect(printed.text).toContain(title)
  expect(printed.text).toContain("Họ và tên: Minh An")
  expect(printed.text).toContain(note)
  expect(printed.text).toContain("7 × 8 = ?")
  expect(printed.text).not.toContain("DAPAN-BIMAT")
  expect(errors).toEqual([])
})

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
  const previousTitle = await page.title()
  await page.route("**/parent/library", async (route) => {
    if (route.request().method() === "POST") await new Promise((resolve) => setTimeout(resolve, 500))
    await route.continue()
  })
  await page.getByRole("button", { name: `Thao tác cho ${title}` }).click()
  await page.getByRole("menuitem", { name: "Xuất PDF" }).click()
  // The delayed question fetch leaves time to switch to print media before the sheet mounts.
  await page.emulateMedia({ media: "print" })
  const printed = await waitForPrint(page)
  expect(printed.sheetDisplay).toBe("block")
  expect(printed.otherDisplayed).toBe(0)
  await page.emulateMedia({ media: "screen" })
  await expect(page.locator("#homework-print")).toHaveCount(0)
  await expect(page).toHaveTitle(previousTitle)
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
  expect(printed.sheetDisplay).toBe("block")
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

async function seededFigurePath(): Promise<string> {
  const [figure] = await sql<{ path: string }>(`select content->'image'->>'path' as path from questions where content ? 'image' limit 1`)
  if (!figure?.path) throw new Error("Seed figure missing")
  return figure.path
}

const figureQuestion = (path: string) => ({
  type: "trac-nghiem",
  prompt: "Hình bên có mấy ô vuông?",
  options: ["3", "4"],
  correctIndex: 1,
  points: 1,
  skills: [],
  image: { path, width: 240, height: 160 },
})

test("library export refreshes signed figure URLs on every export", async ({ page }, testInfo) => {
  const title = `E2E ảnh mới ${testInfo.project.name} ${Date.now()}`
  await createSetWithQuestions(title, [figureQuestion(await seededFigurePath())])
  await stubPrint(page)
  await open(page, "/parent/library")
  const exportCard = async () => {
    await page.getByRole("button", { name: `Thao tác cho ${title}` }).click()
    await page.getByRole("menuitem", { name: "Xuất PDF" }).click()
    return waitForPrint(page)
  }
  const first = await exportCard()
  expect(first.images).toHaveLength(1)
  await clearPrint(page)
  await page.waitForTimeout(1100)
  const second = await exportCard()
  expect(second.images).toHaveLength(1)
  expect(second.images[0]).not.toBe(first.images[0])
})

test("a failed figure prints the placeholder instead of a broken image", async ({ page }, testInfo) => {
  const title = `E2E ảnh lỗi ${testInfo.project.name} ${Date.now()}`
  await createSetWithQuestions(title, [figureQuestion(await seededFigurePath())])
  await page.route("**/storage/v1/object/sign/**", (route) => route.abort())
  await stubPrint(page)
  await open(page, "/parent/library")
  await page.getByRole("button", { name: `Thao tác cho ${title}` }).click()
  await page.getByRole("menuitem", { name: "Xuất PDF" }).click()
  const printed = await waitForPrint(page)
  expect(printed.text).toContain("Không tải được hình")
  expect(printed.images).toEqual([])
})
