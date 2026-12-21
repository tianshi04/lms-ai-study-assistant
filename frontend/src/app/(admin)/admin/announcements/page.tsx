"use client";

import { usePageAction } from "@/lib/ai_page_actions";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { create } from "@bufbuild/protobuf";
import {
  Megaphone,
  Clock,
  CheckCircle2,
  XCircle,
  Loader2,
  AlertTriangle,
  Sparkles,
  Send,
  Ban,
  ChevronLeft,
  ChevronRight,
  Link2,
} from "lucide-react";
import {
  AnnouncementStatus,
  NotificationCategory,
  NotificationItemSchema,
  type SystemAnnouncement,
} from "@/gen/notification/v1/notification_pb";
import {
  useSystemAnnouncementsQuery,
  useCreateSystemAnnouncementMutation,
  useCancelSystemAnnouncementMutation,
} from "@/lib/query_hooks";
import { useAuth } from "@/components/providers/AuthProvider";
import { NotificationItem } from "@/components/notification/NotificationItem";
import { useToast } from "@/components/ui/Toast";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Textarea } from "@/components/ui/Textarea";
import { Table } from "@/components/ui/Table";
import { Surface } from "@/components/ui/Surface";
import { Dialog } from "@/components/ui/Dialog";
import { PageHeader } from "@/components/ui/LayoutPrimitives";
import { useIsMobile } from "@/lib/hooks/useIsMobile";

const PAGE_SIZE = 20;

function toLocalDatetimeInputValue(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours(),
  )}:${pad(date.getMinutes())}`;
}

function formatDateTime(iso: string): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatLocalInputPreview(localValue: string): string {
  if (!localValue) return "—";
  const d = new Date(localValue);
  if (Number.isNaN(d.getTime())) return "—";
  return formatDateTime(d.toISOString());
}

function StatusBadge({ status }: { status: AnnouncementStatus }) {
  switch (status) {
    case AnnouncementStatus.SCHEDULED:
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-warning/15 text-warning-text border border-warning/30">
          <Clock className="size-3.5" aria-hidden="true" />
          Đã lên lịch
        </span>
      );
    case AnnouncementStatus.SENDING:
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-primary/15 text-primary border border-primary/30">
          <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
          Đang gửi
        </span>
      );
    case AnnouncementStatus.SENT:
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-success/15 text-success border border-success/30">
          <CheckCircle2 className="size-3.5" aria-hidden="true" />
          Đã gửi
        </span>
      );
    case AnnouncementStatus.CANCELLED:
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-muted text-muted-foreground border border-border">
          <XCircle className="size-3.5" aria-hidden="true" />
          Đã huỷ
        </span>
      );
    default:
      return null;
  }
}

export default function AdminAnnouncementsPage() {
  const router = useRouter();
  const { isSuperAdmin } = useAuth();
  const toast = useToast();
  const isMobile = useIsMobile();

  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [actionUrl, setActionUrl] = useState("");
  const [scheduleMode, setScheduleMode] = useState<"NOW" | "LATER">("NOW");
  const [startsAtLocal, setStartsAtLocal] = useState("");
  const [previewNowIso, setPreviewNowIso] = useState("");

  const [page, setPage] = useState(1);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [cancelTarget, setCancelTarget] = useState<SystemAnnouncement | null>(null);

  usePageAction({
    id: "set-admin-announcement-schedule",
    label: "Chuyển chế độ gửi thông báo hệ thống (NOW=Gửi ngay / LATER=Hẹn lịch)",
    policy: "auto",
    enabled: isSuperAdmin,
    paramsHint: "NOW | LATER",
    run: (value) => {
      const next = (value || "").trim().toUpperCase();
      if (next === "NOW" || next === "LATER") {
        setScheduleMode(next);
        return next === "NOW" ? "Đã chọn chế độ gửi ngay." : "Đã chọn chế độ hẹn lịch gửi.";
      }
      throw new Error("Chế độ gửi không hợp lệ (NOW hoặc LATER).");
    },
  });

  usePageAction({
    id: "draft-admin-announcement",
    label: "Điền nhanh tiêu đề và nội dung nháp cho thông báo hệ thống (chưa gửi)",
    policy: "auto",
    enabled: isSuperAdmin,
    paramsHint: "Tiêu đề | Nội dung",
    run: (value) => {
      const parts = (value || "").split("|").map((s) => s.trim());
      if (parts[0]) setTitle(parts[0]);
      if (parts[1]) setContent(parts.slice(1).join(" | "));
      return "Đã điền sẵn bản nháp thông báo hệ thống để bạn kiểm tra trước khi gửi.";
    },
  });

  useEffect(() => {
    const initTimer = window.setTimeout(() => {
      const now = new Date();
      setPreviewNowIso(now.toISOString());
      setStartsAtLocal(
        (prev) => prev || toLocalDatetimeInputValue(new Date(now.getTime() + 30 * 60 * 1000)),
      );
    }, 0);
    return () => {
      window.clearTimeout(initTimer);
    };
  }, []);

  const previewItem = useMemo(() => {
    let createdAt = previewNowIso;
    if (scheduleMode === "LATER" && startsAtLocal) {
      const parsed = new Date(startsAtLocal);
      if (!Number.isNaN(parsed.getTime())) {
        createdAt = parsed.toISOString();
      }
    }
    return create(NotificationItemSchema, {
      id: "preview",
      category: NotificationCategory.SYSTEM,
      title: title.trim() || "Tiêu đề thông báo sẽ hiển thị tại đây",
      content:
        content.trim() ||
        "Nội dung chi tiết của thông báo (ví dụ khung giờ bảo trì, nâng cấp hệ thống hoặc cập nhật tính năng mới)…",
      actionUrl: "",
      isRead: false,
      createdAt,
    });
  }, [title, content, scheduleMode, startsAtLocal, previewNowIso]);

  const { data, isLoading, refetch } = useSystemAnnouncementsQuery(page, PAGE_SIZE);
  const createMutation = useCreateSystemAnnouncementMutation();
  const cancelMutation = useCancelSystemAnnouncementMutation();

  if (!isSuperAdmin) {
    return <main className="p-12 text-center text-destructive font-bold">Từ chối truy cập</main>;
  }

  const applyMaintenanceTemplate = () => {
    const start = new Date(Date.now() + 2 * 60 * 60 * 1000);
    start.setMinutes(0, 0, 0);
    const end = new Date(start.getTime() + 60 * 60 * 1000);
    const fmtTime = (d: Date) =>
      d.toLocaleTimeString("vi-VN", {
        hour: "2-digit",
        minute: "2-digit",
      });
    const fmtDate = (d: Date) =>
      d.toLocaleDateString("vi-VN", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
      });
    const sameDay = start.toDateString() === end.toDateString();
    const timeRange = sameDay
      ? `từ ${fmtTime(start)} đến ${fmtTime(end)} ngày ${fmtDate(start)}`
      : `từ ${fmtTime(start)} ngày ${fmtDate(start)} đến ${fmtTime(end)} ngày ${fmtDate(end)}`;

    setTitle("Thông báo bảo trì hệ thống định kỳ");
    setContent(
      `Hệ thống sẽ tạm dừng để bảo trì và nâng cấp ${timeRange}. Vui lòng lưu lại tiến trình học tập trước thời điểm trên.`,
    );
  };

  const handleOpenConfirm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      toast.error("Vui lòng nhập tiêu đề thông báo");
      return;
    }
    if (scheduleMode === "LATER") {
      if (!startsAtLocal || Number.isNaN(new Date(startsAtLocal).getTime())) {
        toast.error("Vui lòng chọn thời điểm bắt đầu gửi hợp lệ");
        return;
      }
    }
    const cleanUrl = actionUrl.trim();
    if (
      cleanUrl &&
      !((cleanUrl.startsWith("/") && !cleanUrl.startsWith("//")) || cleanUrl.startsWith("https://"))
    ) {
      toast.error("Liên kết phải bắt đầu bằng '/' hoặc 'https://'");
      return;
    }
    setConfirmOpen(true);
  };

  const handleConfirmCreate = async () => {
    try {
      const startsAtIso =
        scheduleMode === "LATER" && startsAtLocal ? new Date(startsAtLocal).toISOString() : "";

      await createMutation.mutateAsync({
        title: title.trim(),
        content: content.trim(),
        actionUrl: actionUrl.trim(),
        startsAt: startsAtIso,
      });

      setConfirmOpen(false);
      setTitle("");
      setContent("");
      setActionUrl("");
      setPage(1);
      await refetch();
      toast.success(
        scheduleMode === "NOW"
          ? "Đã gửi thông báo tới Chuông thông báo của người dùng!"
          : "Đã lên lịch gửi thông báo thành công!",
      );
    } catch (err: unknown) {
      toast.error((err as Error).message || "Không thể tạo thông báo");
    }
  };

  const handleConfirmCancel = async () => {
    if (!cancelTarget) return;
    try {
      await cancelMutation.mutateAsync(cancelTarget.id);
      setCancelTarget(null);
      await refetch();
      toast.success("Đã huỷ thông báo đã lên lịch");
    } catch (err: unknown) {
      toast.error((err as Error).message || "Không thể huỷ thông báo");
    }
  };

  const announcements = data?.announcements ?? [];
  const total = data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <main className="min-h-screen bg-background p-6 md:p-12">
      <div className="max-w-6xl mx-auto space-y-8">
        <PageHeader>
          <div className="space-y-1">
            <PageHeader.Title>Thông báo Toàn Hệ thống</PageHeader.Title>
            <PageHeader.Description>
              Soạn và gửi thông báo bảo trì, nâng cấp hoặc cập nhật mới vào Chuông thông báo của
              người dùng trên toàn nền tảng.
            </PageHeader.Description>
          </div>
          <PageHeader.Actions>
            <Button variant="text" size="sm" onClick={() => router.push("/admin")}>
              &larr; Quay lại Bảng điều khiển
            </Button>
          </PageHeader.Actions>
        </PageHeader>

        {/* Compose + Live Preview */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <Surface variant="low" shape="2xl" className="p-6 lg:col-span-7 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="size-9 rounded-xl bg-primary/10 text-primary flex items-center justify-center">
                  <Megaphone className="size-5" aria-hidden="true" />
                </div>
                <h2 className="text-lg font-bold text-foreground">Soạn thông báo mới</h2>
              </div>
              <Button type="button" variant="outlined" size="sm" onClick={applyMaintenanceTemplate}>
                <Sparkles className="size-4" aria-hidden="true" />
                <span>Mẫu thông báo bảo trì</span>
              </Button>
            </div>

            <form onSubmit={handleOpenConfirm} className="space-y-4">
              <div>
                <div className="flex justify-between items-center mb-1">
                  <label htmlFor="ann-title" className="text-sm font-medium text-foreground">
                    Tiêu đề <span className="text-destructive">*</span>
                  </label>
                  <span className="text-xs text-muted-foreground">{title.length}/150</span>
                </div>
                <Input
                  id="ann-title"
                  maxLength={150}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="VD: Thông báo bảo trì hệ thống định kỳ"
                  required
                />
              </div>

              <div>
                <div className="flex justify-between items-center mb-1">
                  <label htmlFor="ann-content" className="text-sm font-medium text-foreground">
                    Nội dung chi tiết
                  </label>
                  <span className="text-xs text-muted-foreground">{content.length}/1000</span>
                </div>
                <Textarea
                  id="ann-content"
                  rows={4}
                  maxLength={1000}
                  value={content}
                  onChange={(e) => setContent(e.target.value)}
                  placeholder="Mô tả thời gian dự kiến, phạm vi ảnh hưởng và hướng dẫn cho người học..."
                />
              </div>

              <div>
                <label htmlFor="ann-url" className="block text-sm font-medium text-foreground mb-1">
                  Liên kết điều hướng khi nhấn vào thông báo (tuỳ chọn)
                </label>
                <Input
                  id="ann-url"
                  maxLength={500}
                  value={actionUrl}
                  onChange={(e) => setActionUrl(e.target.value)}
                  placeholder="VD: /courses hoặc https://lmsaiplatform.click"
                />
              </div>

              <fieldset className="pt-1">
                <legend className="block text-sm font-medium text-foreground mb-1.5">
                  Thời điểm gửi
                </legend>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setScheduleMode("NOW")}
                      className={`flex-1 px-3 py-2 rounded-lg text-xs font-bold border transition-colors ${
                        scheduleMode === "NOW"
                          ? "bg-primary/15 text-primary border-primary/40"
                          : "bg-secondary text-muted-foreground border-border hover:bg-muted"
                      }`}
                    >
                      Gửi ngay
                    </button>
                    <button
                      type="button"
                      onClick={() => setScheduleMode("LATER")}
                      className={`flex-1 px-3 py-2 rounded-lg text-xs font-bold border transition-colors ${
                        scheduleMode === "LATER"
                          ? "bg-primary/15 text-primary border-primary/40"
                          : "bg-secondary text-muted-foreground border-border hover:bg-muted"
                      }`}
                    >
                      Hẹn giờ
                    </button>
                  </div>
                  {scheduleMode === "LATER" && (
                    <Input
                      id="ann-starts"
                      aria-label="Thời gian bắt đầu gửi"
                      type="datetime-local"
                      value={startsAtLocal}
                      onChange={(e) => setStartsAtLocal(e.target.value)}
                      required
                    />
                  )}
                </div>
              </fieldset>

              <div className="flex justify-end pt-3 border-t border-border">
                <Button type="submit" disabled={createMutation.isPending}>
                  <Send className="size-4" aria-hidden="true" />
                  <span>
                    {scheduleMode === "NOW" ? "Xem lại & Gửi thông báo" : "Xem lại & Lên lịch"}
                  </span>
                </Button>
              </div>
            </form>
          </Surface>

          {/* Live Preview — uses the exact real NotificationItem component */}
          <Surface variant="low" shape="2xl" className="p-6 lg:col-span-5 space-y-4">
            <div className="space-y-0.5">
              <h2 className="text-lg font-bold text-foreground">
                Xem trước trong Chuông thông báo
              </h2>
              <p className="text-xs text-muted-foreground">
                Giao diện hiển thị thực tế khi người dùng mở Chuông thông báo hoặc trang{" "}
                <span className="font-mono">/notifications</span>.
              </p>
            </div>

            <div className="pointer-events-none select-none">
              <NotificationItem item={previewItem} compact={false} onMarkAsRead={() => {}} />
            </div>

            {actionUrl.trim() && (
              <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-primary/5 border border-primary/20 text-xs text-foreground">
                <Link2 className="size-3.5 text-primary shrink-0" aria-hidden="true" />
                <span className="truncate">
                  Nhấn vào thông báo sẽ mở:{" "}
                  <span className="font-mono font-semibold text-primary">{actionUrl.trim()}</span>
                </span>
              </div>
            )}

            <div className="p-3.5 rounded-xl bg-secondary border border-border/60 space-y-1.5 text-xs text-muted-foreground">
              <p>
                <span className="font-semibold text-foreground">Đối tượng nhận:</span> Người dùng
                đang bật nhận thông báo trong phần Cài đặt thông báo.
              </p>
              <p>
                <span className="font-semibold text-foreground">Thời điểm gửi:</span>{" "}
                {scheduleMode === "NOW"
                  ? "Gửi ngay sau khi xác nhận"
                  : `Tự động gửi lúc ${formatLocalInputPreview(startsAtLocal)}`}
              </p>
            </div>
          </Surface>
        </div>

        {/* History Table */}
        <Surface variant="low" shape="2xl" className="p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold text-foreground">
              Lịch sử thông báo hệ thống ({total})
            </h2>
          </div>

          {isLoading ? (
            <div className="py-12 flex items-center justify-center gap-2 text-muted-foreground text-sm">
              <Loader2 className="size-5 animate-spin text-primary" aria-hidden="true" />
              <span>Đang tải lịch sử thông báo…</span>
            </div>
          ) : announcements.length === 0 ? (
            <div className="py-12 text-center text-sm text-muted-foreground">
              Chưa có thông báo hệ thống nào được tạo.
            </div>
          ) : (
            <>
              {isMobile ? (
                <div className="space-y-3">
                  {announcements.map((ann) => {
                    const canCancel = ann.status === AnnouncementStatus.SCHEDULED;
                    return (
                      <div
                        key={ann.id}
                        className="p-4 rounded-2xl bg-card border border-border space-y-3"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0 flex-1 space-y-1">
                            <p className="font-bold text-sm text-foreground break-words">
                              {ann.title}
                            </p>
                            {ann.content && (
                              <p className="text-xs text-muted-foreground line-clamp-2">
                                {ann.content}
                              </p>
                            )}
                          </div>
                          <StatusBadge status={ann.status} />
                        </div>

                        <div className="grid grid-cols-1 gap-1 text-xs text-muted-foreground pt-2 border-t border-border/60">
                          <div>Thời gian gửi: {formatDateTime(ann.sentAt || ann.startsAt)}</div>
                          <div>
                            Người nhận:{" "}
                            <span className="font-semibold text-foreground">
                              {ann.recipientCount} người nhận
                            </span>
                          </div>
                        </div>

                        {canCancel && (
                          <div className="flex items-center justify-end gap-2 pt-2 border-t border-border/60">
                            <Button
                              type="button"
                              variant="outlined"
                              size="sm"
                              onClick={() => setCancelTarget(ann)}
                              className="text-destructive border-destructive/30 hover:bg-destructive/10"
                            >
                              <Ban className="size-3.5" aria-hidden="true" />
                              <span>Huỷ lịch</span>
                            </Button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <Table>
                  <Table.Header>
                    <Table.Row>
                      <Table.Head>Thông báo</Table.Head>
                      <Table.Head>Trạng thái</Table.Head>
                      <Table.Head>Thời gian gửi</Table.Head>
                      <Table.Head>Người nhận</Table.Head>
                      <Table.Head className="text-right">Thao tác</Table.Head>
                    </Table.Row>
                  </Table.Header>
                  <Table.Body>
                    {announcements.map((ann) => {
                      const canCancel = ann.status === AnnouncementStatus.SCHEDULED;
                      return (
                        <Table.Row key={ann.id} className="align-top">
                          <Table.Cell className="max-w-md">
                            <p className="font-bold text-foreground">{ann.title}</p>
                            {ann.content && (
                              <p className="text-xs text-muted-foreground mt-0.5 line-clamp-2">
                                {ann.content}
                              </p>
                            )}
                            {ann.actionUrl && (
                              <p className="text-xs font-mono text-primary mt-1 truncate">
                                {ann.actionUrl}
                              </p>
                            )}
                          </Table.Cell>
                          <Table.Cell className="whitespace-nowrap">
                            <StatusBadge status={ann.status} />
                          </Table.Cell>
                          <Table.Cell className="text-xs text-muted-foreground whitespace-nowrap">
                            {formatDateTime(ann.sentAt || ann.startsAt)}
                          </Table.Cell>
                          <Table.Cell className="text-xs whitespace-nowrap">
                            <span className="font-semibold text-foreground">
                              {ann.recipientCount} người nhận
                            </span>
                          </Table.Cell>
                          <Table.Cell className="text-right whitespace-nowrap">
                            {canCancel ? (
                              <Button
                                type="button"
                                variant="outlined"
                                size="sm"
                                onClick={() => setCancelTarget(ann)}
                                className="text-destructive border-destructive/30 hover:bg-destructive/10"
                              >
                                <Ban className="size-3.5" aria-hidden="true" />
                                <span>Huỷ lịch</span>
                              </Button>
                            ) : (
                              <span className="text-xs text-muted-foreground">—</span>
                            )}
                          </Table.Cell>
                        </Table.Row>
                      );
                    })}
                  </Table.Body>
                </Table>
              )}

              {totalPages > 1 && (
                <div className="flex items-center justify-between pt-3 border-t border-border text-xs text-muted-foreground">
                  <span>
                    Trang {page} / {totalPages}
                  </span>
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      variant="outlined"
                      size="sm"
                      disabled={page <= 1}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                    >
                      <ChevronLeft className="size-4" aria-hidden="true" />
                      <span>Trước</span>
                    </Button>
                    <Button
                      type="button"
                      variant="outlined"
                      size="sm"
                      disabled={page >= totalPages}
                      onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    >
                      <span>Sau</span>
                      <ChevronRight className="size-4" aria-hidden="true" />
                    </Button>
                  </div>
                </div>
              )}
            </>
          )}
        </Surface>
      </div>

      {/* Confirm Dispatch Dialog */}
      <Dialog
        open={confirmOpen}
        onOpenChange={(open) => {
          if (!open) setConfirmOpen(false);
        }}
      >
        <Dialog.Content size="sm">
          <Dialog.Header>
            <Dialog.Icon className="bg-primary/10 text-primary">
              <Megaphone className="size-6" aria-hidden="true" />
            </Dialog.Icon>
            <Dialog.Title>Xác nhận gửi thông báo</Dialog.Title>
            <Dialog.Description>
              {scheduleMode === "NOW"
                ? "Thông báo sẽ được gửi ngay tới Chuông thông báo của người dùng trên toàn hệ thống."
                : `Thông báo sẽ tự động gửi tới Chuông thông báo của người dùng vào lúc ${formatLocalInputPreview(startsAtLocal)}.`}
            </Dialog.Description>
          </Dialog.Header>
          <Dialog.Footer>
            <Button variant="text" onClick={() => setConfirmOpen(false)}>
              Quay lại sửa
            </Button>
            <Button onClick={handleConfirmCreate} disabled={createMutation.isPending}>
              {createMutation.isPending ? "Đang xử lý…" : "Xác nhận gửi"}
            </Button>
          </Dialog.Footer>
        </Dialog.Content>
      </Dialog>

      {/* Confirm Cancel Scheduled Announcement Dialog */}
      <Dialog
        open={!!cancelTarget}
        onOpenChange={(open) => {
          if (!open) setCancelTarget(null);
        }}
      >
        <Dialog.Content size="sm">
          <Dialog.Header>
            <Dialog.Icon className="bg-destructive/10 text-destructive">
              <AlertTriangle className="size-6" aria-hidden="true" />
            </Dialog.Icon>
            <Dialog.Title>Huỷ thông báo đã lên lịch</Dialog.Title>
            <Dialog.Description>
              Bạn có chắc chắn muốn huỷ thông báo &ldquo;{cancelTarget?.title}&rdquo;? Thông báo sẽ
              không còn được gửi tới người dùng.
            </Dialog.Description>
          </Dialog.Header>
          <Dialog.Footer>
            <Button variant="text" onClick={() => setCancelTarget(null)}>
              Đóng
            </Button>
            <Button
              variant="filled"
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={handleConfirmCancel}
              disabled={cancelMutation.isPending}
            >
              Huỷ thông báo
            </Button>
          </Dialog.Footer>
        </Dialog.Content>
      </Dialog>
    </main>
  );
}
