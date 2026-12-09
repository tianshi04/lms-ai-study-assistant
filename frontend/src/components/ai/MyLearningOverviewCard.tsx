"use client";

import {
  ArrowUpRight,
  Award,
  BookOpen,
  CheckCircle2,
  GraduationCap,
  PlayCircle,
} from "lucide-react";
import { Surface } from "@/components/ui/Surface";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Progress } from "@/components/ui/Progress";
import { Skeleton } from "@/components/ui/Skeleton";

export interface EnrolledCourseCardItem {
  courseId: string;
  courseTitle: string;
  partnerName: string;
  progressPercent: number;
  status: string;
  resumeUrl: string;
}

export interface CertificateCardItem {
  certificateId: string;
  title: string;
  partnerName: string;
  verifyUrl: string;
}

export interface MyLearningOverviewPayload {
  type: "my_learning_overview";
  filter: "all" | "in-progress" | "completed" | "certificates";
  totalInProgress: number;
  totalCompleted: number;
  totalCertificates: number;
  courses: EnrolledCourseCardItem[];
  certificates: CertificateCardItem[];
}

export function isMyLearningOverviewPayload(value: unknown): value is MyLearningOverviewPayload {
  return (
    typeof value === "object" &&
    value !== null &&
    "type" in value &&
    (value as { type?: unknown }).type === "my_learning_overview" &&
    "courses" in value &&
    Array.isArray((value as { courses?: unknown }).courses)
  );
}

export function MyLearningOverviewLoadingCard() {
  return (
    <Surface
      variant="low"
      shape="xl"
      className="my-1.5 p-3 border border-outline-variant/35 space-y-2.5 w-full"
    >
      <div className="flex items-center gap-1.5 text-[11px] font-semibold text-on-surface-variant">
        <GraduationCap
          className="w-3.5 h-3.5 text-primary animate-pulse shrink-0"
          aria-hidden="true"
        />
        <span>Đang tải tiến độ học tập &amp; chứng chỉ của bạn…</span>
      </div>
      <div className="grid grid-cols-3 gap-1.5">
        <Skeleton className="h-11 rounded-lg" />
        <Skeleton className="h-11 rounded-lg" />
        <Skeleton className="h-11 rounded-lg" />
      </div>
      <Skeleton className="h-16 w-full rounded-xl" />
    </Surface>
  );
}

export function MyLearningOverviewCard({
  payload,
  onNavigate,
}: {
  payload: MyLearningOverviewPayload;
  onNavigate: (path: string) => void;
}) {
  const { filter, totalInProgress, totalCompleted, totalCertificates, courses, certificates } =
    payload;

  const isEmpty = courses.length === 0 && certificates.length === 0;
  const viewAllUrl =
    filter === "certificates"
      ? "/my-learning?tab=certificates"
      : filter === "completed"
        ? "/my-learning?tab=completed"
        : "/my-learning";

  return (
    <Surface
      variant="low"
      shape="2xl"
      className="my-1.5 p-3 border border-outline-variant/40 space-y-3 w-full shadow-2xs"
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-bold text-on-surface flex items-center gap-1.5">
          <GraduationCap className="w-3.5 h-3.5 text-primary shrink-0" aria-hidden="true" />
          <span>Tổng quan học tập của bạn</span>
        </span>
        <Button
          type="button"
          variant="text"
          size="xs"
          onClick={() => onNavigate(viewAllUrl)}
          trailingIcon={<ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />}
          className="h-6 px-2 text-[11px]"
        >
          Mở tất cả
        </Button>
      </div>

      {/* Compact KPI Row */}
      <div className="grid grid-cols-3 gap-1.5 text-center">
        <div className="rounded-xl bg-surface-container-lowest border border-outline-variant/25 px-2 py-1.5">
          <p className="text-sm font-extrabold text-primary leading-tight">{totalInProgress}</p>
          <p className="text-[10px] text-on-surface-variant mt-0.5">Đang học</p>
        </div>
        <div className="rounded-xl bg-surface-container-lowest border border-outline-variant/25 px-2 py-1.5">
          <p className="text-sm font-extrabold text-success leading-tight">{totalCompleted}</p>
          <p className="text-[10px] text-on-surface-variant mt-0.5">Hoàn thành</p>
        </div>
        <div className="rounded-xl bg-surface-container-lowest border border-outline-variant/25 px-2 py-1.5">
          <p className="text-sm font-extrabold text-on-surface leading-tight">
            {totalCertificates}
          </p>
          <p className="text-[10px] text-on-surface-variant mt-0.5">Chứng chỉ</p>
        </div>
      </div>

      {/* Empty State */}
      {isEmpty && (
        <div className="rounded-xl bg-surface-container-lowest border border-outline-variant/25 p-3 text-center space-y-2">
          <p className="text-xs text-on-surface-variant">
            {filter === "certificates"
              ? "Bạn chưa có chứng chỉ nào được cấp."
              : "Bạn chưa ghi danh khóa học nào trong mục này."}
          </p>
          <Button
            type="button"
            variant="tonal"
            size="xs"
            onClick={() => onNavigate("/courses")}
            leadingIcon={<BookOpen className="w-3.5 h-3.5" aria-hidden="true" />}
            className="h-7 px-3 text-[11px]"
          >
            Khám phá khóa học
          </Button>
        </div>
      )}

      {/* Enrolled Courses List */}
      {courses.length > 0 && (
        <div className="flex flex-col gap-1.5">
          {courses.map((course) => {
            const isCompleted = course.progressPercent >= 100 || course.status === "COMPLETED";
            return (
              <div
                key={course.courseId}
                className="rounded-xl bg-surface-container-lowest border border-outline-variant/30 p-2.5 space-y-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold text-on-surface line-clamp-2 leading-snug">
                      {course.courseTitle}
                    </p>
                    {course.partnerName && (
                      <p className="text-[10px] text-on-surface-variant truncate mt-0.5">
                        {course.partnerName}
                      </p>
                    )}
                  </div>
                  <Badge
                    size="sm"
                    variant={isCompleted ? "success" : "secondary"}
                    className="text-[10px] shrink-0"
                  >
                    {Math.round(course.progressPercent)}%
                  </Badge>
                </div>

                <Progress.Linear
                  value={Math.min(100, Math.max(0, course.progressPercent))}
                  aria-label={`Tiến độ ${course.courseTitle}: ${Math.round(course.progressPercent)}%`}
                />

                <div className="flex items-center justify-end">
                  <Button
                    type="button"
                    variant={isCompleted ? "outlined" : "tonal"}
                    size="xs"
                    onClick={() => onNavigate(course.resumeUrl)}
                    leadingIcon={
                      isCompleted ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-success" aria-hidden="true" />
                      ) : (
                        <PlayCircle className="w-3.5 h-3.5" aria-hidden="true" />
                      )
                    }
                    className="h-7 px-2.5 text-[11px]"
                  >
                    {isCompleted
                      ? "Xem lại khóa học"
                      : course.status === "NOT_STARTED"
                        ? "Bắt đầu học"
                        : "Tiếp tục học"}
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Certificates List */}
      {certificates.length > 0 && (
        <div className="space-y-1.5">
          <p className="text-[11px] font-semibold text-on-surface-variant flex items-center gap-1.5">
            <Award className="w-3.5 h-3.5 text-primary shrink-0" aria-hidden="true" />
            <span>Chứng chỉ đã đạt ({certificates.length})</span>
          </p>
          <div className="flex flex-col gap-1.5">
            {certificates.map((cert) => (
              <button
                key={cert.certificateId}
                type="button"
                onClick={() => onNavigate(cert.verifyUrl)}
                className="w-full text-left rounded-xl bg-surface-container-lowest hover:bg-surface-container border border-outline-variant/30 hover:border-primary/40 p-2.5 transition-colors cursor-pointer group flex items-center justify-between gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
              >
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-on-surface group-hover:text-primary line-clamp-1">
                    {cert.title}
                  </p>
                  {cert.partnerName && (
                    <p className="text-[10px] text-on-surface-variant truncate mt-0.5">
                      {cert.partnerName}
                    </p>
                  )}
                </div>
                <ArrowUpRight
                  className="w-4 h-4 text-on-surface-variant group-hover:text-primary shrink-0"
                  aria-hidden="true"
                />
              </button>
            ))}
          </div>
        </div>
      )}
    </Surface>
  );
}
