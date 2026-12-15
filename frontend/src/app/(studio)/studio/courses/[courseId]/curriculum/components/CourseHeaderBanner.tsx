"use client";

import { AlertCircle, BookOpen, Check, Download, History, Upload, Lock } from "lucide-react";
import { CourseStatus, type Course } from "@/gen/catalog/v1/catalog_pb";
import { Button, ButtonPrimitive } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { Tooltip } from "@/components/ui/Tooltip";

interface CourseHeaderBannerProps {
  course: Course;
  submittingLaunch: boolean;
  saving: boolean;
  scormImporting: boolean;
  revisionCount?: number;
  pendingRevisionCount?: number;
  onOpenRevisionHistory?: () => void;
  onSubmitForLaunch: () => void;
  onExportScorm: () => void;
  onImportScormFile: (file: File) => void;
}

export function CourseHeaderBanner({
  course,
  submittingLaunch,
  saving,
  scormImporting,
  revisionCount = 0,
  pendingRevisionCount = 0,
  onOpenRevisionHistory,
  onSubmitForLaunch,
  onExportScorm,
  onImportScormFile,
}: CourseHeaderBannerProps) {
  const isPublished = course.status === CourseStatus.PUBLISHED;
  const isPendingReview = course.status === CourseStatus.PENDING_REVIEW;
  const isRejected = course.status === CourseStatus.REJECTED;

  return (
    <Tooltip.Provider delay={150}>
      {/* Single Unified Studio Header Card (no stacked alert boxes above the syllabus) */}
      <div className="bg-card rounded-2xl p-4 sm:px-5 sm:py-4 border border-border shadow-sm space-y-3">
        <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4">
          <div className="space-y-1 min-w-0 max-w-2xl">
            <div className="flex items-center gap-2 flex-wrap">
              <BookOpen className="size-5 text-primary shrink-0" aria-hidden="true" />
              <h1 className="text-xl font-black text-foreground tracking-tight">
                Đề cương &amp; Cấu trúc Bài giảng
              </h1>

              {isPublished && (
                <Tooltip
                  side="bottom"
                  content="Cấu trúc tuần/bài và cấu hình chấm điểm được khóa sau khi xuất bản. Chỉnh sửa nội dung học liệu sẽ được gửi kiểm duyệt trước khi áp dụng."
                >
                  <ButtonPrimitive
                    type="button"
                    className="inline-flex cursor-help rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1"
                  >
                    <Badge variant="muted" size="sm" className="gap-1">
                      <Lock className="size-3 shrink-0" aria-hidden="true" />
                      <span>Đã khóa cấu trúc</span>
                    </Badge>
                  </ButtonPrimitive>
                </Tooltip>
              )}

              {isPendingReview && (
                <Badge variant="primary" size="sm" className="gap-1.5">
                  <span className="size-1.5 rounded-full bg-current shrink-0" aria-hidden="true" />
                  <span>Đang chờ kiểm duyệt</span>
                </Badge>
              )}
            </div>

            {course.description && (
              <p className="text-xs text-muted-foreground leading-relaxed line-clamp-1">
                {course.description}
              </p>
            )}
          </div>

          <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 shrink-0">
            {isPublished && onOpenRevisionHistory && (
              <Button
                type="button"
                variant="outlined"
                size="sm"
                onClick={onOpenRevisionHistory}
                className="gap-1.5 shrink-0"
              >
                <History className="size-4" aria-hidden="true" />
                <span>Lịch sử cập nhật</span>
                {revisionCount > 0 && (
                  <span className="text-xs text-muted-foreground tabular-nums">
                    ({revisionCount})
                  </span>
                )}
                {pendingRevisionCount > 0 && (
                  <span className="size-1.5 rounded-full bg-warning shrink-0" aria-hidden="true" />
                )}
              </Button>
            )}

            {(course.status === CourseStatus.DRAFT || isRejected) && (
              <Button
                type="button"
                variant="filled"
                size="sm"
                onClick={onSubmitForLaunch}
                disabled={submittingLaunch}
                className="gap-1.5 shrink-0"
              >
                <Check className="size-4" aria-hidden="true" />
                <span>Gửi duyệt mở lớp</span>
              </Button>
            )}

            <Button
              type="button"
              variant="outlined"
              size="sm"
              onClick={onExportScorm}
              disabled={saving}
              className="gap-1.5 shrink-0"
            >
              <Download className="size-4" aria-hidden="true" />
              <span>Xuất SCORM 1.2</span>
            </Button>

            {!isPublished && (
              <label className="inline-flex items-center justify-center gap-1.5 h-9 ps-3 pe-3.5 rounded-lg bg-secondary-container text-on-secondary-container text-xs font-medium hover:brightness-95 transition-[filter] cursor-pointer shrink-0 select-none">
                <Upload className="size-4 shrink-0" aria-hidden="true" />
                <span>{scormImporting ? "Đang xử lý…" : "Nhập gói SCORM"}</span>
                <input
                  type="file"
                  accept=".zip"
                  aria-label="Nhập tệp gói SCORM"
                  className="hidden"
                  disabled={scormImporting}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) {
                      onImportScormFile(file);
                    }
                    e.target.value = "";
                  }}
                />
              </label>
            )}
          </div>
        </div>

        {/* Actionable rejection feedback only — concentric inner radius (rounded-2xl + p-4 -> rounded-xl) */}
        {isRejected && (
          <div className="p-3 rounded-xl bg-destructive/8 border border-destructive/20 text-destructive text-xs flex items-start gap-2.5">
            <AlertCircle className="size-4 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="space-y-0.5">
              <p className="font-semibold">
                Khóa học bị từ chối phê duyệt:{" "}
                <span className="font-normal text-foreground">
                  {course.rejectionReason || "Cần bổ sung thêm thông tin học liệu."}
                </span>
              </p>
              <p className="text-muted-foreground">
                Hoàn thiện học liệu theo góp ý và bấm &ldquo;Gửi duyệt mở lớp&rdquo; để nộp lại.
              </p>
            </div>
          </div>
        )}
      </div>
    </Tooltip.Provider>
  );
}
