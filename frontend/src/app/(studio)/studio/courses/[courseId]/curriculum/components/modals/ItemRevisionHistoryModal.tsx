"use client";

import { useMemo, useState } from "react";
import { History } from "lucide-react";
import { LearningItemRevisionStatus, type LearningItemRevision } from "@/gen/catalog/v1/catalog_pb";
import { Dialog } from "@/components/ui/Dialog";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { Progress } from "@/components/ui/Progress";

type RevisionFilter = "ALL" | "PENDING" | "APPROVED" | "REJECTED" | "CANCELLED";

interface ItemRevisionHistoryModalProps {
  isOpen: boolean;
  onClose: () => void;
  revisions: LearningItemRevision[];
  isLoading?: boolean;
  isError?: boolean;
  onRetry?: () => void;
  cancellingRevisionId?: string | null;
  onCancelRevision?: (revisionId: string) => void;
}

function formatDateTimeVi(iso?: string): string {
  if (!iso) return "";
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return "";
  return new Date(ms).toLocaleString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function getRevisionStatusMeta(status: LearningItemRevisionStatus): {
  label: string;
  variant: "warning" | "success" | "destructive" | "muted";
} {
  switch (status) {
    case LearningItemRevisionStatus.PENDING_REVIEW:
      return { label: "Chờ duyệt", variant: "warning" };
    case LearningItemRevisionStatus.APPROVED:
      return { label: "Đã duyệt", variant: "success" };
    case LearningItemRevisionStatus.REJECTED:
      return { label: "Từ chối", variant: "destructive" };
    default:
      return { label: "Đã hủy", variant: "muted" };
  }
}

export function ItemRevisionHistoryModal({
  isOpen,
  onClose,
  revisions,
  isLoading = false,
  isError = false,
  onRetry,
  cancellingRevisionId = null,
  onCancelRevision,
}: ItemRevisionHistoryModalProps) {
  const [filter, setFilter] = useState<RevisionFilter>("ALL");

  const sortedRevisions = useMemo(
    () =>
      [...revisions].sort((a, b) => {
        const aTime = Date.parse(a.reviewedAt || a.submittedAt || "") || 0;
        const bTime = Date.parse(b.reviewedAt || b.submittedAt || "") || 0;
        return bTime - aTime;
      }),
    [revisions],
  );

  const counts = useMemo(() => {
    let pending = 0;
    let approved = 0;
    let rejected = 0;
    let cancelled = 0;
    for (const r of sortedRevisions) {
      if (r.status === LearningItemRevisionStatus.PENDING_REVIEW) pending += 1;
      else if (r.status === LearningItemRevisionStatus.APPROVED) approved += 1;
      else if (r.status === LearningItemRevisionStatus.REJECTED) rejected += 1;
      else cancelled += 1;
    }
    return { total: sortedRevisions.length, pending, approved, rejected, cancelled };
  }, [sortedRevisions]);

  // Nếu tab đang lọc vừa về 0 (vd: hủy bản chờ duyệt cuối cùng), tự động quay về "Tất cả"
  const effectiveFilter: RevisionFilter =
    (filter === "PENDING" && counts.pending === 0) ||
    (filter === "APPROVED" && counts.approved === 0) ||
    (filter === "REJECTED" && counts.rejected === 0) ||
    (filter === "CANCELLED" && counts.cancelled === 0)
      ? "ALL"
      : filter;

  const filtered = useMemo(
    () =>
      sortedRevisions.filter((r) => {
        if (effectiveFilter === "PENDING")
          return r.status === LearningItemRevisionStatus.PENDING_REVIEW;
        if (effectiveFilter === "APPROVED") return r.status === LearningItemRevisionStatus.APPROVED;
        if (effectiveFilter === "REJECTED") return r.status === LearningItemRevisionStatus.REJECTED;
        if (effectiveFilter === "CANCELLED")
          return (
            r.status !== LearningItemRevisionStatus.PENDING_REVIEW &&
            r.status !== LearningItemRevisionStatus.APPROVED &&
            r.status !== LearningItemRevisionStatus.REJECTED
          );
        return true;
      }),
    [sortedRevisions, effectiveFilter],
  );

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <Dialog.Content size="lg" className="max-h-[85vh] flex flex-col">
        <Dialog.Header>
          <Dialog.Title className="flex items-center gap-2">
            <History className="size-4.5 text-primary shrink-0" aria-hidden="true" />
            <span>Lịch sử cập nhật học liệu</span>
          </Dialog.Title>
          <Dialog.Description>
            Theo dõi kết quả phê duyệt từng đề xuất chỉnh sửa nội dung sau khi xuất bản.
          </Dialog.Description>
        </Dialog.Header>

        <div className="py-4 space-y-3.5 flex-1 min-h-0 flex flex-col">
          {!isLoading && !isError && counts.total > 0 && (
            <div className="flex flex-nowrap items-center gap-1.5 shrink-0 overflow-x-auto pb-0.5">
              <Chip
                variant="filter"
                selected={effectiveFilter === "ALL"}
                onClick={() => setFilter("ALL")}
                className="shrink-0"
              >
                Tất cả ({counts.total})
              </Chip>
              {counts.pending > 0 && (
                <Chip
                  variant="filter"
                  selected={effectiveFilter === "PENDING"}
                  onClick={() => setFilter("PENDING")}
                  className="shrink-0"
                >
                  Chờ duyệt ({counts.pending})
                </Chip>
              )}
              {counts.approved > 0 && (
                <Chip
                  variant="filter"
                  selected={effectiveFilter === "APPROVED"}
                  onClick={() => setFilter("APPROVED")}
                  className="shrink-0"
                >
                  Đã duyệt ({counts.approved})
                </Chip>
              )}
              {counts.rejected > 0 && (
                <Chip
                  variant="filter"
                  selected={effectiveFilter === "REJECTED"}
                  onClick={() => setFilter("REJECTED")}
                  className="shrink-0"
                >
                  Từ chối ({counts.rejected})
                </Chip>
              )}
              {counts.cancelled > 0 && (
                <Chip
                  variant="filter"
                  selected={effectiveFilter === "CANCELLED"}
                  onClick={() => setFilter("CANCELLED")}
                  className="shrink-0"
                >
                  Đã hủy ({counts.cancelled})
                </Chip>
              )}
            </div>
          )}

          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain">
            {isLoading ? (
              <div className="py-12 flex items-center justify-center gap-2.5 text-muted-foreground">
                <Progress.Circular size="sm" />
                <span className="text-xs font-medium">Đang tải lịch sử cập nhật…</span>
              </div>
            ) : isError ? (
              <div className="py-6">
                <ErrorState
                  size="sm"
                  title="Không thể tải lịch sử cập nhật"
                  description="Đã xảy ra lỗi khi lấy danh sách đề xuất cập nhật học liệu."
                  onRetry={onRetry}
                />
              </div>
            ) : filtered.length === 0 ? (
              <div className="py-8">
                <EmptyState
                  size="sm"
                  icon={<History className="size-5 text-muted-foreground" aria-hidden="true" />}
                  title="Chưa có lịch sử cập nhật"
                  description="Các đề xuất cập nhật nội dung học liệu sau khi xuất bản sẽ được lưu lại tại đây."
                />
              </div>
            ) : (
              <div className="rounded-xl border border-border/70 bg-surface-container-low/40 divide-y divide-border/60 overflow-hidden">
                {filtered.map((rev) => {
                  const meta = getRevisionStatusMeta(rev.status);
                  const itemTitle =
                    rev.proposedTitle || rev.currentItem?.title || "Học liệu đã cập nhật";
                  const timeLabel = formatDateTimeVi(rev.reviewedAt || rev.submittedAt);
                  const isPending = rev.status === LearningItemRevisionStatus.PENDING_REVIEW;
                  const isRejected = rev.status === LearningItemRevisionStatus.REJECTED;
                  const isCancellingThis = cancellingRevisionId === rev.id;

                  return (
                    <div key={rev.id} className="px-4 py-3 space-y-1.5 bg-card">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-sm font-semibold text-foreground truncate">
                              {itemTitle}
                            </span>
                            <Badge variant={meta.variant} size="sm">
                              {meta.label}
                            </Badge>
                          </div>
                          {rev.lessonTitle && (
                            <p className="text-xs text-muted-foreground truncate">
                              {rev.lessonTitle}
                            </p>
                          )}
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          {timeLabel && (
                            <time
                              dateTime={rev.reviewedAt || rev.submittedAt}
                              className="text-xs text-muted-foreground tabular-nums whitespace-nowrap"
                            >
                              {timeLabel}
                            </time>
                          )}
                          {isPending && onCancelRevision && (
                            <Button
                              type="button"
                              variant="text"
                              size="xs"
                              disabled={Boolean(cancellingRevisionId)}
                              onClick={() => onCancelRevision(rev.id)}
                            >
                              {isCancellingThis ? "Đang hủy…" : "Hủy"}
                            </Button>
                          )}
                        </div>
                      </div>

                      {isRejected && rev.rejectionReason && (
                        <p className="text-xs text-muted-foreground border-s-2 border-s-destructive/60 ps-2.5 leading-relaxed">
                          <span className="font-medium text-foreground">Lý do từ chối:</span>{" "}
                          {rev.rejectionReason}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        <Dialog.Footer className="shrink-0">
          <Button type="button" variant="outlined" size="sm" onClick={onClose}>
            Đóng
          </Button>
        </Dialog.Footer>
      </Dialog.Content>
    </Dialog>
  );
}
