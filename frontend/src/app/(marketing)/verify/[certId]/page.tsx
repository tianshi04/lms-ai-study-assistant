import { Suspense } from "react";
import type { Metadata } from "next";
import { cacheLife, cacheTag } from "next/cache";
import { getPublicRpcServerClient } from "@/lib/server_connect_client";
import { CertificateService, CertificateType } from "@/gen/certificate/v1/certificate_pb";
import { VerifyDetailClient } from "./VerifyDetailClient";

async function getVerifiedCertificate(certId: string) {
  "use cache";
  cacheTag(`cert-${certId}`);

  try {
    const client = getPublicRpcServerClient(CertificateService);
    const res = await client.verifyCertificatePublic({ certificateId: certId });
    cacheLife("minutes");
    return {
      isValid: res.isValid,
      statusMessage: res.statusMessage || "",
      certificate: res.certificate
        ? {
            certificateId: res.certificate.certificateId,
            learnerName: res.certificate.learnerName,
            courseTitle: res.certificate.courseTitle,
            issueDate: res.certificate.issueDate,
            partnerName: res.certificate.partnerName,
            partnerLogoUrl: res.certificate.partnerLogoUrl,
            signerName: res.certificate.signerName,
            signerTitle: res.certificate.signerTitle,
            signatureImageUrl: res.certificate.signatureImageUrl,
            qrCodeUrl: res.certificate.qrCodeUrl,
            openBadgesJsonLd: res.certificate.openBadgesJsonLd,
            isSpecialization:
              res.certificate.certificateType === CertificateType.SPECIALIZATION ||
              Boolean(res.certificate.specializationId),
            courseId: res.certificate.courseId || "",
            specializationId: res.certificate.specializationId || "",
            completedCourseTitles: [...(res.certificate.completedCourseTitles || [])],
            isRevoked: Boolean(res.certificate.isRevoked),
            revokedReason: res.certificate.revokedReason || "",
          }
        : null,
    };
  } catch (err) {
    cacheLife({ stale: 5, revalidate: 5, expire: 10 });
    console.error("Failed to verify certificate public:", certId, err);
    return {
      isValid: false,
      statusMessage: "Không thể kết nối đến hệ thống xác minh chứng chỉ.",
      certificate: null,
    };
  }
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ certId: string }>;
}): Promise<Metadata> {
  const { certId } = await params;
  return {
    title: `Xác minh Chứng chỉ #${certId}`,
    description: `Tra cứu tính hợp lệ và chữ ký số bảo chứng cho chứng chỉ #${certId}.`,
  };
}

async function VerifyContent({ paramsPromise }: { paramsPromise: Promise<{ certId: string }> }) {
  const { certId } = await paramsPromise;
  const initialData = await getVerifiedCertificate(certId);

  return <VerifyDetailClient certId={certId} initialData={initialData} />;
}

export default function VerifyPage({ params }: { params: Promise<{ certId: string }> }) {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-background flex items-center justify-center text-muted-foreground animate-pulse">
          Đang tra cứu chứng chỉ…
        </div>
      }
    >
      <VerifyContent paramsPromise={params} />
    </Suspense>
  );
}
