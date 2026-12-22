"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import { Building2 } from "lucide-react";
import { Chip } from "@/components/ui/Chip";

interface PartnerLogoProps {
  logoUrl?: string;
  partnerName?: string;
}

export function PartnerLogo({ logoUrl, partnerName }: PartnerLogoProps) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const imgError = Boolean(logoUrl && failedUrl === logoUrl);

  // Catch images that already failed during SSR before client hydration attaches onError
  useEffect(() => {
    if (!logoUrl || imgError) return;
    const img = imgRef.current;
    if (img && img.complete && img.naturalWidth === 0) {
      setFailedUrl(logoUrl);
    }
  }, [logoUrl, imgError]);

  if (!imgError && logoUrl) {
    return (
      <Image
        ref={imgRef}
        src={logoUrl}
        alt={partnerName || "Partner"}
        width={140}
        height={24}
        onError={() => setFailedUrl(logoUrl)}
        className="h-6 max-w-full w-auto object-contain object-left rtl:object-right dark:brightness-200 dark:contrast-200 transition-opacity"
        unoptimized
      />
    );
  }

  return (
    <Chip
      variant="assist"
      className="h-7 max-w-full min-w-0 text-xs font-semibold bg-secondary text-muted-foreground border-border hover:bg-secondary pointer-events-none cursor-default shadow-none"
      leadingIcon={
        <Building2 className="size-3.5 text-muted-foreground shrink-0" aria-hidden="true" />
      }
    >
      <span className="truncate">{partnerName || "Tổ chức LMS AI"}</span>
    </Chip>
  );
}
