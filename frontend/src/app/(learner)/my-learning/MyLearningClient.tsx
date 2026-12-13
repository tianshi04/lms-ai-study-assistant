"use client";

import { useState, useEffect, useMemo } from "react";
import Link from "next/link";
import Image from "next/image";
import { useSearchParams } from "next/navigation";
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Award,
  Check,
  Eye,
  FileDown,
  Layers,
} from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { useDownloadCertificatePdf } from "@/lib/hooks/useDownloadCertificatePdf";
import { usePageAction } from "@/lib/ai_page_actions";

import { Tabs } from "@/components/ui/Tabs";
import { Progress } from "@/components/ui/Progress";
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

function CertificatePartnerIcon({
  logoUrl,
  partnerName,
}: {
  logoUrl?: string;
  partnerName: string;
}) {
  const [imgError, setImgError] = useState(false);

  if (logoUrl && !imgError) {
    return (
      <Image
        src={logoUrl}
        alt={partnerName}
        width={28}
        height={28}
        unoptimized
        onError={() => setImgError(true)}
        className="size-7 object-contain rounded dark:brightness-200 dark:contrast-200"
      />
    );
  }

  return (
    <div className="size-7 rounded bg-primary/10 flex items-center justify-center text-primary font-bold text-xs shrink-0">
      {partnerName.slice(0, 2).toUpperCase()}
    </div>
  );
}

function TabSkeletonGrid() {
  return (
    <div className="w-full grid grid-cols-1 @min-[640px]/main:grid-cols-2 @min-[960px]/main:grid-cols-3 gap-6">
      {[1, 2, 3, 4, 5, 6].map((n) => (
        <div
          key={n}
          className="bg-card border border-border rounded-2xl p-6 animate-pulse shadow-sm flex flex-col justify-between h-64"
        >
          <div>
            <div className="flex justify-between items-center mb-4">
              <div className="h-3 bg-muted rounded w-1/4" />
              <div className="h-4 bg-muted rounded w-1/5" />
            </div>
            <div className="h-6 bg-muted rounded w-3/4 mb-3" />
            <div className="h-4 bg-muted rounded w-1/2 mb-6" />
          </div>
          <div>
            <div className="h-2 bg-muted rounded mb-4" />
            <div className="h-10 bg-muted rounded-xl" />
          </div>
        </div>
      ))}
    </div>
  );
}

function TabErrorMessage({ message }: { message: string }) {
  return (
    <div className="bg-destructive/10 border border-destructive/20 text-destructive p-6 rounded-2xl text-center">
      <p className="font-semibold">{message}</p>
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

  const { courseCertByCourseId, filteredCertificates, activeSpecializations } = useMemo(() => {
    const courseMap = new Map<string, VerifiedCertificate>();
    const specMap = new Map<string, VerifiedCertificate>();
    for (const cert of certificates) {
      if (
        cert.certificateType === CertificateType.SPECIALIZATION ||
        Boolean(cert.specializationId)
      ) {
        if (cert.specializationId) specMap.set(cert.specializationId, cert);
      } else if (cert.courseId) {
        courseMap.set(cert.courseId, cert);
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
    <>
      {!loadingCourses && continueCourse && (
        <section
          aria-label="Tiếp tục học tập"
          className="mb-8 grid grid-cols-1 lg:grid-cols-3 gap-5"
        >
          <div className="lg:col-span-2 rounded-3xl p-6 sm:p-7 bg-surface-container-low border border-outline-variant flex flex-col justify-between gap-6">
            <div className="space-y-1.5">
              <p className="text-xs font-bold text-primary uppercase tracking-wider">
                Tiếp tục bài học gần nhất
              </p>
              <h2 className="text-xl sm:text-2xl font-extrabold text-on-surface line-clamp-2">
                {continueCourse.courseTitle}
              </h2>
              <p className="text-sm text-on-surface-variant">{continueCourse.partnerName}</p>
            </div>
            <div className="space-y-4">
              <Progress.Linear
                value={continueCourse.progressPercent}
                showLabel
                label="Tiến độ hiện tại"
                thickness="thick"
              />
              <Button variant="filled" render={<Link href={continueHref} />} className="gap-2">
                <span>Tiếp tục bài học</span>
                <ArrowRight className="size-4" aria-hidden="true" />
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-1 gap-4">
            <div className="rounded-2xl p-5 bg-surface-container-low border border-outline-variant flex items-center gap-4">
              <div className="size-11 rounded-xl bg-primary-container text-on-primary-container flex items-center justify-center shrink-0">
                <Layers className="size-5" aria-hidden="true" />
              </div>
              <div>
                <p className="text-xs font-semibold text-on-surface-variant">Đang theo học</p>
                <p className="text-2xl font-black text-on-surface">{inProgressCourses.length}</p>
              </div>
            </div>
            <div className="rounded-2xl p-5 bg-surface-container-low border border-outline-variant flex items-center gap-4">
              <div className="size-11 rounded-xl bg-tertiary-container text-on-tertiary-container flex items-center justify-center shrink-0">
                <Award className="size-5" aria-hidden="true" />
              </div>
              <div>
                <p className="text-xs font-semibold text-on-surface-variant">Chứng chỉ đạt được</p>
                <p className="text-2xl font-black text-on-surface">{certificates.length}</p>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Tabs */}
      <Tabs.Root value={activeTab} onValueChange={(val) => handleTabChange(val as string)}>
        <Tabs.List className="mb-8 flex-wrap max-w-full">
          <Tabs.Tab value="IN_PROGRESS">
            <span>{"Đang tiến hành"}</span>
          </Tabs.Tab>
          <Tabs.Tab value="COMPLETED">
            <span>{"Đã hoàn thành"}</span>
          </Tabs.Tab>
          <Tabs.Tab value="CERTIFICATES">
            <span>{"Chứng chỉ"}</span>
          </Tabs.Tab>
        </Tabs.List>

        {/* Tab Panel: IN_PROGRESS */}
        <Tabs.Panel value="IN_PROGRESS">
          {loadingCourses ? (
            <TabSkeletonGrid />
          ) : coursesError ? (
            <TabErrorMessage message={coursesError.message} />
          ) : inProgressCourses.length === 0 ? (
            <div className="py-16 text-center text-muted-foreground">
              <BookOpen
                className="size-16 mx-auto text-muted-foreground/50 mb-4"
                aria-hidden="true"
              />
              <h3 className="text-lg font-bold text-foreground mb-2">
                {"Không có khóa học nào đang tiến hành"}
              </h3>
              <p className="text-sm text-muted-foreground mb-6">
                {
                  "Bạn chưa ghi danh khóa học nào hoặc đã hoàn thành tất cả. Khám phá các khóa học mới ngay!"
                }
              </p>
              <Button variant="filled" render={<Link href="/courses" />}>
                {"Khám phá danh mục"}
              </Button>
            </div>
          ) : (
            <div className="w-full grid grid-cols-1 @min-[640px]/main:grid-cols-2 @min-[960px]/main:grid-cols-3 gap-8 p-6">
              {inProgressCourses.map((course) => (
                <div
                  key={course.courseId}
                  className="group relative bg-card text-card-foreground border border-border rounded-2xl shadow-sm hover:shadow-md hover:border-primary/40 transition-colors duration-[200ms] ease-m3-emphasized flex flex-col h-full"
                >
                  <div className="p-6 flex-1 rounded-t-2xl">
                    <div className="flex items-center justify-between mb-3">
                      <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                        {course.partnerName}
                      </span>
                    </div>
                    <Link
                      href={`/courses/${course.courseId}`}
                      className="block group-hover:text-primary transition-colors"
                    >
                      <h3 className="text-lg font-bold text-foreground min-w-0 line-clamp-2 mb-3">
                        {course.courseTitle}
                      </h3>
                    </Link>

                    <div className="mb-2">
                      <Progress.Linear value={course.progressPercent} showLabel label="Tiến độ" />
                    </div>
                  </div>

                  <div className="p-4 border-t border-border bg-muted/40 rounded-b-2xl">
                    <Button
                      variant="filled"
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
                </div>
              ))}
            </div>
          )}

          {/* Active / Completed Specializations Tracker */}
          {activeSpecializations.length > 0 && (
            <div className="px-6 pb-8 pt-2 space-y-4">
              <h3 className="text-base font-bold text-foreground flex items-center gap-2">
                <Award className="size-5 text-warning-text" aria-hidden="true" />
                <span>{"Chuyên ngành của tôi"}</span>
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {activeSpecializations.map(
                  ({ spec, totalCourses, certifiedCount, earnedSpecCert }) => {
                    const pct =
                      totalCourses > 0 ? Math.round((certifiedCount / totalCourses) * 100) : 0;
                    return (
                      <div
                        key={spec.id}
                        className="bg-card border border-border rounded-3xl p-5 flex flex-col justify-between gap-4 shadow-sm"
                      >
                        <div className="space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <Badge variant="warning">{"Chuyên ngành"}</Badge>
                            {earnedSpecCert ? (
                              <Badge variant="success">{"Đã đạt chứng chỉ"}</Badge>
                            ) : (
                              <span className="text-xs font-bold text-primary">{`${certifiedCount}/${totalCourses} môn`}</span>
                            )}
                          </div>
                          <h4 className="text-base font-bold text-foreground line-clamp-2">
                            {spec.title}
                          </h4>
                          <Progress.Linear value={pct} />
                        </div>
                        <div className="flex items-center gap-2">
                          <Button
                            variant="tonal"
                            size="sm"
                            render={<Link href={`/specializations/${spec.id}`} />}
                            className="flex-1 text-xs font-bold"
                          >
                            <span>{"Xem lộ trình"}</span>
                            <ArrowRight className="size-3.5" aria-hidden="true" />
                          </Button>
                          {earnedSpecCert && (
                            <Button
                              variant="filled"
                              size="sm"
                              render={
                                <Link
                                  href={`/verify/${earnedSpecCert.certificateId}`}
                                  prefetch={false}
                                />
                              }
                              className="flex-1 text-xs font-bold"
                            >
                              <Eye className="size-3.5" aria-hidden="true" />
                              <span>{"Xem chứng chỉ"}</span>
                            </Button>
                          )}
                        </div>
                      </div>
                    );
                  },
                )}
              </div>
            </div>
          )}
        </Tabs.Panel>

        {/* Tab Panel: COMPLETED */}
        <Tabs.Panel value="COMPLETED">
          {loadingCourses ? (
            <TabSkeletonGrid />
          ) : coursesError ? (
            <TabErrorMessage message={coursesError.message} />
          ) : completedCourses.length === 0 ? (
            <div className="py-16 text-center text-muted-foreground">
              <CheckCircle2
                className="size-16 mx-auto text-muted-foreground/50 mb-4"
                aria-hidden="true"
              />
              <h3 className="text-lg font-bold text-foreground mb-2">
                {"Chưa có khóa học nào hoàn thành"}
              </h3>
              <p className="text-sm text-muted-foreground mb-6">
                {"Hãy tiếp tục hoàn thành các bài học và kiểm tra để nhận chứng chỉ!"}
              </p>
            </div>
          ) : (
            <div className="w-full grid grid-cols-1 @min-[640px]/main:grid-cols-2 @min-[960px]/main:grid-cols-3 gap-8 p-6">
              {completedCourses.map((course) => (
                <div
                  key={course.courseId}
                  className="group relative bg-card text-card-foreground border border-border rounded-2xl shadow-sm hover:shadow-md hover:border-primary/40 transition-colors duration-[200ms] ease-m3-emphasized flex flex-col h-full"
                >
                  <div className="p-6 flex-1 rounded-t-2xl">
                    <div className="flex items-center justify-between mb-3">
                      <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                        {course.partnerName}
                      </span>
                    </div>
                    <Link
                      href={`/courses/${course.courseId}`}
                      className="block group-hover:text-primary transition-colors"
                    >
                      <h3 className="text-lg font-bold text-foreground min-w-0 line-clamp-2 mb-3">
                        {course.courseTitle}
                      </h3>
                    </Link>

                    <div className="mb-2">
                      <Progress.Linear value={course.progressPercent} showLabel label="Tiến độ" />
                    </div>
                  </div>

                  <div className="p-4 border-t border-border bg-muted/40 rounded-b-2xl">
                    <div className="flex items-center gap-2">
                      {courseCertByCourseId.has(course.courseId) && (
                        <Button
                          variant="filled"
                          size="sm"
                          render={
                            <Link
                              href={`/verify/${courseCertByCourseId.get(course.courseId)?.certificateId}`}
                              prefetch={false}
                            />
                          }
                          className="flex-1 bg-success text-success-foreground hover:bg-success-hover text-xs font-bold"
                        >
                          <Award className="size-4" aria-hidden="true" />
                          <span>{"Xem chứng chỉ"}</span>
                        </Button>
                      )}
                      <Button
                        variant="filled"
                        size="sm"
                        render={<Link href={`/learn/${course.courseId}`} />}
                        className="flex-1 text-xs font-semibold"
                      >
                        {"Đánh giá khóa học"}
                      </Button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Tabs.Panel>

        {/* Tab Panel: CERTIFICATES */}
        <Tabs.Panel value="CERTIFICATES">
          {loadingCertificates ? (
            <TabSkeletonGrid />
          ) : certsError ? (
            <TabErrorMessage message={certsError.message} />
          ) : certificates.length === 0 ? (
            <div className="py-16 text-center text-muted-foreground">
              <Award className="size-16 mx-auto text-muted-foreground/50 mb-4" aria-hidden="true" />
              <h3 className="text-lg font-bold text-foreground mb-2">{"Chưa có chứng chỉ nào"}</h3>
              <p className="text-sm text-muted-foreground mb-6">
                {"Bạn chưa đạt được chứng chỉ nào. Hãy hoàn thành khóa học để nhận chứng chỉ."}
              </p>
              <Button variant="filled" render={<Link href="/courses" />}>
                {"Khám phá khóa học"}
              </Button>
            </div>
          ) : (
            <div className="space-y-6 p-6">
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant={certFilter === "ALL" ? "filled" : "outlined"}
                  onClick={() => setCertFilter("ALL")}
                >
                  {`Tất cả (${certificates.length})`}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={certFilter === "COURSE" ? "filled" : "outlined"}
                  onClick={() => setCertFilter("COURSE")}
                >
                  {"Chứng chỉ khóa học"}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={certFilter === "SPECIALIZATION" ? "filled" : "outlined"}
                  onClick={() => setCertFilter("SPECIALIZATION")}
                >
                  {"Chứng chỉ chuyên ngành"}
                </Button>
              </div>

              <div className="w-full grid grid-cols-1 @min-[640px]/main:grid-cols-2 @min-[960px]/main:grid-cols-3 gap-8">
                {filteredCertificates.map((cert) => {
                  const isSpec =
                    cert.certificateType === CertificateType.SPECIALIZATION ||
                    Boolean(cert.specializationId);
                  return (
                    <div
                      key={cert.certificateId}
                      className={`group relative bg-card text-card-foreground border rounded-3xl shadow-sm hover:shadow-md transition-colors duration-[200ms] ease-m3-emphasized flex flex-col justify-between ${
                        isSpec
                          ? "border-warning/50 hover:border-warning"
                          : "border-border hover:border-primary/40"
                      }`}
                    >
                      <div className="p-6 rounded-t-3xl">
                        {/* Header Badge & Partner */}
                        <div className="flex items-center justify-between gap-2 mb-3">
                          <div className="flex items-center gap-2 min-w-0">
                            <CertificatePartnerIcon
                              logoUrl={cert.partnerLogoUrl}
                              partnerName={cert.partnerName}
                            />
                            <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground min-w-0 truncate">
                              {cert.partnerName}
                            </span>
                          </div>
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-success/10 text-success border border-success/20 shrink-0">
                            <Check className="size-3.5" aria-hidden="true" />
                            {"Đã xác minh"}
                          </span>
                        </div>

                        <div className="mb-3">
                          <Badge variant={isSpec ? "warning" : "primary"} className="text-xs">
                            {isSpec ? "Chuyên ngành" : "Khóa học"}
                          </Badge>
                        </div>

                        {/* Course / Specialization Title */}
                        <h3 className="text-lg font-bold text-foreground leading-snug min-w-0 line-clamp-2 mb-2 group-hover:text-primary transition-colors">
                          {cert.courseTitle}
                        </h3>

                        {isSpec && (cert.completedCourseTitles?.length ?? 0) > 0 && (
                          <p className="text-xs text-muted-foreground mb-3">
                            {`Hoàn thành ${cert.completedCourseTitles.length} khóa học thành phần`}
                          </p>
                        )}

                        {/* Details */}
                        <div className="space-y-2 text-xs text-muted-foreground bg-muted p-3.5 rounded-2xl border border-border">
                          <div className="flex justify-between items-center">
                            <span className="font-medium">{"Cấp ngày"}:</span>
                            <span className="font-semibold text-foreground">{cert.issueDate}</span>
                          </div>
                          <div className="flex justify-between items-center">
                            <span className="font-medium">{"Mã chứng chỉ"}:</span>
                            <span className="font-mono text-xs font-bold text-primary min-w-0 truncate max-w-37.5">
                              {cert.certificateId}
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* Footer Actions */}
                      <div className="p-4 border-t border-border bg-muted/50 flex items-center gap-2 rounded-b-3xl">
                        <Button
                          variant="filled"
                          size="sm"
                          render={
                            <Link
                              href={cert.verificationUrl || `/verify/${cert.certificateId}`}
                              prefetch={false}
                            />
                          }
                          className="flex-1 text-xs font-bold"
                        >
                          <Eye className="size-4" aria-hidden="true" />
                          <span>{"Xem chứng chỉ"}</span>
                        </Button>
                        <Button
                          type="button"
                          variant="outlined"
                          size="sm"
                          onClick={() => downloadPdf(cert.certificateId)}
                          disabled={downloadingCertId === cert.certificateId}
                          className="text-xs font-bold shrink-0"
                        >
                          <FileDown className="size-4" aria-hidden="true" />
                          <span>
                            {downloadingCertId === cert.certificateId ? "Đang tải…" : "Tải PDF"}
                          </span>
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </Tabs.Panel>
      </Tabs.Root>
    </>
  );
}
