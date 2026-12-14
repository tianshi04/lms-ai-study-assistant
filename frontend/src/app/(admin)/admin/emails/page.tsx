"use client";

import { usePageAction } from "@/lib/ai_page_actions";

import { useState } from "react";
import Link from "next/link";
import {
  Mail,
  Send,
  RefreshCw,
  Eye,
  RotateCcw,
  CheckCircle2,
  AlertTriangle,
  Clock,
  Inbox,
  Search,
  Server,
  ShieldAlert,
  ChevronLeft,
  ChevronRight,
  Plus,
} from "lucide-react";
import { useAuth } from "@/components/providers/AuthProvider";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { IconButton } from "@/components/ui/IconButton";
import { Input } from "@/components/ui/Input";
import { PageHeader } from "@/components/ui/LayoutPrimitives";
import { Progress } from "@/components/ui/Progress";
import { Select } from "@/components/ui/Select";
import { Surface } from "@/components/ui/Surface";
import { Table } from "@/components/ui/Table";
import { Tabs } from "@/components/ui/Tabs";
import { Textarea } from "@/components/ui/Textarea";
import { useToast } from "@/components/ui/Toast";
import { EmailDeliveryStatus, type EmailOutboxItem } from "@/gen/notification/v1/notification_pb";
import {
  useAdminEmailOutboxQuery,
  useAdminEmailOverviewQuery,
  useComposeAdminEmailMutation,
  useRetryAdminEmailMutation,
  useSendAdminTestEmailMutation,
} from "@/lib/query_hooks";

const STATUS_OPTIONS: { value: EmailDeliveryStatus; label: string }[] = [
  { value: EmailDeliveryStatus.UNSPECIFIED, label: "Tất cả trạng thái" },
  { value: EmailDeliveryStatus.PENDING, label: "Đang chờ gửi" },
  { value: EmailDeliveryStatus.SENDING, label: "Đang xử lý" },
  { value: EmailDeliveryStatus.SENT, label: "Đã gửi thành công" },
  { value: EmailDeliveryStatus.FAILED, label: "Gửi thất bại" },
];

const AUDIENCE_OPTIONS = [
  { value: "CUSTOM", label: "Danh sách email cụ thể" },
  { value: "ALL_USERS", label: "Tất cả người dùng hệ thống" },
  { value: "LEARNERS", label: "Toàn bộ Học viên" },
  { value: "INSTRUCTORS", label: "Toàn bộ Giảng viên" },
];

function formatDateTime(iso: string): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function getStatusBadge(status: EmailDeliveryStatus) {
  switch (status) {
    case EmailDeliveryStatus.SENT:
      return (
        <Badge variant="success" size="sm">
          <CheckCircle2 className="size-3 mr-1" aria-hidden="true" />
          Đã gửi
        </Badge>
      );
    case EmailDeliveryStatus.SENDING:
      return (
        <Badge variant="secondary" size="sm">
          <RefreshCw className="size-3 mr-1 animate-spin" aria-hidden="true" />
          Đang gửi
        </Badge>
      );
    case EmailDeliveryStatus.FAILED:
      return (
        <Badge variant="destructive" size="sm">
          <AlertTriangle className="size-3 mr-1" aria-hidden="true" />
          Thất bại
        </Badge>
      );
    case EmailDeliveryStatus.PENDING:
    default:
      return (
        <Badge variant="warning" size="sm">
          <Clock className="size-3 mr-1" aria-hidden="true" />
          Đang chờ
        </Badge>
      );
  }
}

function getCategoryLabel(category: string): string {
  switch ((category || "").toUpperCase()) {
    case "TRANSACTIONAL":
      return "Giao dịch & Bảo mật";
    case "ACADEMIC":
      return "Học tập & Chứng chỉ";
    case "COMMUNITY":
      return "Cộng đồng";
    case "ANNOUNCEMENT":
      return "Thông báo";
    default:
      return category || "Hệ thống";
  }
}

export default function AdminEmailsPage() {
  const { userEmail, isSuperAdmin } = useAuth();
  const toast = useToast();

  const [statusFilter, setStatusFilter] = useState<EmailDeliveryStatus>(
    EmailDeliveryStatus.UNSPECIFIED,
  );
  const [searchInput, setSearchInput] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [page, setPage] = useState(1);
  const pageSize = 15;

  const [previewItem, setPreviewItem] = useState<EmailOutboxItem | null>(null);
  const [retryingId, setRetryingId] = useState<string | null>(null);

  const [testDialogOpen, setTestDialogOpen] = useState(false);
  const [testRecipient, setTestRecipient] = useState("");

  const [composeDialogOpen, setComposeDialogOpen] = useState(false);
  const [audience, setAudience] = useState("CUSTOM");
  const [customEmailsText, setCustomEmailsText] = useState("");
  const [composeSubject, setComposeSubject] = useState("");
  const [composeContent, setComposeContent] = useState("");
  const [composeActionLabel, setComposeActionLabel] = useState("");
  const [composeActionUrl, setComposeActionUrl] = useState("");

  const overviewQuery = useAdminEmailOverviewQuery({ enabled: isSuperAdmin });
  const outboxQuery = useAdminEmailOutboxQuery(
    {
      statusFilter,
      searchQuery,
      page,
      pageSize,
    },
    { enabled: isSuperAdmin },
  );

  usePageAction({
    id: "search-admin-emails",
    label: "Tìm kiếm email trong hộp thư đi theo người nhận hoặc tiêu đề",
    policy: "auto",
    enabled: isSuperAdmin,
    paramsHint: "Từ khóa email hoặc tiêu đề",
    run: (value) => {
      const next = (value ?? "").trim();
      setSearchInput(next);
      setSearchQuery(next);
      setPage(1);
      return next ? `Đã tìm kiếm email với từ khóa "${next}".` : "Đã xóa bộ lọc tìm kiếm email.";
    },
  });

  usePageAction({
    id: "filter-admin-emails-status",
    label: "Lọc email theo trạng thái (0=Tất cả, 1=Đang chờ, 2=Đang gửi, 3=Đã gửi, 4=Thất bại)",
    policy: "auto",
    enabled: isSuperAdmin,
    paramsHint: "0 | 1 | 2 | 3 | 4",
    run: (value) => {
      const trimmed = (value ?? "").trim();
      const num = trimmed === "" ? Number.NaN : Number(trimmed);
      if (!Number.isInteger(num) || num < 0 || num > 4) {
        throw new Error("Trạng thái email không hợp lệ (0..4).");
      }
      setStatusFilter(num as EmailDeliveryStatus);
      setPage(1);
      return `Đã lọc hộp thư đi theo trạng thái ${num}.`;
    },
  });

  usePageAction({
    id: "open-compose-email-modal",
    label: "Mở hộp thoại soạn email thông báo mới",
    policy: "auto",
    enabled: isSuperAdmin,
    run: () => {
      setComposeDialogOpen(true);
      return "Đã mở hộp thoại soạn email mới.";
    },
  });

  usePageAction({
    id: "refresh-admin-emails",
    label: "Làm mới thống kê và danh sách hộp thư đi",
    policy: "auto",
    enabled: isSuperAdmin,
    run: () => {
      void overviewQuery.refetch();
      void outboxQuery.refetch();
      return "Đã làm mới dữ liệu hệ thống email.";
    },
  });

  const retryMutation = useRetryAdminEmailMutation({
    onSuccess: (res) => {
      setRetryingId(null);
      if (res.success) {
        toast.success(res.message || "Đã gửi lại email thành công.");
      } else {
        toast.error(res.message || "Gửi lại email thất bại.");
      }
    },
    onError: (err) => {
      setRetryingId(null);
      toast.error(err.message || "Không thể gửi lại email.");
    },
  });

  const testEmailMutation = useSendAdminTestEmailMutation({
    onSuccess: (res) => {
      if (res.success) {
        toast.success(res.message || "Đã gửi email kiểm tra!");
        setTestDialogOpen(false);
      } else {
        toast.error(res.message || "Gửi email kiểm tra thất bại.");
        if (res.item) {
          setTestDialogOpen(false);
        }
      }
    },
    onError: (err) => {
      toast.error(err.message || "Lỗi khi gửi email kiểm tra.");
    },
  });

  const composeMutation = useComposeAdminEmailMutation({
    onSuccess: (res) => {
      if (res.success) {
        toast.success(res.message || `Đã xếp hàng gửi ${res.queuedCount} email.`);
        setComposeDialogOpen(false);
        setComposeSubject("");
        setComposeContent("");
        setCustomEmailsText("");
        setComposeActionLabel("");
        setComposeActionUrl("");
      } else {
        toast.error(res.message || "Không thể gửi email.");
      }
    },
    onError: (err) => {
      toast.error(err.message || "Lỗi khi soạn và xếp hàng email.");
    },
  });

  if (!isSuperAdmin) {
    return (
      <main className="min-h-screen bg-background flex items-center justify-center p-6">
        <Surface variant="low" shape="2xl" className="max-w-md w-full p-8 text-center space-y-4">
          <div className="size-12 rounded-full bg-destructive/10 text-destructive flex items-center justify-center mx-auto">
            <ShieldAlert className="size-6" aria-hidden="true" />
          </div>
          <h1 className="text-lg font-bold text-foreground">Từ chối truy cập</h1>
          <p className="text-sm text-muted-foreground">
            Chỉ Quản trị viên Hệ thống (Super Admin) mới được phép truy cập Bảng điều khiển Email.
          </p>
          <Button variant="outlined" render={<Link href="/admin" />}>
            Quay về Trang Quản trị
          </Button>
        </Surface>
      </main>
    );
  }

  const overview = overviewQuery.data;
  const config = overview?.config;
  const outboxItems = outboxQuery.data?.items ?? [];
  const totalOutbox = outboxQuery.data?.totalCount ?? 0;
  const totalPages = Math.max(1, Math.ceil(totalOutbox / pageSize));

  const handleOpenTestDialog = () => {
    if (!testRecipient && userEmail) {
      setTestRecipient(userEmail);
    }
    setTestDialogOpen(true);
  };

  const handleSendTest = (e: React.FormEvent) => {
    e.preventDefault();
    if (!testRecipient.trim()) return;
    testEmailMutation.mutate({ recipientEmail: testRecipient.trim() });
  };

  const handleComposeSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsedEmails = customEmailsText
      .split(/[\s,;]+/)
      .map((s) => s.trim())
      .filter(Boolean);

    composeMutation.mutate({
      recipientEmails: audience === "CUSTOM" ? parsedEmails : [],
      targetAudience: audience,
      subject: composeSubject.trim(),
      content: composeContent.trim(),
      actionLabel: composeActionLabel.trim(),
      actionUrl: composeActionUrl.trim(),
    });
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setSearchQuery(searchInput.trim());
    setPage(1);
  };

  return (
    <div className="min-h-screen bg-background text-foreground">
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
        <PageHeader>
          <div className="space-y-1">
            <PageHeader.Title>Hệ thống Email &amp; Hàng đợi Outbox</PageHeader.Title>
            <PageHeader.Description>
              Theo dõi trạng thái gửi thư giao dịch, thử lại email lỗi và gửi thông báo từ tên miền
              nền tảng.
            </PageHeader.Description>
          </div>
          <PageHeader.Actions>
            <Button
              variant="outlined"
              onClick={() => {
                overviewQuery.refetch();
                outboxQuery.refetch();
              }}
              leadingIcon={
                <RefreshCw
                  className={`w-4 h-4 ${overviewQuery.isFetching || outboxQuery.isFetching ? "animate-spin" : ""}`}
                  aria-hidden="true"
                />
              }
            >
              Làm mới
            </Button>
            <Button
              variant="tonal"
              onClick={handleOpenTestDialog}
              leadingIcon={<Send className="size-4" aria-hidden="true" />}
            >
              Gửi Email Kiểm Tra
            </Button>
            <Button
              variant="filled"
              onClick={() => setComposeDialogOpen(true)}
              leadingIcon={<Plus className="size-4" aria-hidden="true" />}
            >
              Soạn Email Mới
            </Button>
          </PageHeader.Actions>
        </PageHeader>

        {/* Sender & SMTP Runtime Configuration Summary */}
        <Surface variant="low" shape="2xl" className="p-5 border border-outline-variant/60">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="flex items-start gap-3.5">
              <div className="size-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
                <Server className="size-5" aria-hidden="true" />
              </div>
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-sm font-bold text-foreground">
                    Cấu hình Outbound Mail hiện tại
                  </h2>
                  {config?.isConfigured ? (
                    <Badge variant="success" size="sm">
                      Đang kích hoạt ({(config.provider || "smtp").toUpperCase()})
                    </Badge>
                  ) : (
                    <Badge variant="warning" size="sm">
                      Chế độ Tạm tắt (disabled)
                    </Badge>
                  )}
                </div>
                <p className="text-xs text-muted-foreground">
                  Người gửi:{" "}
                  <strong className="text-foreground">
                    {config?.fromName || "LMS AI Platform"} &lt;
                    {config?.fromAddress || "no-reply@lmsaiplatform.click"}&gt;
                  </strong>
                  {config?.smtpHost ? (
                    <>
                      {" "}
                      • Máy chủ SMTP:{" "}
                      <code className="px-1.5 py-0.5 rounded bg-muted text-foreground font-mono">
                        {config.smtpHost}:{config.smtpPort}
                      </code>
                    </>
                  ) : null}
                </p>
              </div>
            </div>
            <p className="text-xs text-muted-foreground max-w-md">
              Mật khẩu SMTP và API Key được bảo mật trong biến môi trường máy chủ (
              <code className="font-mono">.env</code>) và không bao giờ truyền qua API trình duyệt.
            </p>
          </div>
        </Surface>

        {/* Overview KPIs */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <Surface
            variant="low"
            shape="2xl"
            className="p-5 space-y-1 border border-outline-variant/50"
          >
            <p className="text-xs font-medium text-muted-foreground">Tổng số Email đã tạo</p>
            <p className="text-2xl font-bold text-foreground">{overview?.totalCount ?? 0}</p>
          </Surface>
          <Surface
            variant="low"
            shape="2xl"
            className="p-5 space-y-1 border border-outline-variant/50"
          >
            <p className="text-xs font-medium text-success">Đã gửi thành công</p>
            <p className="text-2xl font-bold text-success">{overview?.sentCount ?? 0}</p>
          </Surface>
          <Surface
            variant="low"
            shape="2xl"
            className="p-5 space-y-1 border border-outline-variant/50"
          >
            <p className="text-xs font-medium text-warning-text">Đang chờ / Thử lại</p>
            <p className="text-2xl font-bold text-warning-text">{overview?.pendingCount ?? 0}</p>
          </Surface>
          <Surface
            variant="low"
            shape="2xl"
            className="p-5 space-y-1 border border-outline-variant/50"
          >
            <p className="text-xs font-medium text-destructive">Thất bại vĩnh viễn</p>
            <p className="text-2xl font-bold text-destructive">{overview?.failedCount ?? 0}</p>
          </Surface>
        </div>

        {/* Outbox Filter Bar & Table */}
        <Surface
          variant="low"
          shape="2xl"
          className="p-5 space-y-5 border border-outline-variant/60"
        >
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <form onSubmit={handleSearchSubmit} className="flex flex-1 items-center gap-2 max-w-xl">
              <div className="flex-1">
                <Input
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder="Tìm theo email người nhận hoặc tiêu đề thư…"
                  startAdornment={<Search className="size-4" aria-hidden="true" />}
                />
              </div>
              <Button type="submit" variant="tonal" size="sm">
                Tìm kiếm
              </Button>
              {searchQuery && (
                <Button
                  type="button"
                  variant="text"
                  size="sm"
                  onClick={() => {
                    setSearchInput("");
                    setSearchQuery("");
                    setPage(1);
                  }}
                >
                  Xóa lọc
                </Button>
              )}
            </form>

            <div className="w-full md:w-56">
              <Select.Root
                value={String(statusFilter)}
                onValueChange={(val) => {
                  setStatusFilter(Number(val) as EmailDeliveryStatus);
                  setPage(1);
                }}
              >
                <Select.Trigger aria-label="Lọc theo trạng thái gửi">
                  <Select.Value>
                    {STATUS_OPTIONS.find((opt) => opt.value === statusFilter)?.label ||
                      "Tất cả trạng thái"}
                  </Select.Value>
                </Select.Trigger>
                <Select.Content>
                  {STATUS_OPTIONS.map((opt) => (
                    <Select.Item key={opt.value} value={String(opt.value)}>
                      {opt.label}
                    </Select.Item>
                  ))}
                </Select.Content>
              </Select.Root>
            </div>
          </div>

          {outboxQuery.isLoading ? (
            <div className="py-14 flex flex-col items-center justify-center gap-3 text-muted-foreground">
              <Progress.Circular size="md" ariaLabel="Đang tải danh sách email" />
              <p className="text-sm">Đang tải hàng đợi Outbox…</p>
            </div>
          ) : outboxItems.length === 0 ? (
            <div className="py-14 text-center space-y-2">
              <Inbox
                className="size-10 text-muted-foreground mx-auto opacity-60"
                aria-hidden="true"
              />
              <p className="text-sm font-semibold text-foreground">Chưa có email nào khớp bộ lọc</p>
              <p className="text-xs text-muted-foreground">
                Thử gửi một email kiểm tra hoặc thay đổi bộ lọc tìm kiếm phía trên.
              </p>
            </div>
          ) : (
            <Table>
              <Table.Header>
                <Table.Row>
                  <Table.Head>Người nhận</Table.Head>
                  <Table.Head>Tiêu đề & Phân loại</Table.Head>
                  <Table.Head>Trạng thái</Table.Head>
                  <Table.Head>Lần thử</Table.Head>
                  <Table.Head>Thời gian</Table.Head>
                  <Table.Head className="text-right">Thao tác</Table.Head>
                </Table.Row>
              </Table.Header>
              <Table.Body>
                {outboxItems.map((item) => (
                  <Table.Row key={item.id}>
                    <Table.Cell className="max-w-55">
                      <div className="flex items-center gap-2 min-w-0">
                        <Mail
                          className="size-4 text-muted-foreground shrink-0"
                          aria-hidden="true"
                        />
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-foreground truncate">
                            {item.recipientEmail}
                          </p>
                          {item.recipientName && (
                            <p className="text-xs text-muted-foreground truncate">
                              {item.recipientName}
                            </p>
                          )}
                        </div>
                      </div>
                    </Table.Cell>
                    <Table.Cell className="max-w-80">
                      <p className="text-xs font-semibold text-foreground line-clamp-1">
                        {item.subject}
                      </p>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        {getCategoryLabel(item.category)}
                      </p>
                      {item.lastError && (
                        <p className="text-xs text-destructive line-clamp-1 mt-0.5">
                          Lỗi: {item.lastError}
                        </p>
                      )}
                    </Table.Cell>
                    <Table.Cell>{getStatusBadge(item.status)}</Table.Cell>
                    <Table.Cell className="text-xs text-muted-foreground font-mono">
                      {item.attempts}/{item.maxAttempts}
                    </Table.Cell>
                    <Table.Cell className="text-xs text-muted-foreground whitespace-nowrap">
                      <div>Tạo: {formatDateTime(item.createdAt)}</div>
                      {item.sentAt && (
                        <div className="text-xs text-success">
                          Gửi: {formatDateTime(item.sentAt)}
                        </div>
                      )}
                    </Table.Cell>
                    <Table.Cell className="text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        <Button
                          variant="outlined"
                          size="xs"
                          onClick={() => setPreviewItem(item)}
                          leadingIcon={<Eye className="size-3.5" aria-hidden="true" />}
                        >
                          Xem
                        </Button>
                        {(item.status === EmailDeliveryStatus.FAILED ||
                          item.status === EmailDeliveryStatus.PENDING) && (
                          <Button
                            variant="tonal"
                            size="xs"
                            disabled={retryMutation.isPending && retryingId === item.id}
                            onClick={() => {
                              setRetryingId(item.id);
                              retryMutation.mutate({ emailId: item.id });
                            }}
                            leadingIcon={
                              <RotateCcw
                                className={`w-3.5 h-3.5 ${retryMutation.isPending && retryingId === item.id ? "animate-spin" : ""}`}
                                aria-hidden="true"
                              />
                            }
                          >
                            Gửi lại
                          </Button>
                        )}
                      </div>
                    </Table.Cell>
                  </Table.Row>
                ))}
              </Table.Body>
            </Table>
          )}

          {/* Pagination */}
          {totalOutbox > 0 && (
            <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-2 border-t border-outline-variant/50">
              <p className="text-xs text-muted-foreground">
                Hiển thị trang <strong className="text-foreground">{page}</strong> /{" "}
                <strong className="text-foreground">{totalPages}</strong> (Tổng{" "}
                <strong className="text-foreground">{totalOutbox}</strong> email)
              </p>
              <div className="flex items-center gap-2">
                <IconButton
                  variant="outlined"
                  size="xs"
                  aria-label="Trang trước"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  <ChevronLeft className="size-4" aria-hidden="true" />
                </IconButton>
                <IconButton
                  variant="outlined"
                  size="xs"
                  aria-label="Trang tiếp theo"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                >
                  <ChevronRight className="size-4" aria-hidden="true" />
                </IconButton>
              </div>
            </div>
          )}
        </Surface>
      </main>

      {/* Sandboxed Email Preview Dialog */}
      <Dialog.Root
        open={Boolean(previewItem)}
        onOpenChange={(open) => {
          if (!open) setPreviewItem(null);
        }}
      >
        <Dialog.Content size="2xl">
          <Dialog.Header>
            <Dialog.Title>{previewItem?.subject || "Xem trước nội dung Email"}</Dialog.Title>
            <Dialog.Description className="mt-1">
              Tới: <strong className="text-foreground">{previewItem?.recipientEmail}</strong>
              {previewItem?.recipientName ? ` (${previewItem.recipientName})` : ""} •{" "}
              {previewItem ? getCategoryLabel(previewItem.category) : ""}
            </Dialog.Description>
          </Dialog.Header>

          {previewItem?.lastError && (
            <div className="mt-3 p-3 rounded-xl bg-destructive/10 border border-destructive/20 text-xs text-destructive">
              <strong>Lỗi gửi gần nhất:</strong> {previewItem.lastError}
            </div>
          )}

          <Tabs.Root defaultValue="html" className="mt-4 flex-1 min-h-0 flex flex-col">
            <Tabs.List>
              <Tabs.Trigger value="html">Bản HTML</Tabs.Trigger>
              <Tabs.Trigger value="text">Văn bản thuần (Plain Text)</Tabs.Trigger>
            </Tabs.List>
            <Tabs.Content value="html" className="pt-3">
              <div className="rounded-xl border border-outline-variant bg-background overflow-hidden">
                <iframe
                  title="Xem trước HTML Email"
                  sandbox=""
                  srcDoc={previewItem?.htmlBody || ""}
                  style={{ colorScheme: "light" }}
                  className="w-full h-105 bg-card"
                />
              </div>
            </Tabs.Content>
            <Tabs.Content value="text" className="pt-3">
              <pre className="p-4 rounded-xl bg-muted border border-border text-xs text-foreground whitespace-pre-wrap max-h-105 overflow-y-auto font-mono">
                {previewItem?.textBody || "(Không có nội dung văn bản thuần)"}
              </pre>
            </Tabs.Content>
          </Tabs.Root>

          <Dialog.Footer>
            <Button variant="outlined" onClick={() => setPreviewItem(null)}>
              Đóng
            </Button>
          </Dialog.Footer>
        </Dialog.Content>
      </Dialog.Root>

      {/* Test Email Dialog */}
      <Dialog.Root open={testDialogOpen} onOpenChange={setTestDialogOpen}>
        <Dialog.Content size="md">
          <Dialog.Header>
            <Dialog.Title>Gửi Email Kiểm Tra</Dialog.Title>
            <Dialog.Description>
              Gửi ngay một email chuẩn thương hiệu qua nhà cung cấp đang cấu hình để xác minh kết
              nối SMTP / API.
            </Dialog.Description>
          </Dialog.Header>
          <form onSubmit={handleSendTest} className="space-y-4 mt-4">
            <Input
              label="Email người nhận kiểm tra"
              type="email"
              value={testRecipient}
              onChange={(e) => setTestRecipient(e.target.value)}
              placeholder="admin@example.com"
              required
              disabled={testEmailMutation.isPending}
            />
            <Dialog.Footer>
              <Button
                type="button"
                variant="outlined"
                onClick={() => setTestDialogOpen(false)}
                disabled={testEmailMutation.isPending}
              >
                Hủy
              </Button>
              <Button
                type="submit"
                variant="filled"
                disabled={testEmailMutation.isPending || !testRecipient.trim()}
                leadingIcon={<Send className="size-4" aria-hidden="true" />}
              >
                {testEmailMutation.isPending ? "Đang gửi…" : "Gửi ngay"}
              </Button>
            </Dialog.Footer>
          </form>
        </Dialog.Content>
      </Dialog.Root>

      {/* Compose / Broadcast Email Dialog */}
      <Dialog.Root open={composeDialogOpen} onOpenChange={setComposeDialogOpen}>
        <Dialog.Content size="xl">
          <Dialog.Header>
            <Dialog.Title>Soạn & Gửi Email Hệ thống</Dialog.Title>
            <Dialog.Description>
              Gửi thông báo tới một danh sách email hoặc phát sóng tới nhóm người dùng của LMS AI
              Platform qua hàng đợi Outbox.
            </Dialog.Description>
          </Dialog.Header>
          <form onSubmit={handleComposeSubmit} className="space-y-4 mt-4">
            <div className="space-y-1.5">
              <span
                id="compose-audience-label"
                className="block text-sm font-medium text-foreground"
              >
                Nhóm người nhận
              </span>
              <Select.Root value={audience} onValueChange={(v) => setAudience(String(v))}>
                <Select.Trigger aria-labelledby="compose-audience-label">
                  <Select.Value>
                    {AUDIENCE_OPTIONS.find((a) => a.value === audience)?.label}
                  </Select.Value>
                </Select.Trigger>
                <Select.Content>
                  {AUDIENCE_OPTIONS.map((opt) => (
                    <Select.Item key={opt.value} value={opt.value}>
                      {opt.label}
                    </Select.Item>
                  ))}
                </Select.Content>
              </Select.Root>
            </div>

            {audience === "CUSTOM" && (
              <Textarea
                label="Danh sách Email người nhận"
                value={customEmailsText}
                onChange={(e) => setCustomEmailsText(e.target.value)}
                placeholder="hocvien1@example.com, giangvien2@example.com"
                helperText="Ngăn cách nhiều địa chỉ email bằng dấu phẩy hoặc xuống dòng."
                required
                disabled={composeMutation.isPending}
              />
            )}

            <Input
              label="Tiêu đề Email"
              value={composeSubject}
              onChange={(e) => setComposeSubject(e.target.value)}
              placeholder="Thông báo bảo trì định kỳ / Sự kiện khóa học mới…"
              required
              disabled={composeMutation.isPending}
            />

            <Textarea
              label="Nội dung thông điệp"
              value={composeContent}
              onChange={(e) => setComposeContent(e.target.value)}
              placeholder="Nhập nội dung email bạn muốn gửi tới người nhận…"
              rows={5}
              required
              disabled={composeMutation.isPending}
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Input
                label="Nhãn nút hành động (tùy chọn)"
                value={composeActionLabel}
                onChange={(e) => setComposeActionLabel(e.target.value)}
                placeholder="Ví dụ: Khám phá ngay"
                disabled={composeMutation.isPending}
              />
              <Input
                label="Đường dẫn liên kết (tùy chọn)"
                value={composeActionUrl}
                onChange={(e) => setComposeActionUrl(e.target.value)}
                placeholder="/courses hoặc https://..."
                disabled={composeMutation.isPending}
              />
            </div>

            <Dialog.Footer>
              <Button
                type="button"
                variant="outlined"
                onClick={() => setComposeDialogOpen(false)}
                disabled={composeMutation.isPending}
              >
                Hủy
              </Button>
              <Button
                type="submit"
                variant="filled"
                disabled={
                  composeMutation.isPending ||
                  !composeSubject.trim() ||
                  !composeContent.trim() ||
                  (audience === "CUSTOM" && !customEmailsText.trim())
                }
                leadingIcon={<Send className="size-4" aria-hidden="true" />}
              >
                {composeMutation.isPending ? "Đang xếp hàng gửi…" : "Đưa vào hàng đợi gửi"}
              </Button>
            </Dialog.Footer>
          </form>
        </Dialog.Content>
      </Dialog.Root>
    </div>
  );
}
