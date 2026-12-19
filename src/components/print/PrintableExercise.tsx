import { createPortal } from "react-dom"
import { useEffect } from "react"
import { groupBlocks } from "@/lib/question-groups"
import { OPTION_LETTERS } from "@/lib/questions"
import { isMultiAnswer } from "@/lib/choice"
import { waitForPrintReady } from "@/lib/print-ready"
import type { ExerciseSet, Question } from "@/lib/types"
import Passage from "@/components/question/Passage"
import RichText, { RichTextRun, TextEmphasis } from "@/components/question/RichText"
import QuestionPicture from "@/components/question/QuestionPicture"

export interface PrintableExerciseProps {
  set: ExerciseSet
  questions: Question[]
  note?: string
  /** Prefills the name line for assigned paper work; omit for a blank library sheet. */
  studentName?: string
  onDone: () => void
}

/** The A4 exam sheet, deliberately omitting answers, grading rubrics and source attachments. */
export function ExerciseSheet({ set, questions, note, studentName }: Omit<PrintableExerciseProps, "onDone">) {
  const groupTitles = new Map(groupBlocks(questions).flatMap((b) => (b.kind === "group" ? [[b.group.id, b.title] as const] : [])))
  // Split passages: blank index → câu number, per bài. The passage prints once with its numbered blanks.
  const blankNumbers = new Map<string, Map<number, number>>()
  questions.forEach((q, i) => {
    if (q.type !== "tra-loi-ngan" || !q.blank || !q.group) return
    const numbers = blankNumbers.get(q.group.id) ?? new Map<number, number>()
    numbers.set(q.blank, i + 1)
    blankNumbers.set(q.group.id, numbers)
  })
  const groupHeader = (group: NonNullable<Question["group"]>) => {
    const numbers = blankNumbers.get(group.id)
    return (
      <div className="mb-4 space-y-2">
        <p className="text-lg font-bold">{groupTitles.get(group.id)}</p>
        <Passage
          group={group}
          pictureClassName="max-h-64"
          renderPieces={
            numbers
              ? (pieces) =>
                  pieces.map((piece, k) =>
                    piece.kind === "blank" ? (
                      <TextEmphasis key={k} {...piece}>
                        ({numbers.get(piece.index) ?? "?"}) ……………
                      </TextEmphasis>
                    ) : (
                      <RichTextRun key={k} {...piece} />
                    ),
                  )
              : undefined
          }
        />
      </div>
    )
  }
  return (
    <div id="homework-print" aria-hidden="true" className="bg-white text-slate-900">
      <h1 className="text-center text-2xl font-bold tracking-tight">{set.title}</h1>
      {studentName ? (
        <p className="mt-3">
          Họ và tên: {studentName} · Lớp {set.grade} · Ngày: ……………
        </p>
      ) : (
        <p className="mt-3 flex flex-wrap gap-x-6 gap-y-1">
          <span>Họ và tên: ……………………………………</span>
          <span>Lớp: ………………</span>
          <span>Ngày: ……/……/…………</span>
        </p>
      )}
      {note && <p className="mt-3">Ghi chú: {note}</p>}
      <ol className="mt-6 space-y-6">
        {questions.map((q, i) => {
          const firstOfBai = !!q.group && questions[i - 1]?.group?.id !== q.group.id
          // A blank câu is written into the passage: no line of its own.
          if (q.type === "tra-loi-ngan" && q.blank && q.group) {
            return firstOfBai ? (
              <li key={q.id} className="break-inside-avoid">
                {groupHeader(q.group)}
              </li>
            ) : null
          }
          return (
            <li key={q.id} className="break-inside-avoid">
              {q.group && firstOfBai && groupHeader(q.group)}
              <p className="font-semibold whitespace-pre-line">
                Câu {i + 1}. <RichText text={q.prompt} />
              </p>
              <QuestionPicture question={q} className="max-h-64" />
              {q.type === "trac-nghiem" && isMultiAnswer(q) && (
                <p className="mt-1 text-sm italic">(Chọn tất cả đáp án đúng)</p>
              )}
              {(q.type === "trac-nghiem" || q.type === "tu-luan") && q.options?.length ? (
                <div className="mt-2 grid grid-cols-2 gap-2">
                  {q.options.map((opt, index) => (
                    <p key={index}>
                      {OPTION_LETTERS[index]}. <RichText text={opt} />
                    </p>
                  ))}
                </div>
              ) : null}
              {q.type === "dung-sai" && <p className="mt-2">□ Đúng &nbsp; □ Sai</p>}
              {q.type === "noi" && (
                <div className="mt-2 grid grid-cols-2 gap-4">
                  <div>
                    {q.pairs.map((p, index) => (
                      <p key={index}>
                        {index + 1}. <RichText text={p.left} />
                      </p>
                    ))}
                  </div>
                  <div>
                    {[...q.pairs].reverse().map((p, index) => (
                      <p key={index}>
                        {OPTION_LETTERS[index]}. <RichText text={p.right} />
                      </p>
                    ))}
                  </div>
                </div>
              )}
              {q.type === "sap-xep" && (
                <p className="mt-2">
                  <RichText text={q.shuffled.map((index) => q.tokens[index]).join(" / ")} />
                </p>
              )}
              {q.type !== "trac-nghiem" && q.type !== "dung-sai" && q.type !== "dien-cho-trong" && (
                <div className="mt-4 space-y-5">
                  {Array.from({ length: q.type === "tu-luan" ? 4 : 1 }, (_, index) => (
                    <div key={index} className="border-b border-dotted border-slate-400" />
                  ))}
                </div>
              )}
            </li>
          )
        })}
      </ol>
    </div>
  )
}

/** Mounts the print sheet, waits for its fonts/figures, then opens the browser's print dialog. */
export default function PrintableExercise({ set, questions, note, studentName, onDone }: PrintableExerciseProps) {
  const title = set.title.trim() || "Bộ đề"
  useEffect(() => {
    let active = true
    let previousTitle = document.title
    let titleChanged = false
    const frame = requestAnimationFrame(() => {
      void (async () => {
        try {
          await waitForPrintReady({
            fonts: document.fonts,
            images: document.querySelectorAll<HTMLImageElement>("#homework-print img"),
          })
          if (!active) return
          // Let a failed figure's placeholder state commit before printing.
          await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
          if (!active) return
          previousTitle = document.title
          document.title = title
          titleChanged = true
          window.print()
        } finally {
          if (titleChanged) document.title = previousTitle
          if (active) onDone()
        }
      })()
    })
    return () => {
      active = false
      cancelAnimationFrame(frame)
    }
  }, [onDone, title])
  return createPortal(
    <ExerciseSheet set={set} questions={questions} note={note} studentName={studentName} />,
    document.body,
  )
}
