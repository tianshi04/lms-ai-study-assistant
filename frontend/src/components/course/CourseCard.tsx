"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { User, BookOpen, ArrowRight } from "lucide-react";
import { CatalogService, type Course } from "@/gen/catalog/v1/catalog_pb";
import { PaymentService } from "@/gen/payment/v1/payment_pb";
import { getRpcClient } from "@/lib/connect_client";
import { useAuth } from "@/components/providers/AuthProvider";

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
  const queryClient = useQueryClient();
  const { isAuthenticated } = useAuth();
  const intentTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const prefetchedKeyRef = useRef<string | null>(null);

  const instructorsText = (course.instructorNames ?? []).join(", ");
  const courseHref = `/courses/${course.id}`;
  const prefetchKey = `${course.id}:${isAuthenticated ? "auth" : "anon"}`;

  useEffect(() => {
    return () => {
      if (intentTimerRef.current) {
        clearTimeout(intentTimerRef.current);
        intentTimerRef.current = null;
      }
    };
  }, [courseHref]);

  const scheduleIntentPrefetch = () => {
    if (prefetchedKeyRef.current === prefetchKey || intentTimerRef.current) return;
    intentTimerRef.current = setTimeout(() => {
      intentTimerRef.current = null;
      prefetchedKeyRef.current = prefetchKey;
      if (!eagerPrefetch) {
        router.prefetch(courseHref, { kind: "full" });
      }
      void queryClient.prefetchQuery({
        queryKey: ["courseDetail", course.id],
        queryFn: async () => {
          const client = getRpcClient(CatalogService);
          return client.getCourseDetail({ idOrSlug: course.id });
        },
      });
      if (isAuthenticated) {
        void queryClient.prefetchQuery({
          queryKey: ["paymentAccess", course.id],
          queryFn: async () => {
            const client = getRpcClient(PaymentService);
            const res = await client.getUserPaymentAccess({ courseId: course.id });
            return {
              hasPaidAccess: res.hasPaidAccess,
              accessReason: res.accessReason,
            };
          },
          staleTime: 30 * 1000,
        });
      }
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
      className="group relative hover:z-10 rounded-3xl p-6 flex flex-col justify-between"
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
        {/* Instructors & Modules Count */}
        <div className="pt-4 border-t border-outline-variant mb-5 flex items-center justify-between text-xs text-on-surface-variant font-medium">
          {instructorsText ? (
            <span className="flex items-center gap-1.5 min-w-0 max-w-[160px]">
              <User className="w-3.5 h-3.5 text-on-surface-variant shrink-0" aria-hidden="true" />
              <span className="truncate">{instructorsText}</span>
            </span>
          ) : (
            <span />
          )}
          <span className="flex items-center gap-1.5">
            <BookOpen className="w-3.5 h-3.5 text-on-surface-variant" aria-hidden="true" />
            {(course.weekModules ?? []).length} {"Tuần học"}
          </span>
        </div>

        {/* Visual Action Indicator (Card is clickably accessible via primary Link overlay) */}
        <div
          aria-hidden="true"
          className="w-full inline-flex items-center justify-center gap-2 py-3.5 px-5 rounded-full bg-primary group-hover:bg-primary-hover text-on-primary text-sm font-bold transition-colors shadow-xs group-hover:shadow-md pointer-events-none"
        >
          {"Xem Chi Tiết Khóa Học"}
          <ArrowRight
            className="w-4 h-4 transition-transform group-hover:translate-x-1"
            aria-hidden="true"
          />
        </div>
      </div>
    </Card>
  );
}
