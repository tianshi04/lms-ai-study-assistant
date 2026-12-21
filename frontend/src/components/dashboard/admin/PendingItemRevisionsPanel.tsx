"use client";

import { useState } from "react";
import Link from "next/link";
import {
  CheckCircle2,
  Clock,
  Eye,
  FileEdit,
  XCircle,
  ExternalLink,
  AlertTriangle,
} from "lucide-react";
import {
  CourseReviewAction,
  ItemType,
  type LearningItemRevision,
} from "@/gen/catalog/v1/catalog_pb";
import {
  usePendingItemRevisionsQuery,
  useReviewItemRevisionMutation,
} from "@/lib/queries/useCatalogQueries";
import { revalidateCoursesCache } from "@/lib/actions/revalidate";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { Surface } from "@/components/ui/Surface";
import { Textarea } from "@/components/ui/Textarea";
import { useToast } from "@/components/ui/Toast";

interface PendingItemRevisionsPanelProps {
  organizationId?: string;
}

interface DiffField {
  label: string;
  before: string;
  after: string;
  isCode?: boolean;
}

function getItemTypeLabel(type: ItemType): string {
  switch (type) {
    case ItemType.VIDEO:
      return "Video bài giảng";
    case ItemType.READING:
      return "Bài đọc";
    case ItemType.PRACTICE_QUIZ:
      return "Trắc nghiệm luyện tập";
    case ItemType.GRADED_QUIZ:
      return "Trắc nghiệm tính điểm";
    case ItemType.AUTO_GRADED_LAB:
      return "Lab lập trình";
    case ItemType.PEER_REVIEW:
      return "Bài tập tự luận";
    default:
      return "Học liệu";
  }
}

function buildDiffFields(rev: LearningItemRevision): DiffField[] {
  const cur = rev.currentItem;
  const diffs: DiffField[] = [];

  const compareText = (label: string, before: string, after: string, isCode = false) => {
    if ((before || "") !== (after || "")) {
      diffs.push({
        label,
        before: before || "(Trống)",
        after: after || "(Trống)",
        isCode,
      });
    }
  };

  compareText("Tiêu đề học liệu", cur?.title ?? "", rev.proposedTitle);
  if ((cur?.estimatedMinutes ?? 0) !== rev.proposedEstimatedMinutes) {
    diffs.push({
      label: "Thời lượng ước tính (phút)",
      before: `${cur?.estimatedMinutes ?? 0} phút`,
      after: `${rev.proposedEstimatedMinutes} phút`,
    });
  }
  compareText("Đường dẫn Video", cur?.videoUrl ?? "", rev.proposedVideoUrl);
  const formatTracksSummary = (
    tracks: Array<{ language: string; label: string; vttUrl: string }> | undefined,
  ) => (tracks ?? []).map((t) => `${t.label || t.language}: ${t.vttUrl}`).join("\n");
  compareText(
    "Phụ đề đa ngôn ngữ (.VTT)",
    formatTracksSummary(cur?.subtitleTracks),
    formatTracksSummary(rev.proposedSubtitleTracks),
  );
  compareText(
    "Nội dung bài đọc (Markdown)",
    cur?.readingMarkdown ?? "",
    rev.proposedReadingMarkdown,
    true,
  );
  compareText(
    "Code mẫu khởi tạo (Starter Code)",
    cur?.starterCode ?? "",
    rev.proposedStarterCode,
    true,
  );

  const curQuizzes = JSON.stringify(
    (cur?.inVideoQuizzes ?? []).map((q) => ({
      t: q.timestampSeconds,
      q: q.question,
      o: q.options,
      c: q.correctOptionIndex,
      e: q.explanation,
    })),
  );
  const propQuizzes = JSON.stringify(
    (rev.proposedInVideoQuizzes ?? []).map((q) => ({
      t: q.timestampSeconds,
      q: q.question,
      o: q.options,
      c: q.correctOptionIndex,
      e: q.explanation,
    })),
  );
  if (curQuizzes !== propQuizzes) {
    diffs.push({
      label: "Câu hỏi tương tác trong video (In-Video Quizzes)",
      before: `${cur?.inVideoQuizzes?.length ?? 0} câu hỏi`,
      after: `${rev.proposedInVideoQuizzes?.length ?? 0} câu hỏi`,
    });
  }

  return diffs;
}

export function PendingItemRevisionsPanel({ organizationId = "" }: PendingItemRevisionsPanelProps) {
  const toast = useToast();
  const [page, setPage] = useState(1);
  const [selectedRev, setSelectedRev] = useState<LearningItemRevision | null>(null);
  const [showRejectBox, setShowRejectBox] = useState(false);
  const [rejectionReason, setRejectionReason] = useState("");

  const { data, isLoading, isError } = usePendingItemRevisionsQuery(organizationId, page, 20);
  const reviewMutation = useReviewItemRevisionMutation();

  const revisions = data?.revisions ?? [];
  const totalCount = data?.totalCount ?? 0;
  const totalPages = Math.max(1, Math.ceil(totalCount / 20));

  const openReviewModal = (rev: LearningItemRevision) => {
    setSelectedRev(rev);
    setShowRejectBox(false);
    setRejectionReason("");
  };

  const closeReviewModal = () => {
    setSelectedRev(null);
    setShowRejectBox(false);
    setRejectionReason("");
  };

  const handleApprove = async () => {
    if (!selectedRev) return;
    try {
      await reviewMutation.mutateAsync({
        revisionId: selectedRev.id,
        courseId: selectedRev.courseId,
        action: CourseReviewAction.APPROVE,
      });
      await revalidateCoursesCache(selectedRev.courseId);
      toast.success(
        `Đã phê duyệt và áp dụng cập nhật cho học liệu "${selectedRev.proposedTitle || selectedRev.currentItem?.title || ""}".`,
      );
      closeReviewModal();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Phê duyệt cập nhật học liệu thất bại.");
    }
  };

  const handleReject = async () => {
    if (!selectedRev) return;
    if (!rejectionReason.trim()) {
      toast.error("Vui lòng nhập lý do từ chối.");
      return;
    }
    try {
      await reviewMutation.mutateAsync({
        revisionId: selectedRev.id,
        courseId: selectedRev.courseId,
        action: CourseReviewAction.REJECT,
        rejectionReason: rejectionReason.trim(),
      });
      toast.info("Đã từ chối đề xuất cập nhật học liệu và gửi phản hồi cho giảng viên.");
      closeReviewModal();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Từ chối đề xuất thất bại.");
    }
  };

  if (isLoading) {
    return (
      <div className="space-y-3">
        {[1, 2, 3].map((i) => (
          <div key={i} className="h-24 rounded-2xl bg-muted animate-pulse border border-border" />
        ))}
      </div>
    );
  }

  if (isError) {
    return (
      <Surface variant="low" className="p-8 text-center space-y-2 rounded-2xl border border-border">
        <AlertTriangle className="size-8 text-destructive mx-auto" aria-hidden="true" />
        <p className="text-sm font-semibold text-foreground">
          Không thể tải hàng đợi duyệt cập nhật học liệu.
        </p>
      </Surface>
    );
  }

  if (revisions.length === 0) {
    return (
      <Surface
        variant="low"
        className="p-10 text-center space-y-2 rounded-2xl border border-border"
      >
        <CheckCircle2 className="size-10 text-success mx-auto" aria-hidden="true" />
        <h3 className="text-base font-bold text-foreground">
          Không có đề xuất cập nhật học liệu nào đang chờ duyệt
        </h3>
        <p className="text-sm text-muted-foreground max-w-md mx-auto">
          Khi giảng viên chỉnh sửa nội dung học liệu của khóa học đã xuất bản, các đề xuất sẽ xuất
          hiện tại đây để kiểm duyệt trước khi áp dụng cho học viên.
        </p>
      </Surface>
    );
  }

  const diffFields = selectedRev ? buildDiffFields(selectedRev) : [];

  return (
    <div className="space-y-4">
      <div className="space-y-3">
        {revisions.map((rev) => (
          <Surface
            key={rev.id}
            variant="low"
            className="p-5 rounded-2xl border border-border flex flex-col md:flex-row md:items-center justify-between gap-4 hover:border-primary/40 transition-colors"
          >
            <div className="space-y-1.5 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <Badge variant="warning" size="sm">
                  <Clock className="size-3 mr-1" aria-hidden="true" />
                  Chờ duyệt cập nhật
                </Badge>
                <Badge variant="secondary" size="sm">
                  {getItemTypeLabel(rev.itemType)}
                </Badge>
                <span className="text-xs text-muted-foreground">
                  {rev.submittedAt ? new Date(rev.submittedAt).toLocaleString("vi-VN") : ""}
                </span>
              </div>

              <h3 className="text-base font-bold text-foreground truncate">
                {rev.proposedTitle || rev.currentItem?.title || "Học liệu không tiêu đề"}
              </h3>

              <p className="text-xs text-muted-foreground">
                Khóa học:{" "}
                <Link
                  href={`/courses/${rev.courseId}`}
                  target="_blank"
                  className="font-semibold text-foreground hover:text-primary inline-flex items-center gap-1"
                >
                  <span>{rev.courseTitle}</span>
                  <ExternalLink className="size-3" aria-hidden="true" />
                </Link>
                {rev.lessonTitle ? ` • Bài học: ${rev.lessonTitle}` : ""}
                {rev.submittedByName ? ` • Giảng viên: ${rev.submittedByName}` : ""}
              </p>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <Button type="button" variant="filled" size="sm" onClick={() => openReviewModal(rev)}>
                <Eye className="size-4" aria-hidden="true" />
                <span>Xem so sánh & Duyệt</span>
              </Button>
            </div>
          </Surface>
        ))}
      </div>

      {totalPages > 1 && (
        <div className="flex items-center justify-end gap-2 pt-2">
          <Button
            type="button"
            variant="outlined"
            size="sm"
            disabled={page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
          >
            Trang trước
          </Button>
          <span className="text-xs text-muted-foreground px-2">
            Trang {page} / {totalPages}
          </span>
          <Button
            type="button"
            variant="outlined"
            size="sm"
            disabled={page >= totalPages}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
          >
            Trang sau
          </Button>
        </div>
      )}

      <Dialog
        open={selectedRev !== null}
        onOpenChange={(open) => {
          if (!open) closeReviewModal();
        }}
      >
        <Dialog.Content size="2xl">
          <Dialog.Header>
            <Dialog.Title>Kiểm duyệt cập nhật nội dung học liệu</Dialog.Title>
          </Dialog.Header>
          {selectedRev && (
            <div className="space-y-5 max-h-[75vh] overflow-y-auto pr-1 mt-3">
              <div className="p-3.5 rounded-xl bg-muted/50 border border-border text-xs space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <FileEdit className="size-4 text-primary" aria-hidden="true" />
                  <span className="font-bold text-foreground">{selectedRev.courseTitle}</span>
                  <span className="text-muted-foreground">→</span>
                  <span className="text-foreground">{selectedRev.lessonTitle}</span>
                </div>
                <p className="text-muted-foreground">
                  Giảng viên gửi:{" "}
                  <strong className="text-foreground">
                    {selectedRev.submittedByName || selectedRev.submittedBy}
                  </strong>{" "}
                  • Loại học liệu:{" "}
                  <strong className="text-foreground">
                    {getItemTypeLabel(selectedRev.itemType)}
                  </strong>
                </p>
                <p className="text-muted-foreground">
                  Khóa học vẫn đang hoạt động bình thường. Khi bạn phê duyệt, nội dung mới sẽ được
                  áp dụng ngay và tự động hiển thị khi học viên tải lại bài học (không ảnh hưởng
                  tiến độ và điểm số cũ).
                </p>
              </div>

              {diffFields.length === 0 ? (
                <div className="p-4 rounded-xl bg-muted/30 border border-border text-sm text-muted-foreground text-center">
                  Không phát hiện thay đổi nội dung nào so với bản đang hiển thị.
                </div>
              ) : (
                <div className="space-y-4">
                  {diffFields.map((diff) => (
                    <div
                      key={diff.label}
                      className="rounded-xl border border-border overflow-hidden bg-card"
                    >
                      <div className="px-4 py-2 bg-muted/60 border-b border-border text-xs font-bold text-foreground">
                        {diff.label}
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-border">
                        <div className="p-3.5 space-y-1.5">
                          <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                            Hiện tại (Đang hiển thị)
                          </div>
                          <pre
                            className={`text-xs whitespace-pre-wrap break-words text-muted-foreground max-h-60 overflow-y-auto ${
                              diff.isCode ? "font-mono bg-muted/40 p-2.5 rounded-lg" : "font-sans"
                            }`}
                          >
                            {diff.before}
                          </pre>
                        </div>
                        <div className="p-3.5 space-y-1.5 bg-primary/5">
                          <div className="text-xs font-semibold uppercase tracking-wide text-primary">
                            Đề xuất mới
                          </div>
                          <pre
                            className={`text-xs whitespace-pre-wrap break-words text-foreground max-h-60 overflow-y-auto ${
                              diff.isCode
                                ? "font-mono bg-background p-2.5 rounded-lg border border-primary/20"
                                : "font-sans"
                            }`}
                          >
                            {diff.after}
                          </pre>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {showRejectBox && (
                <div className="space-y-2 p-4 rounded-xl bg-destructive/5 border border-destructive/20">
                  <label
                    htmlFor="revision-rejection-reason"
                    className="text-xs font-bold text-destructive block"
                  >
                    Lý do từ chối (bắt buộc — sẽ gửi thông báo cho giảng viên)
                  </label>
                  <Textarea
                    id="revision-rejection-reason"
                    value={rejectionReason}
                    onChange={(e) => setRejectionReason(e.target.value)}
                    placeholder="Ví dụ: Liên kết video mới không phát được hoặc phụ đề VTT chưa khớp nội dung..."
                    rows={3}
                  />
                </div>
              )}

              <div className="flex flex-wrap items-center justify-end gap-2 pt-3 border-t border-border">
                <Button
                  type="button"
                  variant="outlined"
                  onClick={closeReviewModal}
                  disabled={reviewMutation.isPending}
                >
                  Đóng
                </Button>
                {!showRejectBox ? (
                  <Button
                    type="button"
                    variant="filled"
                    className="bg-destructive text-destructive-foreground hover:bg-destructive-hover"
                    onClick={() => setShowRejectBox(true)}
                    disabled={reviewMutation.isPending}
                  >
                    <XCircle className="size-4" aria-hidden="true" />
                    <span>Từ chối</span>
                  </Button>
                ) : (
                  <Button
                    type="button"
                    variant="filled"
                    className="bg-destructive text-destructive-foreground hover:bg-destructive-hover"
                    onClick={handleReject}
                    disabled={reviewMutation.isPending || !rejectionReason.trim()}
                  >
                    <XCircle className="size-4" aria-hidden="true" />
                    <span>{reviewMutation.isPending ? "Đang xử lý…" : "Xác nhận từ chối"}</span>
                  </Button>
                )}
                <Button
                  type="button"
                  variant="filled"
                  onClick={handleApprove}
                  disabled={reviewMutation.isPending}
                >
                  <CheckCircle2 className="size-4" aria-hidden="true" />
                  <span>
                    {reviewMutation.isPending ? "Đang áp dụng..." : "Phê duyệt & Áp dụng ngay"}
                  </span>
                </Button>
              </div>
            </div>
          )}
        </Dialog.Content>
      </Dialog>
    </div>
  );
}
