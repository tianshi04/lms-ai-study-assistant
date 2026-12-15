"use client";

import React from "react";
import { Star, ChevronRight, Users, BookOpen } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { ButtonPrimitive } from "@/components/ui/Button";
import { Select } from "@/components/ui/Select";
import type { EnrichedCourseComparisonItem } from "../types";

const SUBJECT_LABELS: Record<string, string> = {
  "cat-subj-biz": "Kinh doanh & Kinh tế",
  "cat-subj-cs": "Khoa học Máy tính",
  "cat-subj-ds": "Khoa học Dữ liệu",
  "cat-subj-ai": "Trí tuệ Nhân tạo & ML",
  "cat-subj-it": "Công nghệ Thông tin",
  biz: "Kinh doanh & Kinh tế",
  business: "Kinh doanh & Kinh tế",
  cs: "Khoa học Máy tính",
  ds: "Khoa học Dữ liệu",
  ai: "Trí tuệ Nhân tạo",
  it: "Công nghệ Thông tin",
  tech: "Công nghệ Thông tin",
};

export function formatSubjectName(subject?: string): string {
  if (!subject) return "Khóa học";
  const normalized = subject.trim().toLowerCase();
  if (SUBJECT_LABELS[normalized]) {
    return SUBJECT_LABELS[normalized];
  }
  if (normalized.startsWith("cat-subj-")) {
    const raw = normalized.replace("cat-subj-", "");
    if (SUBJECT_LABELS[raw]) {
      return SUBJECT_LABELS[raw];
    }
    return raw.charAt(0).toUpperCase() + raw.slice(1);
  }
  return subject;
}

export interface InstructorCourseComparisonTabProps {
  courses: EnrichedCourseComparisonItem[];
  compareSortBy: "rate" | "students" | "rating";
  onChangeCompareSortBy: (sort: "rate" | "students" | "rating") => void;
  onSelectCourse: (courseId: string) => void;
}

export function InstructorCourseComparisonTab({
  courses,
  compareSortBy,
  onChangeCompareSortBy,
  onSelectCourse,
}: InstructorCourseComparisonTabProps) {
  const sortedCourses = React.useMemo(() => {
    return [...courses].sort((a, b) => {
      if (compareSortBy === "rate") {
        return b.compRate - a.compRate;
      }
      if (compareSortBy === "students") {
        return b.totalStudents - a.totalStudents;
      }
      if (compareSortBy === "rating") {
        return b.rating - a.rating;
      }
      return 0;
    });
  }, [courses, compareSortBy]);

  return (
    <div className="space-y-4">
      {/* Header điều khiển: Sắp xếp */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-border/70">
        <div>
          <p className="text-xs font-semibold text-foreground">Đối sánh hiệu suất từng khóa học</p>
          <p className="text-xs text-muted-foreground mt-0.5">
            Chọn một khóa học để xem phân tích chi tiết theo lớp.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <Select
            value={compareSortBy}
            onValueChange={(val) => {
              if (val) onChangeCompareSortBy(val as "rate" | "students" | "rating");
            }}
          >
            <Select.Trigger
              aria-label="Sắp xếp danh sách khóa học"
              className="w-auto h-8 px-2.5 py-0 text-xs font-medium gap-1.5"
            >
              <Select.Value>
                {compareSortBy === "rate"
                  ? "Hoàn thành cao nhất"
                  : compareSortBy === "students"
                    ? "Đông học viên nhất"
                    : "Đánh giá cao nhất"}
              </Select.Value>
            </Select.Trigger>
            <Select.Content className="w-45">
              <Select.Item value="rate" className="text-xs py-1.5">
                Hoàn thành cao nhất
              </Select.Item>
              <Select.Item value="students" className="text-xs py-1.5">
                Đông học viên nhất
              </Select.Item>
              <Select.Item value="rating" className="text-xs py-1.5">
                Đánh giá cao nhất
              </Select.Item>
            </Select.Content>
          </Select>
        </div>
      </div>

      {/* Lưới thẻ vòng tròn tỷ lệ (Phẳng, không đổ bóng lồng) */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
        {sortedCourses.map((course) => {
          const radius = 32;
          const circumference = 2 * Math.PI * radius;
          const strokeDashoffset = circumference - (course.compRate / 100) * circumference;

          return (
            <ButtonPrimitive
              type="button"
              key={course.id}
              onClick={() => onSelectCourse(course.id)}
              className="w-full text-left group p-4 rounded-xl border border-border/70 bg-surface-container-low/40 hover:bg-muted/40 hover:border-border transition-colors cursor-pointer flex flex-col justify-between focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <div className="space-y-2 w-full">
                <div className="flex items-center justify-between gap-2">
                  <Badge variant="muted" size="sm">
                    {formatSubjectName(course.subject)}
                  </Badge>
                  <span className="text-foreground font-semibold text-xs flex items-center gap-1 tabular-nums shrink-0">
                    <Star className="size-3 fill-amber-400 text-amber-400" aria-hidden="true" />
                    {course.rating.toFixed(1)}
                  </span>
                </div>

                <h4 className="text-xs font-semibold text-foreground group-hover:text-primary transition-colors line-clamp-2 min-h-8 leading-relaxed">
                  {course.title}
                </h4>
              </div>

              {/* Vòng tròn SVG Radial Donut */}
              <div className="my-3 flex items-center justify-center w-full">
                <div className="relative size-26 flex items-center justify-center">
                  <svg className="size-full -rotate-90" viewBox="0 0 80 80" aria-hidden="true">
                    <circle
                      cx="40"
                      cy="40"
                      r={radius}
                      stroke="currentColor"
                      strokeWidth="6"
                      fill="transparent"
                      className="text-muted/60"
                    />
                    <circle
                      cx="40"
                      cy="40"
                      r={radius}
                      stroke="currentColor"
                      strokeWidth="6"
                      strokeDasharray={circumference}
                      strokeDashoffset={strokeDashoffset}
                      strokeLinecap="round"
                      fill="transparent"
                      className={
                        course.compRate >= 70
                          ? "text-success transition duration-700"
                          : course.compRate >= 30
                            ? "text-primary transition duration-700"
                            : "text-muted-foreground transition duration-700"
                      }
                    />
                  </svg>
                  <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                    <span className="text-base font-bold tabular-nums text-foreground leading-none">
                      {course.compRate}%
                    </span>
                    <span className="text-xs text-muted-foreground mt-0.5">Hoàn thành</span>
                  </div>
                </div>
              </div>

              {/* Thông số dưới chân thẻ */}
              <div className="pt-2.5 border-t border-border/60 flex items-center justify-between gap-2 text-xs text-muted-foreground tabular-nums w-full">
                <div className="flex items-center gap-3 min-w-0">
                  <span className="inline-flex items-center gap-1">
                    <Users className="size-3.5 shrink-0" aria-hidden="true" />
                    <span>{course.totalStudents}</span>
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <BookOpen className="size-3.5 shrink-0" aria-hidden="true" />
                    <span>{course.weekCount} tuần</span>
                  </span>
                </div>
                <ChevronRight
                  className="size-3.5 text-muted-foreground/60 group-hover:text-foreground group-hover:translate-x-0.5 transition shrink-0"
                  aria-hidden="true"
                />
              </div>
            </ButtonPrimitive>
          );
        })}
      </div>
    </div>
  );
}
