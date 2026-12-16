"use client";

import React, { useState } from "react";
import { Star, ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Avatar } from "@/components/ui/Avatar";
import { Skeleton } from "@/components/ui/Skeleton";
import { InstructorReviewsModal } from "./InstructorReviewsModal";
import type { OverviewReview } from "../types";

interface InstructorRecentReviewsCardProps {
  reviews: OverviewReview[];
  avgRating: string | number;
  loading?: boolean;
}

export function InstructorRecentReviewsCard({
  reviews,
  avgRating,
  loading = false,
}: InstructorRecentReviewsCardProps) {
  const [isModalOpen, setIsModalOpen] = useState(false);

  // Chỉ hiển thị tối đa 3 đánh giá tiêu biểu trên widget để giữ layout cân đối
  const displayReviews = reviews.slice(0, 3);
  const calculatedAvg =
    reviews.length > 0
      ? reviews.reduce((sum, r) => sum + r.rating, 0) / reviews.length
      : (() => {
          const parsed = typeof avgRating === "number" ? avgRating : Number.parseFloat(avgRating);
          return Number.isFinite(parsed) ? parsed : 0;
        })();

  return (
    <>
      <section className="rounded-2xl bg-card border border-border/80 overflow-hidden">
        {/* Header */}
        <div className="px-4 py-3.5 border-b border-border/70 flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-foreground">Phản hồi học viên</h3>
          {loading ? (
            <Skeleton className="h-4 w-14 shrink-0" aria-hidden="true" />
          ) : (
            <div
              className="text-xs tabular-nums font-semibold text-foreground flex items-center gap-1 shrink-0 animate-fade-in"
              title="Điểm đánh giá trung bình"
            >
              <Star className="size-3.5 fill-amber-400 text-amber-400" aria-hidden="true" />
              <span>{calculatedAvg.toFixed(1)}</span>
              <span className="text-muted-foreground font-normal">({reviews.length})</span>
            </div>
          )}
        </div>

        {/* Danh sách tối đa 3 đánh giá phẳng (không lồng card) */}
        {loading ? (
          <div className="divide-y divide-border/70">
            {[0, 1].map((idx) => (
              <div key={idx} className="px-4 py-3.5 space-y-2">
                <div className="flex items-center gap-2.5">
                  <Skeleton shape="full" className="size-8 shrink-0" aria-hidden="true" />
                  <div className="flex-1 space-y-1.5">
                    <Skeleton className="h-3.5 w-28" aria-hidden="true" />
                    <Skeleton className="h-3 w-40" aria-hidden="true" />
                  </div>
                </div>
                <Skeleton className="h-3 w-full" aria-hidden="true" />
                <Skeleton className="h-3 w-3/4" aria-hidden="true" />
              </div>
            ))}
          </div>
        ) : reviews.length === 0 ? (
          <div className="px-4 py-6 text-center space-y-1">
            <p className="text-xs font-medium text-foreground">Chưa có đánh giá mới</p>
            <p className="text-xs text-muted-foreground">
              Đánh giá từ học viên sau khi hoàn thành khóa học sẽ hiển thị tại đây.
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-border/70">
            {displayReviews.map((rev) => (
              <li key={rev.id} className="px-4 py-3.5 space-y-1.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Avatar name={rev.userName} src={rev.avatarUrl} size="sm" />
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-foreground leading-tight truncate">
                        {rev.userName}
                      </p>
                      <p className="text-xs text-muted-foreground truncate mt-0.5">
                        {rev.courseTitle}
                      </p>
                    </div>
                  </div>

                  <span className="text-xs tabular-nums font-semibold text-foreground flex items-center gap-0.5 shrink-0">
                    <Star className="size-3 fill-amber-400 text-amber-400" aria-hidden="true" />
                    {rev.rating.toFixed(1)}
                  </span>
                </div>

                <p className="text-xs text-muted-foreground leading-relaxed line-clamp-2">
                  &ldquo;{rev.comment}&rdquo;
                </p>

                <p className="text-xs text-muted-foreground/80 tabular-nums">{rev.timeAgo}</p>
              </li>
            ))}
          </ul>
        )}

        {/* Footer Xem tất cả đánh giá */}
        {!loading && reviews.length > 0 && (
          <div className="px-3 py-2 border-t border-border/70 bg-surface-container-low/40">
            <Button
              type="button"
              variant="text"
              size="sm"
              onClick={() => setIsModalOpen(true)}
              className="w-full justify-center gap-1.5 h-8"
            >
              <span>
                {reviews.length > 3
                  ? `Xem tất cả ${reviews.length} đánh giá`
                  : "Xem tất cả đánh giá"}
              </span>
              <ArrowRight className="size-3.5" aria-hidden="true" />
            </Button>
          </div>
        )}
      </section>

      {/* Modal chi tiết đánh giá */}
      <InstructorReviewsModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        reviews={reviews}
        avgRating={avgRating}
      />
    </>
  );
}
