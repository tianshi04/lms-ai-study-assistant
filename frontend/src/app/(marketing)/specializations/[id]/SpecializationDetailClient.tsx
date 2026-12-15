"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Award,
  BookOpen,
  Check,
  CheckCircle2,
  CreditCard,
  Eye,
  FileDown,
  Layers,
  ShieldCheck,
  Star,
} from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Progress } from "@/components/ui/Progress";
import { Surface } from "@/components/ui/Surface";
import { useToast } from "@/components/ui/Toast";
import { useAuth } from "@/components/providers/AuthProvider";
import {
  useIssueSpecializationCertificateMutation,
  useListUserPurchasesQuery,
  useMyCertificatesQuery,
  useSpecializationDetailQuery,
} from "@/lib/query_hooks";
import { useDownloadCertificatePdf } from "@/lib/hooks/useDownloadCertificatePdf";
import { usePageAction } from "@/lib/ai_page_actions";
import { getRpcClient } from "@/lib/connect_client";
import { CertificateType, type VerifiedCertificate } from "@/gen/certificate/v1/certificate_pb";
import type { Specialization } from "@/gen/catalog/v1/catalog_pb";
import { PaymentService, PaymentTargetType, PlanType } from "@/gen/payment/v1/payment_pb";

interface SpecializationDetailClientProps {
  specializationId: string;
  initialSpecialization?: Specialization | null;
  initialFetchedAt?: number;
}

export function SpecializationDetailClient({
  specializationId,
  initialSpecialization,
  initialFetchedAt,
}: SpecializationDetailClientProps) {
  const router = useRouter();
  const toast = useToast();
  const { isAuthenticated } = useAuth();
  const [checkoutLoading, setCheckoutLoading] = useState(false);
  const [logoError, setLogoError] = useState(false);

  const {
    data: specialization,
    isPending: loadingSpec,
    error: specError,
  } = useSpecializationDetailQuery(
    specializationId,
    initialSpecialization
      ? isAuthenticated
        ? {
            placeholderData: (prev) => prev ?? initialSpecialization,
          }
        : {
            initialData: initialSpecialization,
            initialDataUpdatedAt: initialFetchedAt,
          }
      : undefined,
  );

  const { data: myCertificates = [] } = useMyCertificatesQuery();
  const { data: userPurchasesData } = useListUserPurchasesQuery({ enabled: isAuthenticated });
  const issueSpecCertMutation = useIssueSpecializationCertificateMutation({
    onSuccess: (res) => {
      toast.success("Chúc mừng! Chứng chỉ Chuyên ngành của bạn đã được cấp thành công.");
      if (res.certificate?.certificateId) {
        router.push(`/verify/${res.certificate.certificateId}`);
      }
    },
    onError: (err) => {
      toast.error(err.message || "Chưa đủ điều kiện cấp Chứng chỉ Chuyên ngành.");
    },
  });

  const { downloadingCertId, downloadPdf } = useDownloadCertificatePdf();

  const { earnedCourseCertMap, earnedSpecCert } = useMemo(() => {
    const courseMap = new Map<string, VerifiedCertificate>();
    let specCert: VerifiedCertificate | undefined;
    for (const c of myCertificates) {
      if (
        c.certificateType === CertificateType.SPECIALIZATION &&
        (c.specializationId === specialization?.id || c.specializationId === specializationId)
      ) {
        specCert = c;
      } else if (c.courseId) {
        courseMap.set(c.courseId, c);
      }
    }
    return { earnedCourseCertMap: courseMap, earnedSpecCert: specCert };
  }, [myCertificates, specialization?.id, specializationId]);

  const handleCheckoutSpecialization = async () => {
    if (!specialization) return;
    if (!isAuthenticated) {
      router.push(`/auth/login?redirect=/specializations/${specialization.id}`);
      return;
    }
    setCheckoutLoading(true);
    try {
      const client = getRpcClient(PaymentService);
      const returnUrl =
        typeof window !== "undefined" ? `${window.location.origin}/payment/vnpay-return` : "";
      const res = await client.createVNPayPaymentUrl({
        targetType: PaymentTargetType.SPECIALIZATION,
        targetId: specialization.id,
        planType: PlanType.UNSPECIFIED,
        returnUrl,
      });
      if (res.success && res.paymentUrl) {
        window.location.href = res.paymentUrl;
        return;
      }
      toast.error(res.message || "Không thể khởi tạo thanh toán cho chuyên ngành này.");
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Đã xảy ra lỗi khi tạo liên kết thanh toán VNPay.",
      );
    } finally {
      setCheckoutLoading(false);
    }
  };

  const courses = specialization?.courses || [];
  const totalCourses = courses.length;
  const completedCount = courses.filter((c) => earnedCourseCertMap.has(c.id)).length;
  const completionPercent =
    totalCourses > 0 ? Math.round((completedCount / totalCourses) * 100) : 0;
  const isEligibleForSpecCert =
    totalCourses > 0 && completedCount === totalCourses && !earnedSpecCert;
  const ownedCourseIds = new Set(
    (userPurchasesData?.purchases ?? []).map((p) => p.courseId).filter(Boolean),
  );
  const ownsAllSpecCourses =
    isAuthenticated &&
    totalCourses > 0 &&
    (Boolean(userPurchasesData?.activeSubscription) ||
      courses.every((c) => ownedCourseIds.has(c.id)));

  usePageAction({
    id: "download-specialization-certificate",
    label: "Tải xuống bản PDF Chứng chỉ Chuyên ngành",
    policy: "auto",
    enabled: Boolean(specialization && earnedSpecCert?.certificateId),
    run: () => {
      if (!earnedSpecCert?.certificateId) return "Bạn chưa có Chứng chỉ Chuyên ngành này.";
      void downloadPdf(earnedSpecCert.certificateId);
      return `Đang tải xuống Chứng chỉ Chuyên ngành ${earnedSpecCert.certificateId}.`;
    },
  });

  usePageAction({
    id: "issue-specialization-certificate",
    label: "Gửi yêu cầu cấp Chứng chỉ Chuyên ngành",
    policy: "confirm",
    enabled: Boolean(specialization && isEligibleForSpecCert),
    run: () => {
      if (!specialization) return "Không tìm thấy chuyên ngành.";
      issueSpecCertMutation.mutate({ specializationId: specialization.id });
      return `Đã gửi yêu cầu cấp Chứng chỉ Chuyên ngành "${specialization.title}".`;
    },
  });

  usePageAction({
    id: "checkout-specialization",
    label: "Khởi tạo thanh toán VNPay cho gói Chuyên ngành này",
    policy: "confirm",
    enabled: Boolean(specialization && !ownsAllSpecCourses && totalCourses > 0 && !checkoutLoading),
    run: async () => {
      await handleCheckoutSpecialization();
      return "Đang chuyển sang cổng thanh toán VNPay cho gói Chuyên ngành.";
    },
  });

  if (loadingSpec) {
    return (
      <main className="max-w-6xl mx-auto px-4 py-12 w-full">
        <div className="h-64 rounded-3xl bg-muted animate-pulse mb-8" />
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          <div className="lg:col-span-7 space-y-4">
            <div className="h-32 rounded-2xl bg-muted animate-pulse" />
            <div className="h-32 rounded-2xl bg-muted animate-pulse" />
          </div>
          <div className="lg:col-span-5 h-80 rounded-3xl bg-muted animate-pulse" />
        </div>
      </main>
    );
  }

  if (specError || !specialization) {
    return (
      <main className="max-w-3xl mx-auto px-4 py-20 text-center space-y-4">
        <Award aria-hidden="true" className="size-14 text-muted-foreground mx-auto" />
        <h1 className="text-2xl font-extrabold text-foreground">
          {"Không tìm thấy chương trình chuyên ngành"}
        </h1>
        <p className="text-sm text-muted-foreground">
          {specError?.message || "Chuyên ngành này không tồn tại hoặc chưa được xuất bản."}
        </p>
        <Button variant="filled" render={<Link href="/courses" />}>
          <ArrowLeft aria-hidden="true" className="size-4" />
          <span>{"Quay lại trang Khám phá"}</span>
        </Button>
      </main>
    );
  }

  return (
    <main className="max-w-6xl mx-auto px-4 py-10 w-full flex-1 space-y-10">
      <div>
        <Link
          href="/courses"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted-foreground hover:text-primary transition-colors mb-6"
        >
          <ArrowLeft aria-hidden="true" className="size-4" />
          <span>{"Khám phá khóa học & chuyên ngành"}</span>
        </Link>

        {/* Hero Banner (Distinct tinted Program surface vs Single Course white hero) */}
        <Surface
          variant="low"
          shape="2xl"
          className="border border-border p-6 sm:p-8 bg-surface-container-low shadow-xs"
        >
          <div className="space-y-4 max-w-3xl min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-tertiary-container text-on-tertiary-container text-xs font-semibold">
                <Layers aria-hidden="true" className="size-3.5 shrink-0" />
                <span className="tabular-nums">{`Chuyên ngành · Chuỗi ${totalCourses} khóa học`}</span>
              </span>
              {earnedSpecCert && (
                <Badge variant="success" size="sm">
                  <CheckCircle2 aria-hidden="true" className="size-3.5 shrink-0" />
                  <span>{"Đã đạt Chứng chỉ Chuyên ngành"}</span>
                </Badge>
              )}
            </div>

            <h1 className="text-2xl sm:text-4xl font-extrabold text-foreground tracking-tight leading-tight text-balance">
              {specialization.title}
            </h1>

            {specialization.description && (
              <p className="text-sm sm:text-base text-muted-foreground leading-relaxed">
                {specialization.description}
              </p>
            )}

            {/* Program Snapshot Strip */}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pt-3 border-t border-border/80 text-xs text-muted-foreground font-medium">
              <div className="flex items-center gap-2">
                {specialization.partnerLogoUrl && !logoError && (
                  <Image
                    src={specialization.partnerLogoUrl}
                    alt={specialization.partnerName || "Đối tác"}
                    width={24}
                    height={24}
                    unoptimized
                    onError={() => setLogoError(true)}
                    className="size-6 rounded-md object-contain bg-card p-0.5 outline-1 -outline-offset-1 outline-black/10 dark:outline-white/10 shrink-0"
                  />
                )}
                <span>
                  {"Cấp chứng chỉ bởi "}
                  <strong className="text-foreground">{specialization.partnerName}</strong>
                </span>
              </div>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1.5 tabular-nums text-foreground font-semibold">
                <BookOpen aria-hidden="true" className="size-3.5 text-primary shrink-0" />
                {`${totalCourses} khóa học thành phần`}
              </span>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1.5 text-foreground font-semibold">
                <Award aria-hidden="true" className="size-3.5 text-primary shrink-0" />
                {"1 Chứng chỉ Chuyên ngành"}
              </span>
              {(specialization.discountPercent ?? 0) > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-success/10 border border-success/25 text-success font-bold tabular-nums">
                    {`Ưu đãi trọn gói -${specialization.discountPercent}%`}
                  </span>
                </>
              )}
            </div>
          </div>
        </Surface>
      </div>

      {/* Shared Column Subheader so Left Roadmap & Right Checkout align on the exact same top edge */}
      <div className="space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
            {"Lộ trình học tập chuyên ngành"}
          </h2>
          {isAuthenticated && totalCourses > 0 && (
            <span className="text-xs font-semibold text-primary tabular-nums">
              {`Hoàn thành ${completedCount}/${totalCourses} môn (${completionPercent}%)`}
            </span>
          )}
        </div>

        {/* Main 2-column Layout */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-start">
          {/* Left: Sequential Learning Roadmap */}
          <div className="lg:col-span-7 min-w-0">
            <div className="relative ps-8 space-y-4 before:absolute before:start-2.75 before:top-4 before:bottom-4 before:w-0.5 before:bg-border">
              {courses.map((specCourse, idx) => {
                const earnedCert = earnedCourseCertMap.get(specCourse.id);
                return (
                  <div key={specCourse.id} className="relative group">
                    <div
                      className={`absolute -start-8 top-4 size-6 rounded-full border-2 flex items-center justify-center text-xs font-bold tabular-nums transition-colors ${
                        earnedCert
                          ? "bg-success border-success text-success-foreground"
                          : "bg-card border-border text-muted-foreground group-hover:border-primary/60 group-hover:text-primary"
                      }`}
                    >
                      {earnedCert ? (
                        <Check aria-hidden="true" className="size-3 shrink-0" />
                      ) : (
                        idx + 1
                      )}
                    </div>

                    <Surface
                      variant="low"
                      shape="2xl"
                      className={`relative p-5 border transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-primary/40 ${
                        earnedCert
                          ? "border-success/35 bg-success/5"
                          : "border-border hover:border-outline/70 hover:bg-card"
                      }`}
                    >
                      <div className="space-y-1.5 min-w-0">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground tabular-nums">
                              {`Môn ${idx + 1} / ${totalCourses}`}
                            </span>
                            {earnedCert && (
                              <Badge variant="success" size="sm">
                                {"Đã đạt chứng chỉ"}
                              </Badge>
                            )}
                          </div>
                          {earnedCert && (
                            <Link
                              href={`/verify/${earnedCert.certificateId}`}
                              className="relative z-10 inline-flex items-center gap-1 text-xs font-semibold text-success hover:underline shrink-0"
                            >
                              <Eye aria-hidden="true" className="size-3 shrink-0" />
                              <span>{"Xem chứng chỉ"}</span>
                            </Link>
                          )}
                        </div>
                        <h3 className="text-base font-bold text-foreground group-hover:text-primary transition-colors leading-snug">
                          <Link
                            href={`/courses/${specCourse.id}`}
                            className="after:absolute after:inset-0 focus-visible:outline-none"
                          >
                            {specCourse.title}
                          </Link>
                        </h3>
                        <p className="text-xs text-muted-foreground line-clamp-2 leading-relaxed">
                          {specCourse.description}
                        </p>
                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 pt-1.5 text-xs text-muted-foreground tabular-nums">
                          {specCourse.averageRating > 0 && (
                            <span className="inline-flex items-center gap-1 font-semibold text-warning-text">
                              <Star
                                aria-hidden="true"
                                className="size-3.5 fill-amber-400 text-amber-400 shrink-0"
                              />
                              {specCourse.averageRating.toFixed(1)}
                            </span>
                          )}
                          {specCourse.averageRating > 0 && <span aria-hidden="true">·</span>}
                          <span className="font-semibold text-foreground">
                            {specCourse.price > 0
                              ? `${specCourse.price.toLocaleString("vi-VN")} đ`
                              : "Miễn phí"}
                          </span>
                        </div>
                      </div>
                    </Surface>
                  </div>
                );
              })}

              {/* Capstone / Specialization Certificate Milestone */}
              <div className="relative">
                <div
                  className={`absolute -start-8 top-4 size-6 rounded-full border-2 flex items-center justify-center ${
                    earnedSpecCert
                      ? "bg-success border-success text-success-foreground"
                      : "bg-warning border-warning text-warning-foreground"
                  }`}
                >
                  <Award aria-hidden="true" className="size-3 shrink-0" />
                </div>
                <Surface
                  variant="low"
                  shape="2xl"
                  className={`p-5 border space-y-3 ${
                    earnedSpecCert
                      ? "border-success/40 bg-success/5"
                      : "border-dashed border-warning/50 bg-warning/5"
                  }`}
                >
                  <div className="flex items-start gap-3">
                    <div
                      className={`p-2.5 rounded-xl shrink-0 ${
                        earnedSpecCert
                          ? "bg-success/15 text-success"
                          : "bg-warning/15 text-warning-text"
                      }`}
                    >
                      <Award aria-hidden="true" className="size-5" />
                    </div>
                    <div className="space-y-1 flex-1">
                      <h3 className="text-sm font-bold text-foreground">
                        {earnedSpecCert
                          ? "Bạn đã đạt Chứng chỉ Chuyên ngành Chính thức!"
                          : "Đích đến: Chứng chỉ Chuyên ngành Chính thức"}
                      </h3>
                      <p className="text-xs text-muted-foreground">
                        {earnedSpecCert
                          ? `Mã xác thực: ${earnedSpecCert.certificateId} • Cấp ngày ${earnedSpecCert.issueDate}`
                          : `Hoàn thành và nhận chứng chỉ của toàn bộ ${totalCourses} khóa học thành phần để nhận Chứng chỉ Chuyên ngành do ${specialization.partnerName} cấp.`}
                      </p>
                    </div>
                  </div>

                  {isAuthenticated && totalCourses > 0 && !earnedSpecCert && (
                    <div className="space-y-1.5">
                      <Progress.Linear value={completionPercent} />
                      <div className="flex justify-between text-xs text-muted-foreground font-medium">
                        <span>{`Tiến độ đạt chứng chỉ thành phần: ${completedCount}/${totalCourses} môn`}</span>
                        <span>{`${completionPercent}%`}</span>
                      </div>
                    </div>
                  )}

                  {earnedSpecCert ? (
                    <div className="flex flex-wrap items-center gap-2.5 pt-1">
                      <Link
                        href={`/verify/${earnedSpecCert.certificateId}`}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-success text-success-foreground text-xs font-bold hover:opacity-90 transition-opacity"
                      >
                        <Eye aria-hidden="true" className="size-3.5" />
                        <span>{"Xem Chứng Chỉ Chuyên Ngành"}</span>
                      </Link>
                      <Button
                        type="button"
                        variant="outlined"
                        size="sm"
                        onClick={() => downloadPdf(earnedSpecCert.certificateId)}
                        disabled={downloadingCertId === earnedSpecCert.certificateId}
                      >
                        <FileDown aria-hidden="true" className="size-3.5 mr-1.5" />
                        <span>
                          {downloadingCertId === earnedSpecCert.certificateId
                            ? "Đang tạo PDF…"
                            : "Tải PDF"}
                        </span>
                      </Button>
                    </div>
                  ) : isEligibleForSpecCert ? (
                    <Button
                      type="button"
                      size="sm"
                      onClick={() =>
                        issueSpecCertMutation.mutate({ specializationId: specialization.id })
                      }
                      disabled={issueSpecCertMutation.isPending}
                    >
                      <Award aria-hidden="true" className="size-4 mr-1.5" />
                      <span>
                        {issueSpecCertMutation.isPending
                          ? "Đang cấp chứng chỉ…"
                          : "Nhận Chứng Chỉ Chuyên Ngành"}
                      </span>
                    </Button>
                  ) : null}
                </Surface>
              </div>
            </div>
          </div>

          {/* Right: VNPay Specialization Bundle Checkout Card */}
          <div className="lg:col-span-5 lg:sticky lg:top-24 min-w-0">
            <Surface
              variant="bright"
              shape="2xl"
              className="border border-border p-6 space-y-5 shadow-sm bg-card"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-tertiary-container text-on-tertiary-container text-xs font-semibold">
                  <Layers aria-hidden="true" className="size-3.5 shrink-0" />
                  <span>{"Gói Trọn Bộ Chuyên Ngành"}</span>
                </span>
                {(specialization.discountPercent ?? 0) > 0 && (
                  <span className="inline-flex items-center px-2.5 py-1 rounded-full bg-success/10 border border-success/25 text-success text-xs font-bold tabular-nums">
                    {`Tiết kiệm ${specialization.discountPercent}%`}
                  </span>
                )}
              </div>

              <div className="space-y-1.5 p-4 rounded-xl bg-surface-container-low border border-border/80">
                <div className="flex flex-wrap items-baseline gap-2.5 tabular-nums">
                  <span className="text-2xl md:text-3xl font-extrabold text-foreground tracking-tight">
                    {specialization.bundlePrice > 0
                      ? `${specialization.bundlePrice.toLocaleString("vi-VN")} đ`
                      : "Miễn phí"}
                  </span>
                  {(specialization.totalIndividualPrice ?? 0) >
                    (specialization.bundlePrice ?? 0) && (
                    <span className="text-sm text-muted-foreground line-through">
                      {`${specialization.totalIndividualPrice.toLocaleString("vi-VN")} đ`}
                    </span>
                  )}
                </div>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  {
                    "Thanh toán 1 lần qua VNPay — tự động trừ ưu đãi nếu bạn đã mua lẻ một số môn trước đó."
                  }
                </p>
              </div>

              <ul className="space-y-2.5 text-xs text-foreground">
                <li className="flex items-start gap-2.5">
                  <CheckCircle2
                    aria-hidden="true"
                    className="size-4 text-primary shrink-0 mt-0.5"
                  />
                  <span>{`Mở khóa toàn bộ ${totalCourses} khóa học thành phần ở chế độ Paid Mode.`}</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <CheckCircle2
                    aria-hidden="true"
                    className="size-4 text-primary shrink-0 mt-0.5"
                  />
                  <span>
                    {"Bao gồm chứng chỉ xác thực từng môn + Chứng chỉ Chuyên ngành tổng hợp."}
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <ShieldCheck aria-hidden="true" className="size-4 text-primary shrink-0 mt-0.5" />
                  <span>{"Hỗ trợ chữ ký số OpenBadges v2, mã QR xác thực và xuất PDF chuẩn."}</span>
                </li>
              </ul>

              {ownsAllSpecCourses ? (
                <div className="rounded-xl bg-success/10 border border-success/25 p-4 text-center space-y-1">
                  <div className="inline-flex items-center gap-1.5 text-success font-bold text-sm">
                    <CheckCircle2 aria-hidden="true" className="size-4 shrink-0" />
                    <span>{"Bạn đã sở hữu toàn bộ Chuyên ngành"}</span>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {"Tất cả khóa học thành phần đã được mở khóa ở chế độ Paid Mode."}
                  </p>
                </div>
              ) : (
                <Button
                  type="button"
                  size="lg"
                  className="w-full justify-center"
                  onClick={handleCheckoutSpecialization}
                  disabled={checkoutLoading}
                >
                  <CreditCard aria-hidden="true" className="size-4 me-2 shrink-0" />
                  <span>
                    {checkoutLoading
                      ? "Đang chuyển đến VNPay…"
                      : isAuthenticated
                        ? "Thanh toán Trọn Gói qua VNPay"
                        : "Đăng nhập để Đăng ký Trọn Gói"}
                  </span>
                </Button>
              )}
            </Surface>
          </div>
        </div>
      </div>
    </main>
  );
}
