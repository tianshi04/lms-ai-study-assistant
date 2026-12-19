"use client";

import { useState, useEffect, useMemo } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowRight, BookOpen, CheckCircle2, Award, Eye, FileDown, Layers } from "lucide-react";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { Tabs } from "@/components/ui/Tabs";
import { Progress } from "@/components/ui/Progress";
import { PartnerLogo } from "@/components/course/PartnerLogo";
import { useDownloadCertificatePdf } from "@/lib/hooks/useDownloadCertificatePdf";
import { usePageAction } from "@/lib/ai_page_actions";
import { useAuth } from "@/components/providers/AuthProvider";
import {
  useMyEnrolledCoursesQuery,
  useMyCertificatesQuery,
  usePublicSpecializationsQuery,
} from "@/lib/query_hooks";
import type { EnrolledCourseSummary } from "@/gen/learning/v1/learning_pb";
import { CertificateType, type VerifiedCertificate } from "@/gen/certificate/v1/certificate_pb";

type Tab = "IN_PROGRESS" | "COMPLETED" | "CERTIFICATES";

const TAB_PARAM_MAP: Record<string, Tab> = {
  "in-progress": "IN_PROGRESS",
  completed: "COMPLETED",
  certificates: "CERTIFICATES",
};

const TAB_TO_PARAM: Record<Tab, string> = {
  IN_PROGRESS: "in-progress",
  COMPLETED: "completed",
  CERTIFICATES: "certificates",
};

function TabSkeletonGrid() {
  return (
    <div className="w-full grid grid-cols-1 @min-[640px]/main:grid-cols-2 @min-[960px]/main:grid-cols-3 gap-6">
      {[1, 2, 3, 4, 5, 6].map((n) => (
        <div
          key={n}
          className="bg-card border border-border/80 rounded-2xl p-6 animate-pulse flex flex-col justify-between h-60"
        >
          <div>
            <div className="h-5 bg-muted rounded w-1/3 mb-4" />
            <div className="h-6 bg-muted rounded w-3/4 mb-3" />
            <div className="h-4 bg-muted rounded w-1/2 mb-6" />
          </div>
          <div>
            <div className="h-2 bg-muted rounded mb-4" />
            <div className="h-9 bg-muted rounded-xl" />
          </div>
        </div>
      ))}
    </div>
  );
}

interface MyLearningClientProps {
  initialEnrolledCourses?: EnrolledCourseSummary[];
  initialCertificates?: VerifiedCertificate[];
  initialFetchedAt?: number;
}

export function MyLearningClient({
  initialEnrolledCourses,
  initialCertificates,
  initialFetchedAt,
}: MyLearningClientProps) {
  const { isAuthenticated } = useAuth();
  const searchParams = useSearchParams();

  const tabParam = searchParams.get("tab");
  const initialTab: Tab =
    tabParam && TAB_PARAM_MAP[tabParam] ? TAB_PARAM_MAP[tabParam] : "IN_PROGRESS";

  const [activeTab, setActiveTab] = useState<Tab>(initialTab);
  const [certFilter, setCertFilter] = useState<"ALL" | "COURSE" | "SPECIALIZATION">("ALL");

  useEffect(() => {
    if (tabParam && TAB_PARAM_MAP[tabParam]) {
      setActiveTab(TAB_PARAM_MAP[tabParam]);
    }
  }, [tabParam]);

  usePageAction({
    id: "switch-my-learning-tab",
    label: "Chuyển tab trong Việc học của tôi",
    policy: "auto",
    paramsHint: "in-progress | completed | certificates",
    run: (value) => {
      const normalized = (value ?? "").trim().toLowerCase();
      const targetTab = TAB_PARAM_MAP[normalized];
      if (!targetTab) {
        return "Tab không hợp lệ. Vui lòng chọn: in-progress, completed hoặc certificates.";
      }
      setActiveTab(targetTab);
      if (typeof window !== "undefined") {
        window.history.replaceState(null, "", `/my-learning?tab=${TAB_TO_PARAM[targetTab]}`);
      }
      return `Đã chuyển sang tab "${normalized}".`;
    },
  });

  usePageAction({
    id: "filter-my-certificates",
    label: "Lọc danh sách chứng chỉ theo loại",
    policy: "auto",
    paramsHint: "all | course | specialization",
    enabled: activeTab === "CERTIFICATES",
    run: (value) => {
      const normalized = (value ?? "").trim().toLowerCase();
      if (normalized === "course" || normalized === "khóa học") {
        setCertFilter("COURSE");
        return "Đã lọc chứng chỉ theo Khóa học.";
      }
      if (normalized === "specialization" || normalized === "chuyên ngành") {
        setCertFilter("SPECIALIZATION");
        return "Đã lọc chứng chỉ theo Chuyên ngành.";
      }
      setCertFilter("ALL");
      return "Đã hiển thị tất cả chứng chỉ.";
    },
  });

  // Use TanStack Query hooks hydrated from `"use cache: private"` Session App Shell data
  const {
    data: courses = [],
    isLoading: loadingCourses,
    error: coursesError,
  } = useMyEnrolledCoursesQuery({
    enabled: isAuthenticated,
    initialData: initialEnrolledCourses,
    initialDataUpdatedAt: initialEnrolledCourses ? initialFetchedAt : undefined,
  });

  const {
    data: certificates = [],
    isLoading: loadingCertificates,
    error: certsError,
  } = useMyCertificatesQuery({
    enabled: isAuthenticated,
    initialData: initialCertificates,
    initialDataUpdatedAt: initialCertificates ? initialFetchedAt : undefined,
  });

  const { data: publicSpecializations = [] } = usePublicSpecializationsQuery(
    { pageSize: 50 },
    { enabled: isAuthenticated },
  );

  const { downloadingCertId, downloadPdf } = useDownloadCertificatePdf();

  const {
    courseCertByCourseId,
    filteredCertificates,
    courseCertCount,
    specCertCount,
    activeSpecializations,
  } = useMemo(() => {
    const courseMap = new Map<string, VerifiedCertificate>();
    const specMap = new Map<string, VerifiedCertificate>();
    let cCount = 0;
    let sCount = 0;
    for (const cert of certificates) {
      if (
        cert.certificateType === CertificateType.SPECIALIZATION ||
        Boolean(cert.specializationId)
      ) {
        sCount += 1;
        if (cert.specializationId) specMap.set(cert.specializationId, cert);
      } else {
        cCount += 1;
        if (cert.courseId) courseMap.set(cert.courseId, cert);
      }
    }
    const filtered = certificates.filter((cert) => {
      const isSpec =
        cert.certificateType === CertificateType.SPECIALIZATION || Boolean(cert.specializationId);
      if (certFilter === "SPECIALIZATION") return isSpec;
      if (certFilter === "COURSE") return !isSpec;
      return true;
    });
    const enrolledIdSet = new Set(courses.map((c) => c.courseId));
    const trackedSpecs = publicSpecializations
      .map((spec) => {
        const specCourses = spec.courses || [];
        const certifiedCount = specCourses.filter((sc) => courseMap.has(sc.id)).length;
        const enrolledCount = specCourses.filter(
          (sc) => enrolledIdSet.has(sc.id) || courseMap.has(sc.id),
        ).length;
        return {
          spec,
          totalCourses: specCourses.length,
          certifiedCount,
          enrolledCount,
          earnedSpecCert: specMap.get(spec.id),
        };
      })
      .filter((item) => item.enrolledCount > 0 || Boolean(item.earnedSpecCert));

    return {
      courseCertByCourseId: courseMap,
      filteredCertificates: filtered,
      courseCertCount: cCount,
      specCertCount: sCount,
      activeSpecializations: trackedSpecs,
    };
  }, [certificates, certFilter, courses, publicSpecializations]);

  const handleTabChange = (id: string) => {
    const newTab = id as Tab;
    setActiveTab(newTab);
    const param = TAB_TO_PARAM[newTab];
    if (param && typeof window !== "undefined") {
      const url = new URL(window.location.href);
      url.searchParams.set("tab", param);
      window.history.replaceState(null, "", url.toString());
    }
  };

  const inProgressCourses = courses.filter(
    (c) => c.status === "IN_PROGRESS" || c.status === "NOT_STARTED",
  );
  const completedCourses = courses.filter((c) => c.status === "COMPLETED");
  const continueCourse =
    inProgressCourses.find((c) => c.status === "IN_PROGRESS") || inProgressCourses[0] || null;
  const continueHref = continueCourse
    ? continueCourse.lastAccessedItemId
      ? `/learn/${continueCourse.courseId}?itemId=${continueCourse.lastAccessedItemId}`
      : `/learn/${continueCourse.courseId}`
    : "/courses";

  return (
    <div className="space-y-6">
      {!loadingCourses && continueCourse && (
        <section aria-label="Tiếp tục học tập" className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <div className="lg:col-span-2 rounded-2xl p-5 sm:p-6 bg-card border border-border/80 flex flex-col justify-between gap-5">
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="text-xs font-semibold text-primary">
                  Tiếp tục bài học gần nhất
                </span>
                <span className="text-xs text-muted-foreground">{continueCourse.partnerName}</span>
              </div>
              <h2 className="text-xl sm:text-2xl font-bold text-foreground line-clamp-2 leading-snug">
                {continueCourse.courseTitle}
              </h2>
            </div>

            <div className="space-y-4">
              <Progress.Linear
                value={continueCourse.progressPercent}
                showLabel
                label="Tiến độ hiện tại"
                thickness="thick"
              />
              <div>
                <Button variant="filled" size="sm" render={<Link href={continueHref} />}>
                  <span>Tiếp tục bài học</span>
                  <ArrowRight className="size-4" aria-hidden="true" />
                </Button>
              </div>
            </div>
          </div>

          {/* Unified Learning KPI Summary Card */}
          <dl className="rounded-2xl bg-card border border-border/80 grid grid-cols-2 lg:grid-cols-1 divide-x lg:divide-x-0 lg:divide-y divide-border/70">
            <div className="px-5 py-4 flex flex-col justify-center space-y-1">
              <dt className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                <Layers className="size-3.5 text-primary shrink-0" aria-hidden="true" />
                <span>Đang theo học</span>
              </dt>
              <dd className="flex items-baseline gap-1.5">
                <span className="text-2xl font-bold text-foreground tabular-nums">
                  {inProgressCourses.length}
                </span>
                <span className="text-xs text-muted-foreground">khóa học</span>
              </dd>
            </div>

            <div className="px-5 py-4 flex flex-col justify-center space-y-1">
              <dt className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                <Award className="size-3.5 text-warning-text shrink-0" aria-hidden="true" />
                <span>Chứng chỉ đạt được</span>
              </dt>
              <dd className="flex items-baseline gap-1.5">
                <span
                  className={cn(
                    "text-2xl font-bold tabular-nums",
                    certificates.length > 0 ? "text-success" : "text-foreground",
                  )}
                >
                  {certificates.length}
                </span>
                <span className="text-xs text-muted-foreground">chứng chỉ</span>
              </dd>
            </div>
          </dl>
        </section>
      )}

      {/* Tabs */}
      <Tabs.Root value={activeTab} onValueChange={(val) => handleTabChange(val as string)}>
        <Tabs.List className="mb-6 flex-wrap max-w-full">
          <Tabs.Tab value="IN_PROGRESS">
            <span>Đang tiến hành</span>
          </Tabs.Tab>
          <Tabs.Tab value="COMPLETED">
            <span>Đã hoàn thành</span>
          </Tabs.Tab>
          <Tabs.Tab value="CERTIFICATES">
            <span>Chứng chỉ</span>
          </Tabs.Tab>
        </Tabs.List>

        {/* Tab Panel: IN_PROGRESS */}
        <Tabs.Panel value="IN_PROGRESS" className="space-y-8">
          {loadingCourses ? (
            <TabSkeletonGrid />
          ) : coursesError ? (
            <ErrorState
              title="Không thể tải danh sách khóa học"
              description={coursesError.message}
            />
          ) : inProgressCourses.length === 0 ? (
            <div className="bg-card border border-border/80 rounded-2xl p-8">
              <EmptyState
                icon={<BookOpen className="size-6 text-muted-foreground" aria-hidden="true" />}
                title="Chưa có khóa học nào đang tiến hành"
                description="Bạn chưa ghi danh khóa học nào hoặc đã hoàn thành tất cả. Khám phá thêm khóa học mới ngay."
                action={
                  <Button variant="tonal" size="sm" render={<Link href="/courses" />}>
                    <span>Khám phá danh mục</span>
                    <ArrowRight className="size-4" aria-hidden="true" />
                  </Button>
                }
              />
            </div>
          ) : (
            <div className="w-full grid grid-cols-1 @min-[640px]/main:grid-cols-2 @min-[960px]/main:grid-cols-3 gap-6">
              {inProgressCourses.map((course) => (
                <article
                  key={course.courseId}
                  className="group bg-card text-card-foreground border border-border/80 rounded-2xl hover:border-primary/40 transition-colors flex flex-col justify-between h-full"
                >
                  <div className="p-5 flex-1 space-y-3">
                    <div className="h-7 flex items-center">
                      <PartnerLogo
                        logoUrl={course.partnerLogoUrl}
                        partnerName={course.partnerName}
                      />
                    </div>
                    <Link
                      href={`/courses/${course.courseId}`}
                      className="block rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <h3 className="text-base font-bold text-foreground group-hover:text-primary transition-colors min-w-0 line-clamp-2 leading-snug">
                        {course.courseTitle}
                      </h3>
                    </Link>

                    <Progress.Linear value={course.progressPercent} showLabel label="Tiến độ" />
                  </div>

                  <div className="px-5 py-3.5 border-t border-border/70">
                    <Button
                      variant="filled"
                      size="sm"
                      render={
                        <Link
                          href={
                            course.lastAccessedItemId
                              ? `/learn/${course.courseId}?itemId=${course.lastAccessedItemId}`
                              : `/learn/${course.courseId}`
                          }
                        />
                      }
                      className="w-full"
                    >
                      {course.status === "NOT_STARTED" ? "Bắt đầu học" : "Tiếp tục học"}
                    </Button>
                  </div>
                </article>
              ))}
            </div>
          )}

          {/* Active / Completed Specializations Tracker */}
          {activeSpecializations.length > 0 && (
            <section className="space-y-4">
              <div className="flex items-center gap-2">
                <Award className="size-4 text-warning-text" aria-hidden="true" />
                <h3 className="text-base font-bold text-foreground">Chuyên ngành của tôi</h3>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                {activeSpecializations.map(
                  ({ spec, totalCourses, certifiedCount, earnedSpecCert }) => {
                    const pct =
                      totalCourses > 0 ? Math.round((certifiedCount / totalCourses) * 100) : 0;
                    return (
                      <article
                        key={spec.id}
                        className="group relative bg-card border border-border/80 hover:border-primary/40 rounded-2xl p-5 flex flex-col justify-between gap-4 transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring"
                      >
                        <div className="space-y-3">
                          <div className="flex items-center justify-between gap-2">
                            <div className="h-7 flex items-center min-w-0 flex-1">
                              <PartnerLogo
                                logoUrl={spec.partnerLogoUrl}
                                partnerName={spec.partnerName || "LMS AI Platform"}
                              />
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <Badge variant="secondary" size="sm">
                                Chuyên ngành
                              </Badge>
                              {earnedSpecCert ? (
                                <Badge variant="success" size="sm">
                                  Đã đạt chứng chỉ
                                </Badge>
                              ) : (
                                <Badge variant="outlined" size="sm">
                                  <span className="tabular-nums">{`${certifiedCount}/${totalCourses} môn`}</span>
                                </Badge>
                              )}
                            </div>
                          </div>

                          <Link
                            href={`/specializations/${spec.id}`}
                            className="block focus-visible:outline-none after:absolute after:inset-0 after:content-['']"
                          >
                            <h4 className="text-base font-bold text-foreground group-hover:text-primary transition-colors line-clamp-2 leading-snug">
                              {spec.title}
                            </h4>
                          </Link>

                          <Progress.Linear value={pct} showLabel label="Hoàn thành lộ trình" />
                        </div>

                        {earnedSpecCert && (
                          <div className="pt-3 border-t border-border/70 flex justify-end relative z-10">
                            <Button
                              variant="tonal"
                              size="xs"
                              render={
                                <Link
                                  href={`/verify/${earnedSpecCert.certificateId}`}
                                  prefetch={false}
                                />
                              }
                            >
                              <Eye className="size-3.5" aria-hidden="true" />
                              <span>Xem chứng chỉ</span>
                            </Button>
                          </div>
                        )}
                      </article>
                    );
                  },
                )}
              </div>
            </section>
          )}
        </Tabs.Panel>

        {/* Tab Panel: COMPLETED */}
        <Tabs.Panel value="COMPLETED">
          {loadingCourses ? (
            <TabSkeletonGrid />
          ) : coursesError ? (
            <ErrorState
              title="Không thể tải danh sách khóa học"
              description={coursesError.message}
            />
          ) : completedCourses.length === 0 ? (
            <div className="bg-card border border-border/80 rounded-2xl p-8">
              <EmptyState
                icon={<CheckCircle2 className="size-6 text-muted-foreground" aria-hidden="true" />}
                title="Chưa có khóa học nào hoàn thành"
                description="Hoàn thành các bài học và bài kiểm tra để mở khóa chứng chỉ cho khóa học của bạn."
              />
            </div>
          ) : (
            <div className="w-full grid grid-cols-1 @min-[640px]/main:grid-cols-2 @min-[960px]/main:grid-cols-3 gap-6">
              {completedCourses.map((course) => {
                const cert = courseCertByCourseId.get(course.courseId);
                return (
                  <article
                    key={course.courseId}
                    className="group bg-card text-card-foreground border border-border/80 rounded-2xl hover:border-primary/40 transition-colors flex flex-col justify-between h-full"
                  >
                    <div className="p-5 flex-1 space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <div className="h-7 flex items-center min-w-0 flex-1">
                          <PartnerLogo
                            logoUrl={course.partnerLogoUrl}
                            partnerName={course.partnerName}
                          />
                        </div>
                        <Badge variant="success" size="sm">
                          Hoàn thành
                        </Badge>
                      </div>
                      <Link
                        href={`/courses/${course.courseId}`}
                        className="block rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <h3 className="text-base font-bold text-foreground group-hover:text-primary transition-colors min-w-0 line-clamp-2 leading-snug">
                          {course.courseTitle}
                        </h3>
                      </Link>

                      <Progress.Linear value={course.progressPercent} showLabel label="Tiến độ" />
                    </div>

                    <div className="px-5 py-3.5 border-t border-border/70 flex items-center gap-2">
                      {cert && (
                        <Button
                          variant="filled"
                          size="sm"
                          render={<Link href={`/verify/${cert.certificateId}`} prefetch={false} />}
                          className="flex-1"
                        >
                          <Award className="size-4" aria-hidden="true" />
                          <span>Xem chứng chỉ</span>
                        </Button>
                      )}
                      <Button
                        variant={cert ? "outlined" : "filled"}
                        size="sm"
                        render={<Link href={`/learn/${course.courseId}`} />}
                        className="flex-1"
                      >
                        Đánh giá khóa học
                      </Button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </Tabs.Panel>

        {/* Tab Panel: CERTIFICATES */}
        <Tabs.Panel value="CERTIFICATES">
          {loadingCertificates ? (
            <TabSkeletonGrid />
          ) : certsError ? (
            <ErrorState
              title="Không thể tải danh sách chứng chỉ"
              description={certsError.message}
            />
          ) : certificates.length === 0 ? (
            <div className="bg-card border border-border/80 rounded-2xl p-8">
              <EmptyState
                icon={<Award className="size-6 text-muted-foreground" aria-hidden="true" />}
                title="Chưa có chứng chỉ nào"
                description="Bạn chưa đạt được chứng chỉ nào. Hoàn thành khóa học để nhận chứng chỉ xác thực."
                action={
                  <Button variant="tonal" size="sm" render={<Link href="/courses" />}>
                    <span>Khám phá khóa học</span>
                    <ArrowRight className="size-4" aria-hidden="true" />
                  </Button>
                }
              />
            </div>
          ) : (
            <div className="space-y-5">
              {/* Filter Chips Bar */}
              <div className="flex flex-wrap md:flex-nowrap items-center gap-1.5">
                <Chip
                  variant="filter"
                  selected={certFilter === "ALL"}
                  onClick={() => setCertFilter("ALL")}
                  className="shrink-0"
                >
                  {`Tất cả (${certificates.length})`}
                </Chip>
                <Chip
                  variant="filter"
                  selected={certFilter === "COURSE"}
                  onClick={() => setCertFilter("COURSE")}
                  className="shrink-0"
                >
                  {`Chứng chỉ khóa học (${courseCertCount})`}
                </Chip>
                <Chip
                  variant="filter"
                  selected={certFilter === "SPECIALIZATION"}
                  onClick={() => setCertFilter("SPECIALIZATION")}
                  className="shrink-0"
                >
                  {`Chứng chỉ chuyên ngành (${specCertCount})`}
                </Chip>
              </div>

              {filteredCertificates.length === 0 ? (
                <div className="bg-card border border-border/80 rounded-2xl p-8">
                  <EmptyState
                    icon={<Award className="size-6 text-muted-foreground" aria-hidden="true" />}
                    title="Không có chứng chỉ phù hợp bộ lọc"
                    description="Thử chọn loại chứng chỉ khác để xem toàn bộ chứng chỉ bạn đã đạt được."
                  />
                </div>
              ) : (
                <div className="w-full grid grid-cols-1 @min-[640px]/main:grid-cols-2 @min-[960px]/main:grid-cols-3 gap-6">
                  {filteredCertificates.map((cert) => {
                    const isSpec =
                      cert.certificateType === CertificateType.SPECIALIZATION ||
                      Boolean(cert.specializationId);
                    return (
                      <article
                        key={cert.certificateId}
                        className="group bg-card text-card-foreground border border-border/80 hover:border-primary/40 rounded-2xl transition-colors flex flex-col justify-between"
                      >
                        <div className="p-5 space-y-3.5">
                          {/* Header Partner & Verified Status */}
                          <div className="flex items-center justify-between gap-2">
                            <div className="h-7 flex items-center min-w-0 flex-1">
                              <PartnerLogo
                                logoUrl={cert.partnerLogoUrl}
                                partnerName={cert.partnerName}
                              />
                            </div>
                            <Badge variant="success" size="sm">
                              Đã xác minh
                            </Badge>
                          </div>

                          <div className="space-y-1.5">
                            <Badge variant={isSpec ? "warning" : "secondary"} size="sm">
                              {isSpec ? "Chuyên ngành" : "Khóa học"}
                            </Badge>

                            <h3 className="text-base font-bold text-foreground leading-snug min-w-0 line-clamp-2 group-hover:text-primary transition-colors">
                              {cert.courseTitle}
                            </h3>

                            {isSpec && (cert.completedCourseTitles?.length ?? 0) > 0 && (
                              <p className="text-xs text-muted-foreground tabular-nums">
                                {`Hoàn thành ${cert.completedCourseTitles.length} khóa học thành phần`}
                              </p>
                            )}
                          </div>

                          {/* Certificate Details */}
                          <dl className="space-y-1.5 text-xs bg-muted/40 p-3 rounded-xl border border-border/70">
                            <div className="flex justify-between items-center gap-2">
                              <dt className="text-muted-foreground">Cấp ngày</dt>
                              <dd className="font-semibold text-foreground tabular-nums">
                                {cert.issueDate}
                              </dd>
                            </div>
                            <div className="flex justify-between items-center gap-2">
                              <dt className="text-muted-foreground shrink-0">Mã chứng chỉ</dt>
                              <dd className="font-mono font-semibold text-primary truncate max-w-40">
                                {cert.certificateId}
                              </dd>
                            </div>
                          </dl>
                        </div>

                        {/* Footer Actions */}
                        <div className="px-5 py-3.5 border-t border-border/70 flex items-center gap-2">
                          <Button
                            variant="filled"
                            size="sm"
                            render={
                              <Link
                                href={cert.verificationUrl || `/verify/${cert.certificateId}`}
                                prefetch={false}
                              />
                            }
                            className="flex-1"
                          >
                            <Eye className="size-4" aria-hidden="true" />
                            <span>Xem chứng chỉ</span>
                          </Button>
                          <Button
                            type="button"
                            variant="outlined"
                            size="sm"
                            onClick={() => downloadPdf(cert.certificateId)}
                            disabled={downloadingCertId === cert.certificateId}
                            className="shrink-0"
                          >
                            <FileDown className="size-4" aria-hidden="true" />
                            <span>
                              {downloadingCertId === cert.certificateId ? "Đang tải…" : "Tải PDF"}
                            </span>
                          </Button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </Tabs.Panel>
      </Tabs.Root>
    </div>
  );
}
