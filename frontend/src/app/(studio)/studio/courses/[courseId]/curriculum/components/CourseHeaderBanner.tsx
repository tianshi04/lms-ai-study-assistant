"use client";

import { AlertCircle, BookOpen, User, Check, Download, Upload, Plus, Lock } from "lucide-react";
import { CourseStatus, type Course } from "@/gen/catalog/v1/catalog_pb";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";

interface CourseHeaderBannerProps {
  course: Course;
  courseId: string;
  submittingLaunch: boolean;
  saving: boolean;
  scormImporting: boolean;
  isInstructorOrAdmin: boolean;
  onSubmitForLaunch: () => void;
  onExportScorm: () => void;
  onImportScormFile: (file: File) => void;
  onAddWeek: () => void;
}

export function CourseHeaderBanner({
  course,
  courseId: _courseId,
  submittingLaunch,
  saving,
  scormImporting,
  isInstructorOrAdmin,
  onSubmitForLaunch,
  onExportScorm,
  onImportScormFile,
  onAddWeek,
}: CourseHeaderBannerProps) {
  return (
    <div className="space-y-4">
      {/* Status Alert Banners */}
      {course.status === CourseStatus.PENDING_REVIEW && (
        <div className="p-4 rounded-2xl bg-primary/10 border border-primary/20 text-primary text-sm flex items-center gap-3">
          <div className="size-2.5 rounded-full bg-primary animate-ping shrink-0" />
          <span>
            <strong>{"Khóa học đang chờ kiểm duyệt:"}</strong>{" "}
            {
              "Hệ thống đang tạm khóa thao tác chỉnh sửa cấu trúc trong thời gian Quản trị viên đánh giá."
            }
          </span>
        </div>
      )}

      {course.status === CourseStatus.PUBLISHED && (
        <div className="p-4 rounded-2xl bg-warning/10 border border-warning/30 text-warning-text text-sm flex items-start gap-3">
          <Lock className="size-5 text-warning-text shrink-0 mt-0.5" aria-hidden="true" />
          <div>
            <h4 className="font-bold text-foreground">
              {"Khóa học đã xuất bản — Cấu trúc & Cấu hình chấm điểm đã được khóa"}
            </h4>
            <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
              {
                "Để bảo vệ tiến độ học tập và bảng điểm của học viên đang theo học, hệ thống khóa thao tác thêm/xóa/sắp xếp tuần học, bài học, học liệu và cấu hình chấm điểm. Bạn vẫn có thể sửa nội dung trình bày bên trong từng học liệu — mọi bản cập nhật sẽ được gửi Quản trị viên kiểm duyệt trước khi áp dụng cho học viên."
              }
            </p>
          </div>
        </div>
      )}

      {course.status === CourseStatus.REJECTED && (
        <div className="p-4 rounded-2xl bg-destructive/10 border border-destructive/20 text-destructive text-sm flex items-start gap-3">
          <AlertCircle className="size-5 text-destructive shrink-0 mt-0.5" aria-hidden="true" />
          <div>
            <h4 className="font-bold text-destructive">{"Khóa học bị từ chối phê duyệt"}</h4>
            <p className="text-xs mt-1 text-destructive/90">
              {"Lý do góp ý từ người kiểm duyệt:"}{" "}
              <strong>{course.rejectionReason || "Cần bổ sung thêm thông tin học liệu."}</strong>
            </p>
            <p className="text-xs text-muted-foreground mt-1">
              {"Vui lòng hoàn thiện học liệu theo yêu cầu và bấm 'Gửi duyệt mở lớp' để nộp lại."}
            </p>
          </div>
        </div>
      )}

      {/* Compact Studio Header & Actions (Không lặp lại Tiêu đề & Badge đã có trên CourseStudioNavBar) */}
      <div className="bg-card rounded-2xl px-5 py-4 border border-border shadow-sm flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4">
        <div className="space-y-1 max-w-2xl">
          <div className="flex items-center gap-2 flex-wrap">
            <BookOpen className="size-5 text-primary shrink-0" aria-hidden="true" />
            <h1 className="text-xl font-black text-foreground tracking-tight">
              Đề cương &amp; Cấu trúc Bài giảng
            </h1>
            {course.partnerName && (
              <Badge variant="muted" size="sm">
                {course.partnerName}
              </Badge>
            )}
          </div>
          {course.description && (
            <p className="text-xs text-muted-foreground leading-relaxed line-clamp-2">
              {course.description}
            </p>
          )}
          {course.instructorNames.length > 0 && (
            <div className="text-xs font-medium text-muted-foreground flex items-center gap-1.5 pt-0.5">
              <User className="size-3.5 text-muted-foreground shrink-0" aria-hidden="true" />
              <span>
                {"Giảng viên:"} {course.instructorNames.join(", ")}
              </span>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {(course.status === CourseStatus.DRAFT || course.status === CourseStatus.REJECTED) && (
            <Button
              type="button"
              variant="filled"
              size="sm"
              onClick={onSubmitForLaunch}
              disabled={submittingLaunch}
              className="gap-1.5 font-bold text-xs"
            >
              <Check className="size-4" aria-hidden="true" />
              <span>{"Gửi duyệt mở lớp"}</span>
            </Button>
          )}
          <Button
            type="button"
            variant="outlined"
            size="sm"
            onClick={onExportScorm}
            disabled={saving}
            className="gap-1.5 text-xs font-semibold"
          >
            <Download className="size-4" aria-hidden="true" />
            <span>{"Xuất SCORM 1.2"}</span>
          </Button>

          {course.status !== CourseStatus.PUBLISHED && (
            <label className="inline-flex items-center justify-center gap-1.5 h-8 px-3 rounded-xl bg-primary/10 text-primary border border-primary/20 text-xs font-semibold hover:bg-primary/15 transition-colors cursor-pointer">
              <Upload className="size-3.5" aria-hidden="true" />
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

          {isInstructorOrAdmin && course.status !== CourseStatus.PUBLISHED && (
            <Button
              type="button"
              variant="tonal"
              size="sm"
              onClick={onAddWeek}
              className="gap-1.5 font-bold text-xs shrink-0"
            >
              <Plus className="size-4" aria-hidden="true" />
              <span>{"Thêm tuần học"}</span>
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
