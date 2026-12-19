import { create } from "@bufbuild/protobuf";
import { Suspense } from "react";
import { getAuthServer } from "@/lib/auth_server";
import { getCachedCourseDetail } from "@/lib/cached_course_detail";
import { getRpcServerClient } from "@/lib/server_connect_client";
import { resolveInitialActiveItem } from "@/lib/player_initial_state";
import {
  LearningProgressSchema,
  LearningService,
  type LearningProgress,
  type PersonalNote,
} from "@/gen/learning/v1/learning_pb";
import { PaymentService } from "@/gen/payment/v1/payment_pb";
import type { VideoPositionEntry } from "@/lib/video_position_cache";
import { CoursePlayerClient } from "./CoursePlayerClient";

type LearnSearchParams = {
  itemId?: string;
  item?: string;
  preview?: string;
  tab?: string;
  threadId?: string;
};

async function CoursePlayerWrapper({
  paramsPromise,
  searchParamsPromise,
}: {
  paramsPromise: Promise<{ courseId: string }>;
  searchParamsPromise: Promise<LearnSearchParams>;
}) {
  const [{ courseId }, resolvedSearchParams, session] = await Promise.all([
    paramsPromise,
    searchParamsPromise,
    getAuthServer(),
  ]);

  const { detail } = await getCachedCourseDetail(courseId);
  const course = detail?.course ?? null;

  const isAdmin =
    session.userRole === "USER_ROLE_ADMIN" || session.userRole === "USER_ROLE_SUPER_ADMIN";
  const isInstructorOrAdmin = isAdmin || session.userRole === "USER_ROLE_INSTRUCTOR";
  const isCourseStaff = Boolean(
    session.userId &&
    course &&
    (course.ownerId === session.userId ||
      (course.coInstructorIds || []).includes(session.userId) ||
      (course.taIds || []).includes(session.userId)),
  );
  // Course staff (owner, co-instructor, TA) and platform admins cannot enroll or submit graded work
  // in their own courses (or any course for admins); force Preview Mode automatically even if
  // `?preview=true` was omitted in the URL.
  const isForcedPreview = isAdmin || isCourseStaff;
  const isPreviewMode =
    isForcedPreview || (isInstructorOrAdmin && resolvedSearchParams.preview === "true");
  const requestedItemId = resolvedSearchParams.itemId || resolvedSearchParams.item || null;

  let initialProgress: LearningProgress | null = null;
  let initialNotes: PersonalNote[] = [];
  let initialVideoPositions: Record<string, VideoPositionEntry> = {};
  let initialPaymentAccess: { hasPaidAccess: boolean; accessReason: string } | null = null;
  let initialActiveItemId: string | null = null;
  let initialLockNotice = "";
  let initialHydrated = false;
  let initialFetchedAt: number | undefined;

  if (course) {
    const resolvedId = course.id || courseId;

    if (isPreviewMode) {
      initialProgress = create(LearningProgressSchema, {
        userId: session.userId || "preview-user",
        courseId: resolvedId,
        overallProgressPercent: 0,
        completedItemIds: [],
        weeklyDeadlines: [],
        lastAccessedAt: "",
        lastAccessedItemId: "",
        enrolledAt: "",
        completedAt: "",
      });
      initialPaymentAccess = { hasPaidAccess: true, accessReason: "preview" };
      const resolved = resolveInitialActiveItem({
        course,
        progress: initialProgress,
        requestedItemId,
        isPreviewMode: true,
        hasPaidAccess: true,
      });
      initialActiveItemId = resolved.item?.id ?? null;
      initialLockNotice = resolved.lockNotice;
      initialHydrated = true;
      initialFetchedAt = Date.now();
    } else if (session.accessToken) {
      const [learningClient, paymentClient] = await Promise.all([
        getRpcServerClient(LearningService),
        getRpcServerClient(PaymentService),
      ]);

      const [progressRes, notesRes, paymentAccessRes] = await Promise.all([
        learningClient.getProgress({ courseId: resolvedId, currentItemId: "" }).catch(() => null),
        learningClient
          .listPersonalNotes({ courseId: resolvedId })
          .catch(() => ({ notes: [] as PersonalNote[] })),
        paymentClient.getUserPaymentAccess({ courseId: resolvedId }).catch(() => null),
      ]);

      if (progressRes) {
        initialProgress = progressRes.progress ?? null;
        initialNotes = notesRes.notes ?? [];
        const positionsMap: Record<string, VideoPositionEntry> = {};
        for (const vp of progressRes.videoPositions || []) {
          positionsMap[vp.itemId] = {
            positionSeconds: vp.positionSeconds,
            maxWatchedSeconds: Math.max(vp.maxWatchedSeconds ?? 0, vp.positionSeconds),
            durationSeconds: vp.durationSeconds,
            updatedAt: vp.updatedAt,
          };
        }
        initialVideoPositions = positionsMap;
        if (paymentAccessRes) {
          initialPaymentAccess = {
            hasPaidAccess: paymentAccessRes.hasPaidAccess,
            accessReason: paymentAccessRes.accessReason,
          };
        }
        const resolved = resolveInitialActiveItem({
          course,
          progress: initialProgress,
          requestedItemId,
          isPreviewMode: false,
          hasPaidAccess: initialPaymentAccess ? initialPaymentAccess.hasPaidAccess : null,
        });
        initialActiveItemId = resolved.item?.id ?? null;
        initialLockNotice = resolved.lockNotice;
        initialHydrated = true;
        initialFetchedAt = Date.now();
      }
    }
  }

  return (
    <CoursePlayerClient
      key={course?.id || courseId}
      initialCourse={course}
      initialProgress={initialProgress}
      initialNotes={initialNotes}
      initialVideoPositions={initialVideoPositions}
      initialPaymentAccess={initialPaymentAccess}
      initialActiveItemId={initialActiveItemId}
      initialLockNotice={initialLockNotice}
      initialHydrated={initialHydrated}
      initialFetchedAt={initialFetchedAt}
    />
  );
}

export default function CoursePlayerPage({
  params,
  searchParams,
}: {
  params: Promise<{ courseId: string }>;
  searchParams: Promise<LearnSearchParams>;
}) {
  return (
    <Suspense
      fallback={
        <div
          data-page="learn"
          className="min-h-dvh bg-surface-container-low flex items-center justify-center text-muted-foreground"
        >
          <div className="flex items-center gap-3">
            <div className="size-5 border-2 border-primary border-t-transparent rounded-full animate-spin" />
            <span aria-live="polite">Đang mở Trình phát bài học…</span>
          </div>
        </div>
      }
    >
      <CoursePlayerWrapper paramsPromise={params} searchParamsPromise={searchParams} />
    </Suspense>
  );
}
