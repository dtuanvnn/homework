import { useCallback, useMemo, useRef, useState } from "react"
import { Search, X } from "lucide-react"
import { toast } from "sonner"
import { Input } from "@/components/ui/input"
import AddExerciseMenu, { type AddChoice } from "@/components/library/AddExerciseMenu"
import ExerciseCard, {
  type ExerciseCardActions,
} from "@/components/library/ExerciseCard"
import LibraryEmptyState from "@/components/library/LibraryEmptyState"
import LibraryFilterBar from "@/components/library/LibraryFilterBar"
import { useRequiredStudent } from "@/components/layout/AppFrame"
import PrintableExercise from "@/components/print/PrintableExercise"
import { useLibrary } from "@/state/library-store"
import { formatVietnameseDate } from "@/lib/format"
import type { ExerciseSet, Question } from "@/lib/types"
import {
  EMPTY_FILTERS,
  countActiveFilters,
  filterExerciseSets,
  type LibraryFilters,
} from "@/lib/library"

interface ExerciseLibraryProps {
  onOpenSet: (id: string) => void
  onUpload: () => void
  onGenerate: () => void
  onFlashcard: () => void
}

export default function ExerciseLibrary({
  onOpenSet,
  onUpload,
  onGenerate,
  onFlashcard,
}: ExerciseLibraryProps) {
  const library = useLibrary()
  const student = useRequiredStudent()
  const sets = library.sets
  const [creating, setCreating] = useState(false)
  const [query, setQuery] = useState("")
  const [printing, setPrinting] = useState<{ set: ExerciseSet; questions: Question[] } | null>(null)
  const exporting = useRef(false)
  const finishPrint = useCallback(() => setPrinting(null), [])
  const defaultGrade = sets.some((s) => s.grade === student.grade) ? String(student.grade) : "all"
  const [filters, setFilters] = useState<LibraryFilters>({ ...EMPTY_FILTERS, grade: defaultGrade })

  const results = useMemo(
    () => filterExerciseSets(sets, filters, query),
    [sets, filters, query],
  )
  const draftCount = sets.filter((s) => s.status === "nhap").length
  const isFiltering = countActiveFilters(filters) > 0 || query.trim() !== ""

  const resetFilters = () => {
    setFilters(EMPTY_FILTERS)
    setQuery("")
  }

  const handleAdd = async (source: AddChoice) => {
    if (source === "thu-cong") {
      if (creating) return
      setCreating(true)
      try {
        onOpenSet((await library.createSet()).id)
      } catch {
        toast.error("Không tạo được bộ bài", { description: "Vui lòng thử lại." })
      } finally {
        setCreating(false)
      }
      return
    }
    if (source === "tai-len") {
      onUpload()
      return
    }
    if (source === "flashcard") {
      onFlashcard()
      return
    }
    onGenerate()
  }

  const exportPdf = async (set: ExerciseSet) => {
    if (exporting.current) return
    exporting.current = true
    let loadingToast: string | number | undefined
    const timer = window.setTimeout(() => {
      loadingToast = toast.loading("Đang chuẩn bị bản in…")
    }, 300)
    try {
      const questions = await library.ensureQuestions(set.id, true)
      if (!questions.length) {
        toast.error("Bộ bài chưa có câu hỏi để xuất PDF")
        return
      }
      setPrinting({ set, questions })
    } catch (e) {
      toast.error("Không tải được bộ đề để xuất PDF", {
        description: e instanceof Error ? e.message : "Vui lòng thử lại.",
      })
    } finally {
      window.clearTimeout(timer)
      if (loadingToast !== undefined) toast.dismiss(loadingToast)
      exporting.current = false
    }
  }

  const actions: ExerciseCardActions = {
    onOpen: (set) => onOpenSet(set.id),
    onEdit: (set) => onOpenSet(set.id),
    onAssign: async (set) => {
      const assignment = await library.assignSet(set.id)
      if (!assignment) return
      toast.success(`Đã giao bài cho ${student.name}`, {
        description: `“${set.title}” · Hạn ${formatVietnameseDate(assignment.dueDate)}`,
      })
    },
    onExport: (set) => {
      void exportPdf(set)
    },
    onDuplicate: async (set) => {
      if (!(await library.duplicateSet(set.id))) return
      toast.success("Đã nhân bản bài tập", {
        description: "Bản sao được lưu ở dạng Nháp.",
      })
    },
    onDelete: (set) => {
      const restore = library.deleteSet(set.id)
      toast(`Đã xóa “${set.title}”`, {
        action: { label: "Hoàn tác", onClick: restore },
      })
    },
  }

  return (
    <div className="flex flex-col gap-5 md:gap-6">
      <header className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h1 className="hidden text-3xl font-bold tracking-tight text-slate-900 md:block">
            Kho bài tập
          </h1>
          <p className="text-slate-500 md:mt-1.5">
            {sets.length} bộ bài tập · {draftCount} bản nháp
          </p>
        </div>
        <div className="flex items-center gap-2 md:gap-3">
          <div className="relative min-w-0 flex-1 lg:w-72 lg:flex-none">
            <Search
              className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-slate-400"
              aria-hidden
            />
            <Input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Tìm bài tập…"
              aria-label="Tìm bài tập"
              className="pr-10 pl-10 [&::-webkit-search-cancel-button]:hidden"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery("")}
                className="absolute top-1/2 right-0 flex size-11 -translate-y-1/2 items-center justify-center text-slate-400 hover:text-slate-700"
                aria-label="Xóa tìm kiếm"
              >
                <X className="size-4" />
              </button>
            )}
          </div>
          <AddExerciseMenu onSelect={handleAdd} />
        </div>
      </header>

      <LibraryFilterBar
        filters={filters}
        onChange={(key, value) =>
          setFilters((prev) => ({ ...prev, [key]: value }))
        }
        onReset={() => setFilters(EMPTY_FILTERS)}
      />

      {results.length > 0 && (
        <p className="-mb-1 text-sm text-slate-500" aria-live="polite">
          {isFiltering
            ? `Tìm thấy ${results.length} bài tập`
            : `Tất cả ${results.length} bài tập`}
        </p>
      )}

      {results.length === 0 ? (
        <LibraryEmptyState
          filtered={sets.length > 0 && isFiltering}
          onAdd={handleAdd}
          onReset={resetFilters}
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {results.map((set) => (
            <ExerciseCard key={set.id} set={set} actions={actions} />
          ))}
        </div>
      )}
      {printing && (
        <PrintableExercise set={printing.set} questions={printing.questions} onDone={finishPrint} />
      )}
    </div>
  )
}
