"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import Link from "next/link";
import {
  Award,
  Check,
  CheckCircle2,
  Download,
  ExternalLink,
  FileDown,
  Search,
  Share2,
  X,
} from "lucide-react";
import { Input } from "@/components/ui/Input";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { useToast } from "@/components/ui/Toast";
import { shareContent } from "@/lib/share";
import { useDownloadCertificatePdf } from "@/lib/hooks/useDownloadCertificatePdf";
import { usePageAction } from "@/lib/ai_page_actions";

interface VerifiedCertPayload {
  isValid: boolean;
  statusMessage: string;
  certificate: {
    certificateId: string;
    learnerName: string;
    courseTitle: string;
    issueDate: string;
    partnerName: string;
    partnerLogoUrl: string;
    signerName?: string;
    signerTitle?: string;
    signatureImageUrl?: string;
    qrCodeUrl: string;
    openBadgesJsonLd?: string;
    isSpecialization?: boolean;
    courseId?: string;
    specializationId?: string;
    completedCourseTitles?: string[];
    isRevoked?: boolean;
    revokedReason?: string;
  } | null;
}

function parseIssueYearMonth(issueDate: string): { year?: string; month?: string } {
  const trimmed = (issueDate || "").trim();
  const dmy = trimmed.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (dmy) {
    return { month: String(Number(dmy[2])), year: dmy[3] };
  }
  const ymd = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (ymd) {
    return { year: ymd[1], month: String(Number(ymd[2])) };
  }
  return {};
}

export function VerifyDetailClient({
  certId,
  initialData,
}: {
  certId: string;
  initialData: VerifiedCertPayload;
}) {
  const router = useRouter();
  const toast = useToast();

  const [searchCertId, setSearchCertId] = useState(certId);
  const { downloadingCertId, downloadPdf } = useDownloadCertificatePdf();
  const downloadingPdf = downloadingCertId !== null;
  const [logoError, setLogoError] = useState(false);

  useEffect(() => {
    setLogoError(false);
    setSearchCertId(certId);
  }, [certId]);

  const cert = initialData.certificate;
  const isValid = initialData.isValid;
  const statusMsg = initialData.statusMessage;
  const isSpec = Boolean(cert?.isSpecialization);
  const completedCourses = cert?.completedCourseTitles ?? [];

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (searchCertId.trim()) {
      router.push(`/verify/${searchCertId.trim()}`);
    }
  };

  usePageAction({
    id: "verify-another-certificate",
    label: "Tra cứu một mã chứng chỉ khác",
    policy: "auto",
    paramsHint: "Mã chứng chỉ cần tra cứu",
    run: (value) => {
      const trimmed = (value ?? "").trim();
      if (!trimmed) return "Vui lòng cung cấp mã chứng chỉ cần tra cứu.";
      setSearchCertId(trimmed);
      router.push(`/verify/${encodeURIComponent(trimmed)}`);
      return `Đang tra cứu mã chứng chỉ ${trimmed}.`;
    },
  });

  usePageAction({
    id: "download-verified-certificate-pdf",
    label: "Tải xuống bản PDF của chứng chỉ đang xác minh",
    policy: "auto",
    enabled: Boolean(isValid && cert),
    run: () => {
      if (!cert) return "Chứng chỉ không hợp lệ để tải xuống.";
      void downloadPdf(cert.certificateId);
      return `Đang tải bản PDF cho chứng chỉ ${cert.certificateId}.`;
    },
  });

  usePageAction({
    id: "share-certificate",
    label: "Chia sẻ hoặc sao chép liên kết chứng chỉ",
    policy: "auto",
    enabled: Boolean(isValid && cert),
    run: () => {
      handleShareCertificate();
      return "Đã kích hoạt chia sẻ liên kết chứng chỉ.";
    },
  });

  usePageAction({
    id: "add-certificate-to-linkedin",
    label: "Thêm chứng chỉ này vào hồ sơ LinkedIn",
    policy: "auto",
    enabled: Boolean(isValid && cert),
    run: () => {
      handleAddToLinkedIn();
      return "Đã mở trang thêm chứng chỉ vào LinkedIn.";
    },
  });

  const handleFallbackCopy = () => {
    if (typeof window !== "undefined" && navigator.clipboard) {
      navigator.clipboard
        .writeText(window.location.href)
        .then(() => {
          toast.success("Đã sao chép liên kết chứng chỉ vào bộ nhớ tạm!");
        })
        .catch(() => {});
    }
  };

  const handleShareCertificate = () => {
    if (!cert) return;
    const programLabel = isSpec ? "chương trình chuyên ngành" : "khóa học";
    shareContent({
      title: `${isSpec ? "Chứng chỉ Chuyên ngành" : "Chứng chỉ xác thực"}: ${cert.courseTitle}`,
      text: `Chứng chỉ hoàn thành ${programLabel} "${cert.courseTitle}" cấp bởi ${cert.partnerName} cho học viên ${cert.learnerName}.`,
      url: typeof window !== "undefined" ? window.location.href : "",
      onFallbackCopy: handleFallbackCopy,
    });
  };

  const handleAddToLinkedIn = () => {
    if (!cert || typeof window === "undefined") return;
    const { year, month } = parseIssueYearMonth(cert.issueDate);
    const params = new URLSearchParams({
      startTask: "CERTIFICATION_NAME",
      name: cert.courseTitle,
      organizationName: cert.partnerName || "LMS AI Platform",
      certUrl: window.location.href,
      certId: cert.certificateId,
    });
    if (year) params.set("issueYear", year);
    if (month) params.set("issueMonth", month);
    window.open(
      `https://www.linkedin.com/profile/add?${params.toString()}`,
      "_blank",
      "noopener,noreferrer",
    );
  };

  const handleDownloadBadge = () => {
    if (!cert?.openBadgesJsonLd) return;
    const blob = new Blob([cert.openBadgesJsonLd], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `openbadge-${certId}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDownloadPdf = async () => {
    if (!cert) return;
    await downloadPdf(cert.certificateId);
  };

  return (
    <main className="max-w-4xl mx-auto px-4 py-10 w-full flex-1">
      {/* Interactive Search Bar */}
      <div className="bg-card border border-border rounded-3xl p-6 mb-8 shadow-sm">
        <h1 className="text-xl font-extrabold text-foreground mb-2 text-balance">
          {"Xác minh & Tra cứu Chứng chỉ"}
        </h1>
        <p className="text-xs text-muted-foreground mb-4">
          {
            "Nhập Mã chứng chỉ (Certificate ID) để tra cứu tính hợp lệ và chi tiết bằng cấp trực tuyến."
          }
        </p>

        <form onSubmit={handleSearchSubmit} className="flex flex-col sm:flex-row items-end gap-3">
          <div className="flex-1 w-full">
            <Input
              type="search"
              inputMode="search"
              enterKeyHint="search"
              aria-label="Nhập mã chứng chỉ"
              value={searchCertId}
              onChange={(e) => setSearchCertId(e.target.value)}
              placeholder={"Nhập mã chứng chỉ (ví dụ: CERT-DEMO12345)…"}
              spellCheck={false}
              autoComplete="off"
              className="font-mono"
            />
          </div>
          <Button type="submit" size="md">
            <Search aria-hidden="true" className="size-4 mr-1.5" />
            <span>{"Tra cứu Chứng chỉ"}</span>
          </Button>
        </form>
      </div>

      {isValid && cert ? (
        <div className="space-y-8">
          {/* Status Verification Badge */}
          <div className="bg-success/10 border border-success/20 rounded-2xl p-4 flex items-center gap-3 text-success">
            <div className="size-8 rounded-full bg-success text-success-foreground flex items-center justify-center font-bold shrink-0">
              <Check aria-hidden="true" className="size-5" />
            </div>
            <div>
              <div className="font-bold text-sm">{"Chứng chỉ Xác minh Chính thức"}</div>
              <p className="text-xs opacity-90">
                {
                  "Chứng chỉ này hoàn toàn hợp lệ và được lưu trữ trên hệ thống cơ sở dữ liệu LMS AI Platform."
                }{" "}
                (#{cert.certificateId})
              </p>
            </div>
          </div>

          {/* Certificate Presentation Document */}
          <div
            className={`bg-card border-8 rounded-3xl p-5 sm:p-12 shadow-2xl relative overflow-hidden ${
              isSpec ? "border-warning/40" : "border-border"
            }`}
          >
            <div className="absolute -right-16 -bottom-16 size-64 bg-primary/5 rounded-full blur-3xl pointer-events-none" />

            {/* Top Partner Branding */}
            <div className="flex items-center justify-between gap-3 border-b border-border pb-6 sm:pb-8 mb-6 sm:mb-8">
              <div className="min-w-0 flex-1">
                <Badge
                  variant={isSpec ? "warning" : "primary"}
                  className="font-mono uppercase tracking-wider sm:tracking-widest mb-1 max-w-full whitespace-normal text-left inline-flex items-center gap-1.5"
                >
                  {isSpec && <Award aria-hidden="true" className="size-3.5 shrink-0" />}
                  <span>
                    {isSpec ? "CHỨNG CHỈ CHUYÊN NGÀNH CHÍNH THỨC" : "CHỨNG CHỈ HOÀN THÀNH KHÓA HỌC"}
                  </span>
                </Badge>
                <h2 className="text-xl sm:text-2xl font-black text-foreground tracking-tight mt-1 break-words">
                  {cert.partnerName}
                </h2>
              </div>
              {cert.partnerLogoUrl && !logoError ? (
                <Image
                  src={cert.partnerLogoUrl}
                  alt={cert.partnerName}
                  width={140}
                  height={48}
                  unoptimized
                  onError={() => setLogoError(true)}
                  className="h-12 w-auto object-contain"
                />
              ) : (
                <div className="size-12 rounded-xl bg-primary/10 border border-primary/20 flex items-center justify-center font-extrabold text-lg text-primary shrink-0">
                  {cert.partnerName.substring(0, 2).toUpperCase()}
                </div>
              )}
            </div>

            {/* Recipient & Course Detail */}
            <div className="space-y-6 text-center sm:text-left">
              <div>
                <span className="text-xs text-muted-foreground uppercase font-semibold tracking-wider block mb-1">
                  {"Học viên nhận chứng chỉ"}
                </span>
                <h3 className="text-3xl font-extrabold text-primary tracking-tight">
                  {cert.learnerName}
                </h3>
              </div>

              <div>
                <span className="text-xs text-muted-foreground uppercase font-semibold tracking-wider block mb-1">
                  {isSpec ? "Chương trình chuyên ngành hoàn thành" : "Khóa học hoàn thành"}
                </span>
                <h4 className="text-xl font-bold text-foreground leading-snug">
                  {cert.courseTitle}
                </h4>
                {isSpec && cert.specializationId && (
                  <Link
                    href={`/specializations/${cert.specializationId}`}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline mt-1.5"
                  >
                    <span>{"Xem chương trình chuyên ngành"}</span>
                    <ExternalLink aria-hidden="true" className="size-3.5" />
                  </Link>
                )}
              </div>

              {isSpec && completedCourses.length > 0 && (
                <div className="bg-muted/60 border border-border rounded-2xl p-4 sm:p-5 text-left">
                  <div className="text-xs font-bold uppercase tracking-wider text-muted-foreground mb-3">
                    {`Bao gồm ${completedCourses.length} khóa học thành phần đã hoàn thành`}
                  </div>
                  <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {completedCourses.map((title, idx) => (
                      <li
                        key={`${idx}-${title}`}
                        className="flex items-start gap-2 text-xs font-medium text-foreground"
                      >
                        <CheckCircle2
                          aria-hidden="true"
                          className="size-4 text-success shrink-0 mt-0.5"
                        />
                        <span>{title}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-4 border-t border-border text-xs">
                <div>
                  <span className="text-muted-foreground block font-medium">{"Ngày cấp"}:</span>
                  <span className="font-bold text-foreground font-mono">{cert.issueDate}</span>
                </div>
                <div>
                  <span className="text-muted-foreground block font-medium">{"Mã xác thực"}:</span>
                  <span className="font-bold text-primary font-mono">{cert.certificateId}</span>
                </div>
              </div>

              {/* Official Signer & Handwritten Signature Section */}
              {(cert.signerName || cert.signatureImageUrl) && (
                <div className="pt-6 border-t border-border flex items-center justify-between">
                  <div>
                    <span className="text-xs text-muted-foreground uppercase tracking-wider font-semibold block mb-0.5">
                      {"Xác nhận bảo chứng bởi"}
                    </span>
                    <p className="text-xs font-bold text-foreground">{cert.partnerName}</p>
                  </div>

                  <div className="text-right">
                    {cert.signatureImageUrl ? (
                      <Image
                        src={cert.signatureImageUrl}
                        alt={cert.signerName || "Chữ ký người bảo chứng"}
                        width={140}
                        height={48}
                        unoptimized
                        className="h-12 w-auto object-contain ml-auto mb-1 dark:invert"
                      />
                    ) : (
                      <div className="h-10 border-b border-border w-32 ml-auto mb-1 font-serif italic text-sm text-muted-foreground flex items-end justify-end">
                        {cert.signerName}
                      </div>
                    )}
                    <p className="text-sm font-extrabold text-foreground">{cert.signerName}</p>
                    {cert.signerTitle && (
                      <p className="text-xs text-muted-foreground font-medium">
                        {cert.signerTitle}
                      </p>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Bottom Verification Seal & QR Code */}
            <div className="mt-10 pt-8 border-t border-border flex flex-col sm:flex-row items-center justify-between gap-6">
              <div className="flex items-center gap-4">
                {cert.qrCodeUrl && (
                  <Image
                    src={cert.qrCodeUrl}
                    alt="Certificate Verification QR Code"
                    width={80}
                    height={80}
                    unoptimized
                    className="size-20 rounded-xl border p-1 bg-white"
                  />
                )}
                <div className="text-left text-xs text-muted-foreground space-y-1">
                  <p className="font-semibold text-foreground">
                    {"Được xác thực bởi LMS AI Platform"}
                  </p>
                  <p className="text-xs">{"Quét mã QR để kiểm tra tính toàn vẹn của chữ ký số."}</p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <Button type="button" variant="outlined" size="sm" onClick={handleAddToLinkedIn}>
                  <ExternalLink aria-hidden="true" className="size-4 mr-1.5" />
                  <span>{"Thêm vào LinkedIn"}</span>
                </Button>
                <Button type="button" variant="outlined" size="sm" onClick={handleShareCertificate}>
                  <Share2 aria-hidden="true" className="size-4 mr-1.5" />
                  <span>{"Chia sẻ Chứng chỉ"}</span>
                </Button>
                {Boolean(cert.openBadgesJsonLd?.trim()) && (
                  <Button type="button" variant="outlined" size="sm" onClick={handleDownloadBadge}>
                    <Download aria-hidden="true" className="size-4 mr-1.5" />
                    <span>{"Tải huy hiệu (JSON)"}</span>
                  </Button>
                )}
                <Button
                  type="button"
                  size="sm"
                  onClick={handleDownloadPdf}
                  disabled={downloadingPdf}
                >
                  <FileDown aria-hidden="true" className="size-4 mr-1.5" />
                  <span>{downloadingPdf ? "Đang tạo PDF…" : "Tải chứng chỉ (PDF)"}</span>
                </Button>
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div className="bg-destructive/10 border border-destructive/20 rounded-3xl p-8 text-center space-y-4">
          <div className="size-12 rounded-full bg-destructive text-destructive-foreground flex items-center justify-center font-bold text-xl mx-auto">
            <X aria-hidden="true" className="size-6" />
          </div>
          <h2 className="text-xl font-bold text-destructive">{"Không thể Xác minh Chứng chỉ"}</h2>
          <p className="text-sm text-muted-foreground max-w-md mx-auto">
            {statusMsg || `${"Không tìm thấy chứng chỉ với mã đã nhập"} #${certId}`}
          </p>
          {cert?.revokedReason && (
            <p className="text-xs text-destructive font-medium max-w-md mx-auto">
              {`Lý do thu hồi: ${cert.revokedReason}`}
            </p>
          )}
          <Link
            href="/verify"
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-card border border-border text-sm font-semibold text-foreground hover:bg-muted transition-colors"
          >
            {"Quay lại Cổng tra cứu"}
          </Link>
        </div>
      )}
    </main>
  );
}
