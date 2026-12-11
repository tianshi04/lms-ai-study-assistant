import {
  GradebookCellStatus,
  type GradebookCell,
  type GradebookColumn,
  type GradebookStudentRow,
} from "@/gen/catalog/v1/catalog_pb";

const FORMULA_INJECTION_PREFIXES = ["=", "+", "-", "@", "\t", "\r"];

/**
 * Escapes a single CSV field per RFC 4180 and mitigates Excel CSV Formula Injection.
 */
export function escapeCsvCell(rawValue: string | number | null | undefined): string {
  if (rawValue === null || rawValue === undefined) {
    return "";
  }
  let text = String(rawValue);
  if (
    typeof rawValue === "string" &&
    text.length > 0 &&
    FORMULA_INJECTION_PREFIXES.some((prefix) => text.startsWith(prefix))
  ) {
    text = `'${text}`;
  }
  const needsQuotes = /[",\n\r]/.test(text);
  const escaped = text.replace(/"/g, '""');
  return needsQuotes ? `"${escaped}"` : escaped;
}

export function formatEnrollmentStatusVi(student: GradebookStudentRow): string {
  if (student.isCourseCompleted || student.enrollmentStatus === "COMPLETED") {
    return "Đã tốt nghiệp";
  }
  if (student.enrollmentStatus === "IN_PROGRESS") {
    return "Đang học";
  }
  return "Chưa bắt đầu";
}

function formatCellScoreForCsv(cell: GradebookCell | undefined): string {
  if (!cell) {
    return "";
  }
  if (cell.status === GradebookCellStatus.GRADED) {
    return cell.score.toFixed(1);
  }
  if (cell.status === GradebookCellStatus.PENDING_GRADE) {
    return "Chờ chấm";
  }
  return "";
}

export function slugifyFilenamePart(input: string): string {
  return input
    .replace(/[đĐ]/g, "d")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
}

export function buildGradebookCsvContent(
  columns: GradebookColumn[],
  rows: GradebookStudentRow[],
): string {
  const headerRow = [
    "STT",
    "Họ và tên",
    "Email",
    "Trạng thái",
    "Số bài đạt",
    "Điểm tổng kết (%)",
    ...columns.map((col) => {
      const weightPct = (col.weight * 100).toFixed(0);
      const thresholdPct = Math.round(col.passingThreshold || 80);
      const weekPrefix = col.weekNumber > 0 ? `[Tuần ${col.weekNumber}] ` : "";
      return `${weekPrefix}${col.itemTitle} (${weightPct}% - Đạt >=${thresholdPct}%)`;
    }),
  ].map(escapeCsvCell);

  const bodyRows = rows.map((student, index) => {
    const passedSummary =
      student.totalGradedItems > 0
        ? `${student.passedItemsCount} / ${student.totalGradedItems} bài`
        : "0 bài";

    return [
      index + 1,
      student.fullName || "Học viên",
      student.email,
      formatEnrollmentStatusVi(student),
      passedSummary,
      student.finalWeightedGrade.toFixed(1),
      ...columns.map((col) => {
        const cell = student.cells.find((c) => c.itemId === col.itemId);
        return formatCellScoreForCsv(cell);
      }),
    ].map(escapeCsvCell);
  });

  // Prepend UTF-8 BOM so Microsoft Excel renders Vietnamese diacritics accurately.
  return `\uFEFF${[headerRow.join(","), ...bodyRows.map((r) => r.join(","))].join("\r\n")}`;
}

export function downloadGradebookCsv(options: {
  courseTitle: string;
  courseId: string;
  columns: GradebookColumn[];
  rows: GradebookStudentRow[];
  filtered?: boolean;
}): void {
  const csvContent = buildGradebookCsvContent(options.columns, options.rows);
  const today = new Date();
  const dateTag = `${today.getFullYear()}${String(today.getMonth() + 1).padStart(2, "0")}${String(
    today.getDate(),
  ).padStart(2, "0")}`;
  const slug = slugifyFilenamePart(options.courseTitle) || slugifyFilenamePart(options.courseId);
  const scopeTag = options.filtered ? "-da-loc" : "";
  const filename = `so-diem-${slug}${scopeTag}-${dateTag}.csv`;

  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.setAttribute("href", url);
  link.setAttribute("download", filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
