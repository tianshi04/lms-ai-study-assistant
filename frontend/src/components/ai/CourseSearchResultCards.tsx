"use client";

import { ArrowUpRight, BookOpen, Star } from "lucide-react";
import { Surface } from "@/components/ui/Surface";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Skeleton } from "@/components/ui/Skeleton";

export interface CourseSearchCardItem {
  id: string;
  slug: string;
  title: string;
  partnerName: string;
  subject: string;
  level: string;
  averageRating: number;
  reviewCount: number;
  price: number;
}

export interface CourseSearchResultPayload {
  type: "course_search_results";
  label: string;
  searchUrl: string;
  courses: CourseSearchCardItem[];
}

export function isCourseSearchResultPayload(value: unknown): value is CourseSearchResultPayload {
  return (
    typeof value === "object" &&
    value !== null &&
    "type" in value &&
    (value as { type?: unknown }).type === "course_search_results" &&
    "courses" in value &&
    Array.isArray((value as { courses?: unknown }).courses)
  );
}

function formatPriceVnd(price: number): string {
  if (!Number.isFinite(price) || price <= 0) return "Miễn phí / Audit";
  return new Intl.NumberFormat("vi-VN", {
    style: "currency",
    currency: "VND",
    maximumFractionDigits: 0,
  }).format(price);
}

export function CourseSearchLoadingCard({ label }: { label?: string }) {
  return (
    <Surface
      variant="low"
      shape="xl"
      className="my-1.5 p-3 border border-outline-variant/35 flex flex-col gap-2.5 w-full"
    >
      <div className="flex items-center gap-2 text-[11px] font-semibold text-on-surface-variant">
        <BookOpen className="w-3.5 h-3.5 text-primary animate-pulse shrink-0" aria-hidden="true" />
        <span className="truncate">
          {label ? `Đang tìm khóa học ${label}…` : "Đang tìm kiếm khóa học…"}
        </span>
      </div>
      <div className="flex flex-col gap-2">
        {[0, 1].map((idx) => (
          <div
            key={idx}
            className="rounded-lg bg-surface-container-lowest/70 border border-outline-variant/25 p-2.5 space-y-2"
          >
            <Skeleton className="h-3.5 w-4/5" />
            <Skeleton className="h-3 w-1/2" />
            <div className="flex items-center gap-2 pt-0.5">
              <Skeleton className="h-4 w-16 rounded-full" />
              <Skeleton className="h-4 w-12 rounded-full" />
            </div>
          </div>
        ))}
      </div>
    </Surface>
  );
}

export function CourseSearchResultCards({
  payload,
  onNavigate,
}: {
  payload: CourseSearchResultPayload;
  onNavigate: (path: string) => void;
}) {
  const { label, searchUrl, courses } = payload;

  if (courses.length === 0) {
    return (
      <Surface
        variant="low"
        shape="xl"
        className="my-1.5 p-3 border border-outline-variant/40 flex flex-col gap-2"
      >
        <p className="text-xs text-on-surface-variant">
          Chưa tìm thấy khóa học phù hợp với <span className="font-semibold">{label}</span>.
        </p>
        <Button
          type="button"
          variant="tonal"
          size="xs"
          onClick={() => onNavigate("/courses")}
          trailingIcon={<ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />}
          className="w-fit"
        >
          Khám phá toàn bộ danh mục
        </Button>
      </Surface>
    );
  }

  return (
    <div className="my-1.5 flex flex-col gap-2 w-full">
      <div className="flex items-center justify-between gap-2 px-0.5">
        <span className="text-[11px] font-semibold text-on-surface-variant flex items-center gap-1.5">
          <BookOpen className="w-3.5 h-3.5 text-primary shrink-0" aria-hidden="true" />
          <span>Khóa học gợi ý ({courses.length})</span>
        </span>
        {searchUrl && (
          <Button
            type="button"
            variant="text"
            size="xs"
            onClick={() => onNavigate(searchUrl)}
            trailingIcon={<ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />}
            className="h-6 px-2 text-[11px]"
          >
            Xem tất cả
          </Button>
        )}
      </div>

      <div className="flex flex-col gap-1.5">
        {courses.map((course) => {
          const href = `/courses/${encodeURIComponent(course.slug || course.id)}`;
          return (
            <button
              key={course.id}
              type="button"
              onClick={() => onNavigate(href)}
              className="w-full text-left rounded-xl bg-surface-container-low hover:bg-surface-container border border-outline-variant/35 hover:border-primary/40 p-2.5 transition-colors cursor-pointer group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-on-surface group-hover:text-primary line-clamp-2 leading-snug">
                    {course.title}
                  </p>
                  {course.partnerName && (
                    <p className="text-[11px] text-on-surface-variant truncate mt-0.5">
                      {course.partnerName}
                    </p>
                  )}
                </div>
                <ArrowUpRight
                  className="w-3.5 h-3.5 text-on-surface-variant group-hover:text-primary shrink-0 mt-0.5 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5"
                  aria-hidden="true"
                />
              </div>

              <div className="flex flex-wrap items-center gap-1.5 mt-2">
                {course.level && (
                  <Badge variant="outlined" size="sm">
                    {course.level}
                  </Badge>
                )}
                {course.subject && (
                  <Badge variant="secondary" size="sm">
                    {course.subject}
                  </Badge>
                )}
                {course.reviewCount > 0 && (
                  <span className="inline-flex items-center gap-0.5 text-[11px] font-medium text-on-surface-variant ml-auto">
                    <Star
                      className="w-3 h-3 text-amber-400 fill-amber-400 shrink-0"
                      aria-hidden="true"
                    />
                    <span>{course.averageRating.toFixed(1)}</span>
                    <span className="text-[10px] opacity-75">({course.reviewCount})</span>
                  </span>
                )}
                {course.reviewCount === 0 && (
                  <span className="text-[11px] font-medium text-primary ml-auto">
                    {formatPriceVnd(course.price)}
                  </span>
                )}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
