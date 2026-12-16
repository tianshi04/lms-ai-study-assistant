"use client";

import React, { useState, useMemo } from "react";
import { Star, Search, MessageSquareQuote, X } from "lucide-react";
import { Dialog } from "@/components/ui/Dialog";
import { Button } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { IconButton } from "@/components/ui/IconButton";
import { Badge } from "@/components/ui/Badge";
import { Avatar } from "@/components/ui/Avatar";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { RatingStars } from "@/components/ui/RatingStars";
import { EmptyState } from "@/components/ui/EmptyState";
import { cn } from "@/lib/utils";
import type { OverviewReview } from "../types";

interface InstructorReviewsModalProps {
  isOpen: boolean;
  onClose: () => void;
  reviews: OverviewReview[];
  avgRating: string | number;
  initialReviewId?: string | null;
}

export function InstructorReviewsModal({
  isOpen,
  onClose,
  reviews,
  avgRating,
  initialReviewId,
}: InstructorReviewsModalProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const [ratingFilter, setRatingFilter] = useState<number | "ALL">("ALL");
  const [courseFilter, setCourseFilter] = useState<string>("ALL");

  // Danh sách các khóa học duy nhất để làm bộ lọc
  const coursesList = useMemo(() => {
    const set = new Set<string>();
    reviews.forEach((r) => {
      if (r.courseTitle) set.add(r.courseTitle);
    });
    return Array.from(set);
  }, [reviews]);

  // Thống kê phân bố đánh giá
  const stats = useMemo(() => {
    const total = reviews.length;
    const count5 = reviews.filter((r) => Math.round(r.rating) === 5).length;
    const count4 = reviews.filter((r) => Math.round(r.rating) === 4).length;
    const count3Below = reviews.filter((r) => Math.round(r.rating) <= 3).length;
    return { total, count5, count4, count3Below };
  }, [reviews]);

  const effectiveCourseFilter =
    courseFilter !== "ALL" && coursesList.includes(courseFilter) ? courseFilter : "ALL";

  // Lọc đánh giá
  const filteredReviews = useMemo(() => {
    return reviews.filter((r) => {
      // Lọc theo rating
      if (ratingFilter !== "ALL") {
        if (ratingFilter === 3) {
          if (Math.round(r.rating) > 3) return false;
        } else if (Math.round(r.rating) !== ratingFilter) {
          return false;
        }
      }

      // Lọc theo khóa học
      if (effectiveCourseFilter !== "ALL" && r.courseTitle !== effectiveCourseFilter) {
        return false;
      }

      // Lọc theo từ khóa tìm kiếm
      if (searchQuery.trim()) {
        const query = searchQuery.toLowerCase();
        const matchName = r.userName.toLowerCase().includes(query);
        const matchComment = r.comment.toLowerCase().includes(query);
        const matchCourse = r.courseTitle.toLowerCase().includes(query);
        if (!matchName && !matchComment && !matchCourse) return false;
      }

      return true;
    });
  }, [reviews, ratingFilter, effectiveCourseFilter, searchQuery]);

  // Tính điểm trung bình trực tiếp từ danh sách đánh giá thực tế
  const calculatedAvg = useMemo(() => {
    if (reviews.length === 0) {
      const parsed = typeof avgRating === "number" ? avgRating : Number.parseFloat(avgRating);
      return Number.isFinite(parsed) ? parsed : 0;
    }
    const sum = reviews.reduce((acc, r) => acc + r.rating, 0);
    return sum / reviews.length;
  }, [reviews, avgRating]);

  const hasActiveFilters =
    searchQuery.trim().length > 0 || ratingFilter !== "ALL" || effectiveCourseFilter !== "ALL";

  const handleResetFilters = () => {
    setSearchQuery("");
    setRatingFilter("ALL");
    setCourseFilter("ALL");
  };

  const handleClose = () => {
    handleResetFilters();
    onClose();
  };

  return (
    <Dialog.Root open={isOpen} onOpenChange={(open) => !open && handleClose()}>
      <Dialog.Content size="xl" className="max-h-[85vh] gap-0">
        {/* Header Modal */}
        <div className="flex items-center gap-3 pr-10 pb-1 shrink-0">
          <div className="size-9 rounded-lg bg-primary/10 text-primary flex items-center justify-center shrink-0">
            <MessageSquareQuote
              className="size-4.5"
              strokeWidth={2}
              absoluteStrokeWidth
              aria-hidden="true"
            />
          </div>
          <Dialog.Title>Tất Cả Phản Hồi &amp; Đánh Giá Của Học Viên</Dialog.Title>
        </div>

        {/* Tổng quan & Thống kê điểm số (outer 24px = inner 12px + 12px padding) */}
        <div className="p-3 bg-surface-container-low rounded-2xl surface-pane my-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3.5 pl-1">
            <span className="text-2xl sm:text-3xl font-extrabold text-foreground font-mono tabular-nums leading-none">
              {calculatedAvg.toFixed(1)}
            </span>
            <div className="h-8 w-px bg-outline-variant/60 shrink-0" aria-hidden="true" />
            <div>
              <RatingStars rating={calculatedAvg} size="sm" />
              <p className="text-xs text-muted-foreground mt-0.5">Điểm đánh giá trung bình</p>
            </div>
          </div>

          <div className="flex items-center gap-2 text-xs self-end sm:self-center">
            <span className="px-3 py-1.5 rounded-lg bg-surface-container-lowest surface-pane text-foreground font-semibold text-xs inline-flex items-center gap-1.5 tabular-nums">
              <span className="font-mono font-bold">{stats.total}</span>
              <span className="text-muted-foreground font-medium">lượt đánh giá</span>
            </span>
          </div>
        </div>

        {/* Thanh tìm kiếm và bộ lọc */}
        <div className="space-y-3 pb-3 shrink-0">
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
            <div className="flex-1 min-w-0">
              <Input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Tìm kiếm nội dung nhận xét, tên học viên, môn học..."
                className="h-10"
                startAdornment={
                  <Search
                    className="size-4"
                    strokeWidth={1.5}
                    absoluteStrokeWidth
                    aria-hidden="true"
                  />
                }
                endAdornment={
                  searchQuery ? (
                    <IconButton
                      variant="standard"
                      size="xs"
                      onClick={() => setSearchQuery("")}
                      aria-label="Xóa tìm kiếm"
                    >
                      <X strokeWidth={2} absoluteStrokeWidth aria-hidden="true" />
                    </IconButton>
                  ) : undefined
                }
              />
            </div>

            {coursesList.length > 1 && (
              <Select.Root
                value={effectiveCourseFilter}
                onValueChange={(val) => setCourseFilter(val ?? "ALL")}
              >
                <Select.Trigger
                  aria-label="Lọc theo khóa học"
                  className="h-10 w-full sm:w-60 shrink-0"
                >
                  <Select.Value>
                    {effectiveCourseFilter === "ALL" ? "Tất cả khóa học" : effectiveCourseFilter}
                  </Select.Value>
                </Select.Trigger>
                <Select.Content>
                  <Select.Item value="ALL">Tất cả khóa học</Select.Item>
                  {coursesList.map((course) => (
                    <Select.Item key={course} value={course}>
                      {course}
                    </Select.Item>
                  ))}
                </Select.Content>
              </Select.Root>
            )}
          </div>

          {/* Rating filters */}
          <div className="flex items-center gap-1.5 flex-wrap text-xs">
            <span className="text-xs font-semibold text-muted-foreground shrink-0 uppercase tracking-wider mr-1">
              Xếp hạng:
            </span>
            <Chip
              variant="filter"
              selected={ratingFilter === "ALL"}
              onClick={() => setRatingFilter("ALL")}
            >
              <span className="tabular-nums">Tất cả ({stats.total})</span>
            </Chip>
            {stats.count5 > 0 && (
              <Chip
                variant="filter"
                selected={ratingFilter === 5}
                onClick={() => setRatingFilter(5)}
                leadingIcon={
                  <Star
                    className="size-3.5 fill-none"
                    strokeWidth={1.75}
                    absoluteStrokeWidth
                    aria-hidden="true"
                  />
                }
              >
                <span className="tabular-nums">5 sao ({stats.count5})</span>
              </Chip>
            )}
            {stats.count4 > 0 && (
              <Chip
                variant="filter"
                selected={ratingFilter === 4}
                onClick={() => setRatingFilter(4)}
                leadingIcon={
                  <Star
                    className="size-3.5 fill-none"
                    strokeWidth={1.75}
                    absoluteStrokeWidth
                    aria-hidden="true"
                  />
                }
              >
                <span className="tabular-nums">4 sao ({stats.count4})</span>
              </Chip>
            )}
            {stats.count3Below > 0 && (
              <Chip
                variant="filter"
                selected={ratingFilter === 3}
                onClick={() => setRatingFilter(3)}
              >
                <span className="tabular-nums">≤ 3 sao ({stats.count3Below})</span>
              </Chip>
            )}
          </div>
        </div>

        {/* Danh sách các đánh giá (Scrollable, contained) */}
        <div className="flex-1 overflow-y-auto overscroll-contain space-y-3 px-0.5 py-1 min-h-60">
          {filteredReviews.length === 0 ? (
            <EmptyState
              variant="standalone"
              size="sm"
              icon={
                <MessageSquareQuote
                  className="size-6"
                  strokeWidth={1.75}
                  absoluteStrokeWidth
                  aria-hidden="true"
                />
              }
              title="Không tìm thấy đánh giá nào"
              description="Không có phản hồi nào phù hợp với bộ lọc hiện tại. Vui lòng thử chọn lại tiêu chí tìm kiếm hoặc xếp hạng."
              action={
                hasActiveFilters ? (
                  <Button variant="outlined" size="xs" onClick={handleResetFilters}>
                    Đặt lại bộ lọc
                  </Button>
                ) : undefined
              }
            />
          ) : (
            filteredReviews.map((rev) => {
              const isHighlighted = initialReviewId === rev.id;
              return (
                <article
                  key={rev.id}
                  className={cn(
                    "p-4 rounded-2xl transition-[box-shadow,background-color] duration-[var(--duration-fast)] ease-out space-y-3",
                    isHighlighted
                      ? "border border-primary/60 bg-primary/5 ring-1 ring-primary/30"
                      : "bg-surface-container-lowest border border-transparent [box-shadow:var(--shadow-surface-border)] hover:[box-shadow:var(--shadow-surface-border-hover)]",
                  )}
                >
                  {/* Top info row */}
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                    <div className="flex items-start gap-2.5 min-w-0">
                      <Avatar
                        name={rev.userName}
                        src={rev.avatarUrl}
                        size="sm"
                        className="mt-0.5"
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h4 className="text-xs sm:text-sm font-bold text-foreground">
                            {rev.userName}
                          </h4>
                          <span className="text-xs text-muted-foreground font-mono tabular-nums">
                            • {rev.timeAgo}
                          </span>
                        </div>
                        <Badge variant="secondary" size="sm" className="mt-1 max-w-full">
                          <span className="truncate">{rev.courseTitle}</span>
                        </Badge>
                      </div>
                    </div>

                    {/* Star Rating */}
                    <div className="flex items-center gap-1.5 self-start shrink-0 tabular-nums">
                      <RatingStars rating={rev.rating} size="sm" showScore />
                    </div>
                  </div>

                  {/* Comment Body (concentric: outer 24px - 16px padding = 8px rounded-md) */}
                  <div className="text-xs sm:text-sm text-foreground/90 bg-surface-container-low/80 p-3 rounded-md leading-relaxed italic border border-outline-variant/40">
                    &ldquo;{rev.comment}&rdquo;
                  </div>
                </article>
              );
            })
          )}
        </div>

        {/* Modal Footer */}
        <div className="pt-4 mt-3 border-t border-outline-variant/50 flex items-center justify-between gap-3 shrink-0">
          <p className="text-xs text-muted-foreground tabular-nums">
            {hasActiveFilters
              ? `Hiển thị ${filteredReviews.length} / ${reviews.length} đánh giá`
              : `Tổng cộng ${reviews.length} đánh giá`}
          </p>
          <Button variant="outlined" size="sm" onClick={onClose}>
            Đóng
          </Button>
        </div>
      </Dialog.Content>
    </Dialog.Root>
  );
}
