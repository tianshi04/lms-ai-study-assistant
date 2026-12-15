"use client";

import Link from "next/link";
import { BookOpen, Layers } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { Card } from "@/components/ui/Card";
import { PartnerLogo } from "./PartnerLogo";
import type { Specialization } from "@/gen/catalog/v1/catalog_pb";

interface SpecializationCardProps {
  specialization: Specialization;
}

export function SpecializationCard({ specialization }: SpecializationCardProps) {
  const courseCount = specialization.courses?.length ?? 0;
  const hasDiscount = (specialization.discountPercent ?? 0) > 0;
  const bundlePrice = specialization.bundlePrice ?? 0;
  const totalIndividualPrice = specialization.totalIndividualPrice ?? 0;

  return (
    <Card
      variant="outlined"
      interactive
      className="group relative hover:z-10 hover:border-primary/40 rounded-2xl p-6 flex flex-col justify-between h-full has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-primary/50 has-[:focus-visible]:ring-offset-2 has-[:focus-visible]:ring-offset-background"
    >
      <div className="space-y-3.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0 flex-1 h-7">
            <PartnerLogo
              logoUrl={specialization.partnerLogoUrl}
              partnerName={specialization.partnerName || "LMS AI Platform"}
            />
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <Badge variant="tertiary" size="sm" className="gap-1">
              <Layers aria-hidden="true" className="size-3 shrink-0" />
              <span>Chuyên ngành</span>
            </Badge>
            {hasDiscount && (
              <Badge variant="success" size="sm">
                {`-${specialization.discountPercent}%`}
              </Badge>
            )}
          </div>
        </div>

        <div>
          <Link
            href={`/specializations/${specialization.id}`}
            className="block focus-visible:outline-none after:absolute after:inset-0 after:content-['']"
          >
            <h3 className="text-lg font-bold text-on-surface group-hover:text-primary transition-colors line-clamp-2 leading-snug">
              {specialization.title}
            </h3>
          </Link>
          {specialization.description && (
            <p className="text-sm text-on-surface-variant line-clamp-2 mt-2 leading-relaxed">
              {specialization.description}
            </p>
          )}
        </div>
      </div>

      <div className="pt-4 mt-5 border-t border-outline-variant/80 flex items-baseline justify-between gap-3">
        <div className="flex items-center gap-1.5 text-xs font-medium text-on-surface-variant shrink-0">
          <BookOpen aria-hidden="true" className="size-3.5 text-on-surface-variant shrink-0" />
          <span className="tabular-nums">{`Chuỗi ${courseCount} khóa học`}</span>
        </div>

        <div className="flex items-baseline gap-2 min-w-0">
          {hasDiscount && totalIndividualPrice > bundlePrice && (
            <span className="text-xs text-muted-foreground line-through tabular-nums">
              {`${totalIndividualPrice.toLocaleString("vi-VN")} đ`}
            </span>
          )}
          <span className="text-base font-bold text-foreground tabular-nums">
            {bundlePrice > 0 ? `${bundlePrice.toLocaleString("vi-VN")} đ` : "Miễn phí"}
          </span>
        </div>
      </div>
    </Card>
  );
}
