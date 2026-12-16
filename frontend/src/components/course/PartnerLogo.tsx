"use client";

import { useState } from "react";
import Image from "next/image";
import { Building2 } from "lucide-react";
import { Chip } from "@/components/ui/Chip";

interface PartnerLogoProps {
  logoUrl?: string;
  partnerName?: string;
}

export function PartnerLogo({ logoUrl, partnerName }: PartnerLogoProps) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const imgError = Boolean(logoUrl && failedUrl === logoUrl);

  if (!imgError && logoUrl) {
    return (
      <Image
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
      className="h-7 max-w-full min-w-0 text-xs sm:text-xs font-bold bg-primary-container text-on-primary-container border-primary/20 hover:bg-primary-container pointer-events-none cursor-default shadow-xs"
      leadingIcon={<Building2 className="size-3.5 text-primary shrink-0" aria-hidden="true" />}
    >
      <span className="truncate">{partnerName || "Đối tác LMS AI"}</span>
    </Chip>
  );
}
