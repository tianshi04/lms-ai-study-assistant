"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { User, BookOpen, ArrowRight } from "lucide-react";
import type { Course } from "@/gen/catalog/v1/catalog_pb";

import { Card } from "@/components/ui/Card";
import { Progress } from "@/components/ui/Progress";
import { PartnerLogo } from "./PartnerLogo";

const INTENT_PREFETCH_DELAY_MS = 100;

export interface CourseCardProps {
  course: Course;
  progress?: number;
  /** Eagerly prefetch full course detail in viewport (use only on small curated lists like Landing Featured). */
  eagerPrefetch?: boolean;
}

export function CourseCard({ course, progress, eagerPrefetch = false }: CourseCardProps) {
  const router = useRouter();
  const intentTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const prefetchedHrefRef = useRef<string | null>(null);

  const instructorsText = (course.instructorNames ?? []).join(", ");
  const courseHref = `/courses/${course.id}`;

  useEffect(() => {
    return () => {
      if (intentTimerRef.current) {
        clearTimeout(intentTimerRef.current);
        intentTimerRef.current = null;
      }
    };
  }, [courseHref]);

  const scheduleIntentPrefetch = () => {
    if (eagerPrefetch || prefetchedHrefRef.current === courseHref || intentTimerRef.current) return;
    intentTimerRef.current = setTimeout(() => {
      intentTimerRef.current = null;
      prefetchedHrefRef.current = courseHref;
      router.prefetch(courseHref, { kind: "full" });
    }, INTENT_PREFETCH_DELAY_MS);
  };

  const cancelIntentPrefetch = () => {
    if (intentTimerRef.current) {
      clearTimeout(intentTimerRef.current);
      intentTimerRef.current = null;
    }
  };

  return (
    <Card
      variant="outlined"
      interactive
      className="group relative hover:z-10 hover:border-primary/40 rounded-2xl p-6 flex flex-col justify-between focus-within:ring-2 focus-within:ring-primary/50 focus-within:ring-offset-2 focus-within:ring-offset-background"
    >
      <div>
        {/* Partner Header */}
        <div className="flex items-center gap-3 mb-4 h-7 min-w-0">
          <PartnerLogo logoUrl={course.partnerLogoUrl} partnerName={course.partnerName} />
        </div>

        {/* Title & Description */}
        <Link
          href={courseHref}
          prefetch={eagerPrefetch ? "prefetch" : "auto"}
          onMouseEnter={scheduleIntentPrefetch}
          onMouseLeave={cancelIntentPrefetch}
          onFocus={scheduleIntentPrefetch}
          onBlur={cancelIntentPrefetch}
          className="block focus-visible:outline-none after:absolute after:inset-0 after:content-['']"
        >
          <h3 className="text-xl font-bold text-on-surface group-hover:text-primary transition-colors mb-3 min-w-0 line-clamp-2">
            {course.title}
          </h3>
        </Link>
        <p className="text-sm text-on-surface-variant mb-6 min-w-0 line-clamp-3 leading-relaxed">
          {course.description}
        </p>

        {progress !== undefined && progress !== null && (
          <div className="mb-4">
            <Progress.Linear value={progress} showLabel label="Tiến độ học tập" />
          </div>
        )}
      </div>

      <div>
        {/* Instructors & Modules Count + Restrained Action Indicator */}
        <div className="pt-4 border-t border-outline-variant/80 flex items-center justify-between gap-3 text-xs text-on-surface-variant font-medium">
          <div className="flex items-center gap-3 min-w-0">
            {instructorsText && (
              <span className="flex items-center gap-1.5 min-w-0 max-w-[140px]">
                <User className="w-3.5 h-3.5 text-on-surface-variant shrink-0" aria-hidden="true" />
                <span className="truncate">{instructorsText}</span>
              </span>
            )}
            <span className="flex items-center gap-1.5 shrink-0">
              <BookOpen className="w-3.5 h-3.5 text-on-surface-variant" aria-hidden="true" />
              {(course.weekModules ?? []).length} {"Tuần học"}
            </span>
          </div>

          <span
            aria-hidden="true"
            className="inline-flex items-center gap-1 px-2.5 py-1 -mr-1.5 rounded-full text-primary font-semibold transition-colors duration-[var(--duration-fast)] group-hover:bg-primary/10 shrink-0 pointer-events-none"
          >
            {"Chi tiết"}
            <ArrowRight
              className="w-3.5 h-3.5 transition-transform duration-[var(--duration-fast)] group-hover:translate-x-0.5"
              aria-hidden="true"
            />
          </span>
        </div>
      </div>
    </Card>
  );
}
