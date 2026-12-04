export type StudentPaceStatus = "AHEAD" | "ON_TRACK" | "BEHIND";

export const PACING_THRESHOLDS = {
  /** Số ngày ân hạn sau ghi danh: không gắn cờ chậm tiến độ cho học viên mới vào lớp */
  GRACE_PERIOD_DAYS: 7,
  /** Số ngày không truy cập bị xem là vắng mặt cần hỏi thăm */
  INACTIVE_DAYS: 7,
  /** Độ lệch phần trăm tiến độ chậm hơn lộ trình dự kiến */
  BEHIND_PROGRESS_GAP_PCT: 25,
  /** Độ lệch phần trăm tiến độ vượt lộ trình dự kiến */
  AHEAD_PROGRESS_GAP_PCT: 20,
  /** Mốc tiến độ cao được tính là vượt tiến độ khi không có rào cản */
  AHEAD_PROGRESS_MIN_PCT: 80,
  /** Ngưỡng tối thiểu sau khi quá toàn bộ thời lượng đề cương */
  OVERDUE_MIN_PROGRESS_PCT: 75,
  /** Thời lượng tối thiểu của 1 khóa học khi tính lộ trình dự kiến (ngày) */
  MIN_COURSE_DURATION_DAYS: 14,
} as const;

export const PACING_CRITERIA_EXPLANATION = {
  ahead: `Hoàn thành 100%, hoặc học đều đặn và đạt ≥ ${PACING_THRESHOLDS.AHEAD_PROGRESS_MIN_PCT}% (hoặc vượt lộ trình ≥ ${PACING_THRESHOLDS.AHEAD_PROGRESS_GAP_PCT}%).`,
  onTrack: `Bám sát lịch tuần, học viên mới ghi danh (< ${PACING_THRESHOLDS.GRACE_PERIOD_DAYS} ngày) hoặc tài khoản học thử.`,
  behind: `Học viên chính thức chưa hoàn thành có ít nhất 1 tín hiệu: quá hạn chấm chéo, tạm khóa kiểm tra, vắng mặt ≥ ${PACING_THRESHOLDS.INACTIVE_DAYS} ngày, hoặc chậm lộ trình ≥ ${PACING_THRESHOLDS.BEHIND_PROGRESS_GAP_PCT}% sau ${PACING_THRESHOLDS.GRACE_PERIOD_DAYS} ngày ghi danh.`,
} as const;

export interface ClassifyStudentPacingInput {
  progressPercent: number;
  enrollmentType?: string;
  enrolledAt?: string;
  lastAccessedAt?: string;
  isInCooldown?: boolean;
  isPeerReviewOverdue?: boolean;
  totalWeeks: number;
  bottleneckWeekNumber?: number | null;
  nowMs: number;
}

export interface StudentPacingClassification {
  pace: StudentPaceStatus;
  paceLabel: string;
  paceDesc: string;
  reasons: string[];
  daysElapsed: number;
  daysInactive: number;
  isInactive: boolean;
  expectedProgressPct: number;
}

const MS_PER_DAY = 86_400_000;

/**
 * Hàm phân loại nhịp độ học tập dùng chung (Single Source of Truth) cho toàn bộ Instructor Dashboard.
 * Thứ tự ưu tiên:
 * 1. Đã hoàn thành (100%) -> AHEAD (Đã tốt nghiệp)
 * 2. Học thử (AUDIT) -> ON_TRACK (không phạt tiến độ vì giới hạn ở Tuần 1)
 * 3. Cần hỗ trợ (BEHIND) -> xét TRƯỚC ngưỡng 80% để không che khuất học viên nghỉ dài ngày / nợ chấm chéo / khóa kiểm tra
 * 4. Vượt tiến độ (AHEAD) -> tiến độ >= 80% hoặc vượt kỳ vọng >= 20%
 * 5. Đúng tiến độ (ON_TRACK) -> phần còn lại (bao gồm học viên mới ghi danh < 7 ngày)
 */
export function classifyStudentPacing(
  input: ClassifyStudentPacingInput,
): StudentPacingClassification {
  const {
    progressPercent,
    enrollmentType,
    enrolledAt,
    lastAccessedAt,
    isInCooldown = false,
    isPeerReviewOverdue = false,
    totalWeeks,
    bottleneckWeekNumber = null,
    nowMs,
  } = input;

  const safeNowMs = nowMs > 0 ? nowMs : Date.now();
  const normalizedWeeks = Math.max(1, totalWeeks || 2);
  const courseDurationDays = Math.max(
    PACING_THRESHOLDS.MIN_COURSE_DURATION_DAYS,
    normalizedWeeks * 7,
  );

  const enrolledMs = enrolledAt ? Date.parse(enrolledAt) : NaN;
  const daysElapsed = !Number.isNaN(enrolledMs)
    ? Math.max(0, Math.floor((safeNowMs - enrolledMs) / MS_PER_DAY))
    : 0;

  const lastAccessedMs = lastAccessedAt ? Date.parse(lastAccessedAt) : NaN;
  const hasAccessed = !Number.isNaN(lastAccessedMs) && lastAccessedMs > 0;
  const daysInactive = hasAccessed
    ? Math.max(0, Math.floor((safeNowMs - lastAccessedMs) / MS_PER_DAY))
    : daysElapsed;

  const expectedProgressPct = Math.min(100, Math.round((daysElapsed / courseDurationDays) * 100));

  const isDone = progressPercent >= 100;
  const isAudit = (enrollmentType || "").toUpperCase() === "AUDIT";
  const isInactive =
    !isDone &&
    (hasAccessed
      ? daysInactive >= PACING_THRESHOLDS.INACTIVE_DAYS
      : daysElapsed >= PACING_THRESHOLDS.GRACE_PERIOD_DAYS);

  // 1. Đã hoàn thành khóa học
  if (isDone) {
    return {
      pace: "AHEAD",
      paceLabel: "Đã tốt nghiệp",
      paceDesc: "Đã hoàn thành toàn bộ khóa học",
      reasons: [],
      daysElapsed,
      daysInactive,
      isInactive: false,
      expectedProgressPct,
    };
  }

  // 2. Học viên học thử (Audit): miễn phạt chậm tiến độ vì giới hạn Tuần 1
  if (isAudit) {
    return {
      pace: "ON_TRACK",
      paceLabel: "Học thử",
      paceDesc:
        progressPercent >= 20
          ? "Đã hoàn thành nội dung mở Tuần 1"
          : "Đang trải nghiệm nội dung Tuần 1",
      reasons: [],
      daysElapsed,
      daysInactive,
      isInactive: false,
      expectedProgressPct,
    };
  }

  // 3. Nhóm Cần hỗ trợ (BEHIND) — xét trước ngưỡng 80% để không bỏ sót rủi ro thực tế
  const reasons: string[] = [];

  if (isPeerReviewOverdue) {
    reasons.push("Quá hạn chấm chéo bài tập");
  }

  if (isInCooldown) {
    reasons.push("Tạm khóa bài kiểm tra sau nhiều lượt chưa đạt");
  }

  if (isInactive) {
    reasons.push(
      hasAccessed
        ? `Vắng mặt ${daysInactive} ngày chưa quay lại học`
        : `Chưa bắt đầu học sau ${daysElapsed} ngày ghi danh`,
    );
  }

  const isLaggingProgress =
    daysElapsed >= PACING_THRESHOLDS.GRACE_PERIOD_DAYS &&
    (expectedProgressPct - progressPercent >= PACING_THRESHOLDS.BEHIND_PROGRESS_GAP_PCT ||
      (daysElapsed > courseDurationDays &&
        progressPercent < PACING_THRESHOLDS.OVERDUE_MIN_PROGRESS_PCT));

  if (isLaggingProgress) {
    reasons.push(
      bottleneckWeekNumber && progressPercent <= 20
        ? `Đang chững tại điểm nghẽn Tuần ${bottleneckWeekNumber}`
        : "Chậm hơn lộ trình đề xuất",
    );
  }

  if (reasons.length > 0) {
    return {
      pace: "BEHIND",
      paceLabel: "Cần hỗ trợ",
      paceDesc: reasons[0],
      reasons,
      daysElapsed,
      daysInactive,
      isInactive,
      expectedProgressPct,
    };
  }

  // 4. Vượt tiến độ (AHEAD)
  if (
    progressPercent >= PACING_THRESHOLDS.AHEAD_PROGRESS_MIN_PCT ||
    progressPercent >= expectedProgressPct + PACING_THRESHOLDS.AHEAD_PROGRESS_GAP_PCT
  ) {
    return {
      pace: "AHEAD",
      paceLabel: "Vượt tiến độ",
      paceDesc: "Học nhanh hơn lộ trình đề xuất",
      reasons: [],
      daysElapsed,
      daysInactive,
      isInactive: false,
      expectedProgressPct,
    };
  }

  // 5. Đúng tiến độ (ON_TRACK)
  return {
    pace: "ON_TRACK",
    paceLabel: "Đúng tiến độ",
    paceDesc:
      daysElapsed < PACING_THRESHOLDS.GRACE_PERIOD_DAYS
        ? "Học viên mới ghi danh"
        : "Bám sát lộ trình tuần học",
    reasons: [],
    daysElapsed,
    daysInactive,
    isInactive: false,
    expectedProgressPct,
  };
}
