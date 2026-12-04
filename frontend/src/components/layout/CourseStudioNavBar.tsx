"use client";

import { use } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  ArrowLeft,
  BarChart2,
  BookOpen,
  ClipboardCheck,
  ExternalLink,
  FileText,
  GraduationCap,
  Megaphone,
  MessageSquare,
  Settings,
} from "lucide-react";
import { useCourseDetailQuery } from "@/lib/query_hooks";
import { useAuth } from "@/components/providers/AuthProvider";
import { CourseStatus } from "@/gen/catalog/v1/catalog_pb";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { cn } from "@/lib/utils";

function getCourseStatusMeta(status?: CourseStatus) {
  switch (status) {
    case CourseStatus.DRAFT:
      return { label: "Bản nháp", variant: "warning" as const };
    case CourseStatus.PENDING_REVIEW:
      return { label: "Chờ kiểm duyệt", variant: "primary" as const };
    case CourseStatus.PUBLISHED:
      return { label: "Đã xuất bản", variant: "success" as const };
    case CourseStatus.REJECTED:
      return { label: "Bị từ chối", variant: "destructive" as const };
    default:
      return { label: "Khóa học", variant: "muted" as const };
  }
}

export function CourseStudioNavBar({ params }: { params: Promise<{ courseId: string }> }) {
  const { courseId } = use(params);
  const pathname = usePathname();
  const { isInstructorOrAdmin, userId, isSuperAdmin } = useAuth();
  const { data: courseRes } = useCourseDetailQuery(courseId, { enabled: Boolean(courseId) });
  const course = courseRes?.course;

  const canManageSettings = Boolean(
    isSuperAdmin ||
    (course &&
      userId &&
      (course.ownerId === userId || (course.coInstructorIds || []).includes(userId))) ||
    isInstructorOrAdmin,
  );

  const statusMeta = getCourseStatusMeta(course?.status);

  const tabs = [
    {
      href: `/studio/courses/${courseId}/curriculum`,
      label: "Đề cương",
      icon: BookOpen,
    },
    {
      href: `/studio/courses/${courseId}/question-bank`,
      label: "Ngân hàng câu hỏi",
      icon: FileText,
    },
    {
      href: `/studio/courses/${courseId}/grading`,
      label: "Chấm bài",
      icon: ClipboardCheck,
    },
    {
      href: `/studio/courses/${courseId}/gradebook`,
      label: "Sổ điểm",
      icon: GraduationCap,
    },
    {
      href: `/studio/courses/${courseId}/learners`,
      label: "Học viên & Phân tích",
      icon: BarChart2,
    },
    {
      href: `/studio/courses/${courseId}/announcements`,
      label: "Thông báo",
      icon: Megaphone,
    },
    {
      href: `/studio/courses/${courseId}/qna`,
      label: "Hỏi đáp",
      icon: MessageSquare,
    },
    ...(canManageSettings
      ? [
          {
            href: `/studio/courses/${courseId}/settings`,
            label: "Cài đặt",
            icon: Settings,
          },
        ]
      : []),
  ];

  return (
    <div className="bg-surface-container-low border-b border-outline-variant">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 pt-4 pb-0 space-y-3">
        {/* Course Identity Row */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <Link
              href="/studio/courses"
              aria-label="Quay lại danh sách khóa học"
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high transition-colors shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Khóa học</span>
            </Link>
            <span className="text-outline-variant" aria-hidden="true">
              /
            </span>
            <h2 className="text-base sm:text-lg font-extrabold text-on-surface truncate">
              {course?.title || "Không gian khóa học"}
            </h2>
            {course && (
              <Badge size="sm" variant={statusMeta.variant} className="shrink-0">
                {statusMeta.label}
              </Badge>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <Button
              variant="outlined"
              size="sm"
              render={<Link href={`/learn/${courseId}?preview=true`} />}
              className="gap-1.5 text-xs"
            >
              <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Xem thử như Học viên</span>
            </Button>
          </div>
        </div>

        {/* Persistent Sub-Navigation Tabs */}
        <nav
          aria-label="Điều hướng trong khóa học"
          className="flex items-center gap-1 overflow-x-auto pb-0 -mb-px scrollbar-none"
        >
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = pathname === tab.href || pathname?.startsWith(`${tab.href}/`);
            return (
              <Link
                key={tab.href}
                href={tab.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "inline-flex items-center gap-2 px-3.5 py-2.5 text-xs sm:text-sm font-semibold border-b-2 transition-colors whitespace-nowrap shrink-0",
                  active
                    ? "border-primary text-primary"
                    : "border-transparent text-on-surface-variant hover:text-on-surface hover:border-outline-variant",
                )}
              >
                <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{tab.label}</span>
              </Link>
            );
          })}
        </nav>
      </div>
    </div>
  );
}
