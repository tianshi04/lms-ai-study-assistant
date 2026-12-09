"use client";

import { useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { Award, BookOpen, ArrowRight } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { Surface } from "@/components/ui/Surface";
import type { Specialization } from "@/gen/catalog/v1/catalog_pb";

interface SpecializationCardProps {
  specialization: Specialization;
}

export function SpecializationCard({ specialization }: SpecializationCardProps) {
  const [logoError, setLogoError] = useState(false);
  const courseCount = specialization.courses?.length ?? 0;
  const hasDiscount = (specialization.discountPercent ?? 0) > 0;
  const bundlePrice = specialization.bundlePrice ?? 0;
  const totalIndividualPrice = specialization.totalIndividualPrice ?? 0;

  return (
    <Link
      href={`/specializations/${specialization.id}`}
      className="group block h-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-3xl"
    >
      <Surface
        variant="bright"
        shape="3xl"
        className="h-full border border-border group-hover:border-primary/40 transition-all shadow-sm group-hover:shadow-md p-6 flex flex-col justify-between relative overflow-hidden bg-card"
      >
        <div className="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-primary via-warning to-primary" />

        <div className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <Badge variant="warning" className="inline-flex items-center gap-1 font-bold">
              <Award aria-hidden="true" className="w-3.5 h-3.5" />
              <span>{"Chuyên ngành"}</span>
            </Badge>
            {hasDiscount && (
              <Badge variant="destructive" className="font-extrabold">
                {`Tiết kiệm ${specialization.discountPercent}%`}
              </Badge>
            )}
          </div>

          <div className="flex items-center gap-2.5 min-w-0">
            {specialization.partnerLogoUrl && !logoError ? (
              <Image
                src={specialization.partnerLogoUrl}
                alt={specialization.partnerName || "Đối tác"}
                width={28}
                height={28}
                unoptimized
                onError={() => setLogoError(true)}
                className="w-7 h-7 rounded-lg object-contain bg-muted p-0.5 border border-border shrink-0"
              />
            ) : (
              <div className="w-7 h-7 rounded-lg bg-primary/10 text-primary font-bold text-xs flex items-center justify-center shrink-0">
                {(specialization.partnerName || "SP").slice(0, 2).toUpperCase()}
              </div>
            )}
            <span className="text-xs font-semibold text-muted-foreground truncate">
              {specialization.partnerName || "LMS AI Platform"}
            </span>
          </div>

          <div>
            <h3 className="text-lg font-extrabold text-foreground group-hover:text-primary transition-colors line-clamp-2 leading-snug">
              {specialization.title}
            </h3>
            {specialization.description && (
              <p className="text-xs text-muted-foreground line-clamp-2 mt-1.5 leading-relaxed">
                {specialization.description}
              </p>
            )}
          </div>
        </div>

        <div className="pt-5 mt-5 border-t border-border flex items-end justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
              <BookOpen aria-hidden="true" className="w-3.5 h-3.5 text-primary" />
              <span>{`${courseCount} khóa học chuyên sâu`}</span>
            </div>
            <div className="flex items-baseline gap-2">
              <span className="text-base font-black text-foreground">
                {bundlePrice > 0 ? `${bundlePrice.toLocaleString("vi-VN")} đ` : "Miễn phí"}
              </span>
              {hasDiscount && totalIndividualPrice > bundlePrice && (
                <span className="text-xs text-muted-foreground line-through">
                  {`${totalIndividualPrice.toLocaleString("vi-VN")} đ`}
                </span>
              )}
            </div>
          </div>

          <span className="inline-flex items-center gap-1 text-xs font-bold text-primary group-hover:translate-x-0.5 transition-transform shrink-0">
            <span>{"Xem lộ trình"}</span>
            <ArrowRight aria-hidden="true" className="w-3.5 h-3.5" />
          </span>
        </div>
      </Surface>
    </Link>
  );
}
