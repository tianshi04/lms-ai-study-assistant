"use client";

import { useEffect, useMemo, useState, use, Suspense } from "react";
import { getRpcClient } from "@/lib/connect_client";
import { CatalogService, type CourseAnnouncement } from "@/gen/catalog/v1/catalog_pb";
import { useAuth } from "@/components/providers/AuthProvider";
import {
  AlertTriangle,
  BellRing,
  CheckSquare,
  Lock,
  Megaphone,
  Plus,
  Search,
  Send,
  User,
  Users,
  X,
} from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Checkbox } from "@/components/ui/Checkbox";
import { Chip } from "@/components/ui/Chip";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { Input } from "@/components/ui/Input";
import { Progress } from "@/components/ui/Progress";
import { Surface } from "@/components/ui/Surface";
import { Tabs } from "@/components/ui/Tabs";
import { Textarea } from "@/components/ui/Textarea";
import { useToast } from "@/components/ui/Toast";
import {
  useCourseDetailQuery,
  useInstructorAnalyticsQuery,
  useSendStudentReminderMutation,
  useStudentRemindersQuery,
} from "@/lib/query_hooks";
import { useInstructorCourseData } from "@/components/dashboard/instructor/hooks/useInstructorCourseData";
import { parsePageActionPayload, usePageAction } from "@/lib/ai_page_actions";

type ReminderAudiencePreset = "BEHIND" | "NOT_STARTED" | "IN_PROGRESS" | "CUSTOM";
type CustomPickerFilter = "ALL" | "BEHIND" | "NOT_STARTED" | "SELECTED";

const MAX_REMINDER_RECIPIENTS = 100;
const PICKER_PAGE_SIZE = 24;

function normalizeVi(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .trim();
}

function formatViDateTime(iso?: string): string {
  if (!iso) return "Gần đây";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "Gần đây";
  return d.toLocaleString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function InstructorAnnouncementsContent({ params }: { params: Promise<{ courseId: string }> }) {
  const { isInstructorOrAdmin } = useAuth();
  const toast = useToast();
  const resolvedParams = use(params);
  const courseId = resolvedParams.courseId;
  const [currentTimeMs] = useState(() => Date.now());

  // Tab 1: Broadcast Announcements State
  const [announcements, setAnnouncements] = useState<CourseAnnouncement[]>([]);
  const [loading, setLoading] = useState(true);
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [submitting, setSubmitting] = useState(false);

  // Tab 2: Targeted Student Reminders State
  const [audiencePreset, setAudiencePreset] = useState<ReminderAudiencePreset>("BEHIND");
  const [customSelectedIds, setCustomSelectedIds] = useState<Set<string>>(() => new Set());
  const [pickerSearch, setPickerSearch] = useState("");
  const [pickerFilter, setPickerFilter] = useState<CustomPickerFilter>("ALL");
  const [pickerVisibleLimit, setPickerVisibleLimit] = useState(PICKER_PAGE_SIZE);
  const [showAllSelectedChips, setShowAllSelectedChips] = useState(false);

  const [reminderTitle, setReminderTitle] = useState("");
  const [reminderContent, setReminderContent] = useState("");
  const [historySearch, setHistorySearch] = useState("");
  const [expandedLogIds, setExpandedLogIds] = useState<Set<string>>(() => new Set());

  const {
    data: reminders = [],
    isLoading: loadingReminders,
    isError: isRemindersError,
    error: remindersError,
    refetch: refetchReminders,
  } = useStudentRemindersQuery(courseId, {
    enabled: Boolean(courseId),
  });

  const { data: courseRes } = useCourseDetailQuery(courseId, { enabled: Boolean(courseId) });
  const { data: analytics } = useInstructorAnalyticsQuery(courseId, { enabled: Boolean(courseId) });
  const courseData = useInstructorCourseData({
    activeCourse: courseRes?.course ?? null,
    analytics,
    currentTimeMs,
  });

  const sendReminderMutation = useSendStudentReminderMutation();

  const audienceGroups = useMemo(() => {
    const allStudents = courseData.rawStudentsWithPacing;
    const behind = allStudents.filter((s) => s.pace === "BEHIND");
    const notStarted = allStudents.filter((s) => s.progressPercent <= 0);
    const inProgress = allStudents.filter((s) => s.progressPercent > 0 && s.progressPercent < 100);
    return { allStudents, behind, notStarted, inProgress };
  }, [courseData.rawStudentsWithPacing]);

  // Tra cứu học viên theo ID + phát hiện tên bị trùng trong lớp để hiển thị kèm email phân biệt
  const { studentById, duplicateNameSet } = useMemo(() => {
    const byId = new Map<string, (typeof audienceGroups.allStudents)[number]>();
    const nameCounts = new Map<string, number>();
    for (const s of audienceGroups.allStudents) {
      byId.set(s.userId, s);
      const normName = normalizeVi(s.userName || "");
      if (normName) {
        nameCounts.set(normName, (nameCounts.get(normName) || 0) + 1);
      }
    }
    const duplicates = new Set<string>();
    for (const [normName, count] of nameCounts.entries()) {
      if (count > 1) duplicates.add(normName);
    }
    return { studentById: byId, duplicateNameSet: duplicates };
  }, [audienceGroups.allStudents]);

  // Lọc danh sách học viên trong khung Chọn thủ công (hỗ trợ tìm tiếng Việt không dấu theo tên, email, mã HV)
  const filteredPickerStudents = useMemo(() => {
    const q = normalizeVi(pickerSearch);
    return audienceGroups.allStudents.filter((student) => {
      if (pickerFilter === "BEHIND" && student.pace !== "BEHIND") return false;
      if (pickerFilter === "NOT_STARTED" && student.progressPercent > 0) return false;
      if (pickerFilter === "SELECTED" && !customSelectedIds.has(student.userId)) return false;

      if (q) {
        const matchName = normalizeVi(student.userName || "").includes(q);
        const matchEmail = normalizeVi(student.userEmail || "").includes(q);
        const matchId = normalizeVi(student.userId || "").includes(q);
        if (!matchName && !matchEmail && !matchId) return false;
      }
      return true;
    });
  }, [audienceGroups.allStudents, pickerFilter, pickerSearch, customSelectedIds]);

  const visiblePickerStudents = useMemo(
    () => filteredPickerStudents.slice(0, pickerVisibleLimit),
    [filteredPickerStudents, pickerVisibleLimit],
  );

  const selectedCustomStudents = useMemo(
    () =>
      Array.from(customSelectedIds)
        .map((id) => studentById.get(id))
        .filter((s): s is NonNullable<typeof s> => Boolean(s)),
    [customSelectedIds, studentById],
  );

  const targetStudentIds = useMemo(() => {
    if (audiencePreset === "BEHIND") return audienceGroups.behind.map((s) => s.userId);
    if (audiencePreset === "NOT_STARTED") return audienceGroups.notStarted.map((s) => s.userId);
    if (audiencePreset === "IN_PROGRESS") return audienceGroups.inProgress.map((s) => s.userId);
    return Array.from(customSelectedIds);
  }, [audiencePreset, audienceGroups, customSelectedIds]);

  const isOverBatchLimit = targetStudentIds.length > MAX_REMINDER_RECIPIENTS;

  // Lọc lịch sử nhắc nhở theo tên/email người nhận, tiêu đề, nội dung hoặc người gửi
  const filteredReminders = useMemo(() => {
    const q = normalizeVi(historySearch);
    if (!q) return reminders;
    return reminders.filter((log) => {
      if (normalizeVi(log.title || "").includes(q)) return true;
      if (normalizeVi(log.content || "").includes(q)) return true;
      if (normalizeVi(log.senderName || "").includes(q)) return true;
      if (log.recipientNames.some((name) => normalizeVi(name).includes(q))) return true;
      if (
        log.recipientIds.some((rid) => {
          if (normalizeVi(rid).includes(q)) return true;
          const st = studentById.get(rid);
          return Boolean(st && normalizeVi(st.userEmail || "").includes(q));
        })
      ) {
        return true;
      }
      return false;
    });
  }, [reminders, historySearch, studentById]);

  useEffect(() => {
    let ignore = false;
    async function loadData() {
      try {
        const client = getRpcClient(CatalogService);
        const res = await client.listCourseAnnouncements({ courseId });
        if (!ignore) {
          setAnnouncements(res.announcements);
        }
      } catch (err: unknown) {
        console.error("Failed to load announcements:", err);
      } finally {
        if (!ignore) {
          setLoading(false);
        }
      }
    }
    loadData();
    return () => {
      ignore = true;
    };
  }, [courseId]);

  const refreshAnnouncements = async () => {
    try {
      const client = getRpcClient(CatalogService);
      const res = await client.listCourseAnnouncements({ courseId });
      setAnnouncements(res.announcements);
    } catch (err: unknown) {
      console.error("Failed to refresh announcements:", err);
    }
  };

  usePageAction({
    id: "publish-course-announcement",
    label: "Đăng thông báo mới cho toàn bộ học viên trong khóa học",
    policy: "confirm",
    paramsHint:
      "fields: [{ key: 'title', label: 'Tiêu đề' }, { key: 'content', label: 'Nội dung' }]",
    enabled: isInstructorOrAdmin && !submitting,
    run: async (value) => {
      const parsed = parsePageActionPayload(value);
      const nextTitle = (parsed.fields.title ?? "").trim();
      const nextContent = (parsed.fields.content ?? parsed.raw).trim();
      if (!nextTitle || !nextContent) {
        throw new Error("Cần cung cấp đầy đủ tiêu đề và nội dung thông báo.");
      }
      setSubmitting(true);
      try {
        const client = getRpcClient(CatalogService);
        const res = await client.createCourseAnnouncement({
          courseId,
          title: nextTitle,
          content: nextContent,
        });
        if (res.announcement) {
          setTitle("");
          setContent("");
          toast.success("Đã đăng thông báo khóa học thành công!");
          await refreshAnnouncements();
          return `Đã đăng thông báo "${nextTitle}" thành công.`;
        }
        return "Không thể đăng thông báo khóa học.";
      } finally {
        setSubmitting(false);
      }
    },
  });

  const handlePostAnnouncement = async (e?: React.SyntheticEvent) => {
    if (e) e.preventDefault();
    const titleInput = document.getElementById("announcementTitle") as HTMLInputElement | null;
    const contentInput = document.getElementById(
      "announcementContent",
    ) as HTMLTextAreaElement | null;
    const finalTitle = (title || titleInput?.value || "").trim();
    const finalContent = (content || contentInput?.value || "").trim();

    if (!finalTitle || !finalContent) return;

    setSubmitting(true);

    try {
      const client = getRpcClient(CatalogService);
      const res = await client.createCourseAnnouncement({
        courseId,
        title: finalTitle,
        content: finalContent,
      });

      if (res.announcement) {
        setTitle("");
        setContent("");
        if (titleInput) titleInput.value = "";
        if (contentInput) contentInput.value = "";
        toast.success("Đã đăng thông báo khóa học thành công!");
        await refreshAnnouncements();
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Đăng thông báo thất bại.";
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const handleSendTargetedReminder = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTitle = reminderTitle.trim();
    const cleanContent = reminderContent.trim();
    if (!cleanTitle || !cleanContent) {
      toast.error("Vui lòng nhập đầy đủ tiêu đề và nội dung nhắc nhở.");
      return;
    }
    if (targetStudentIds.length === 0) {
      toast.warning("Chưa có học viên nào trong nhóm đối tượng đã chọn.");
      return;
    }
    if (isOverBatchLimit) {
      toast.error(
        `Mỗi lần gửi tối đa ${MAX_REMINDER_RECIPIENTS} học viên. Vui lòng chọn thủ công theo đợt hoặc dùng Thông báo toàn khóa.`,
      );
      return;
    }

    try {
      const res = await sendReminderMutation.mutateAsync({
        courseId,
        studentIds: targetStudentIds,
        title: cleanTitle,
        content: cleanContent,
      });
      setReminderTitle("");
      setReminderContent("");
      if (audiencePreset === "CUSTOM") {
        setCustomSelectedIds(new Set());
      }
      toast.success(`Đã gửi nhắc nhở tới ${res.sentCount} học viên và lưu vào lịch sử!`);
      await refetchReminders();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Không thể gửi nhắc nhở học viên.");
    }
  };

  const toggleCustomStudent = (userId: string) => {
    setCustomSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(userId)) {
        next.delete(userId);
      } else {
        if (next.size >= MAX_REMINDER_RECIPIENTS) {
          toast.warning(`Mỗi lần gửi nhắc nhở chọn tối đa ${MAX_REMINDER_RECIPIENTS} học viên.`);
          return prev;
        }
        next.add(userId);
      }
      return next;
    });
  };

  const handleSelectFilteredStudents = () => {
    setCustomSelectedIds((prev) => {
      const next = new Set(prev);
      let reachedCap = false;
      for (const s of filteredPickerStudents) {
        if (next.size >= MAX_REMINDER_RECIPIENTS) {
          reachedCap = true;
          break;
        }
        next.add(s.userId);
      }
      if (reachedCap) {
        toast.info(`Đã chọn tối đa ${MAX_REMINDER_RECIPIENTS} học viên cho đợt gửi này.`);
      }
      return next;
    });
  };

  const toggleExpandRecipients = (logId: string) => {
    setExpandedLogIds((prev) => {
      const next = new Set(prev);
      if (next.has(logId)) {
        next.delete(logId);
      } else {
        next.add(logId);
      }
      return next;
    });
  };

  return (
    <div className="bg-background text-foreground flex flex-col transition-colors">
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 pb-20 space-y-5">
        {/* Compact Studio Header */}
        <div className="bg-card rounded-2xl px-5 py-4 border border-border shadow-sm flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
          <div className="space-y-0.5">
            <div className="flex items-center gap-2">
              <Megaphone className="size-5 text-primary shrink-0" aria-hidden="true" />
              <h1 className="text-xl font-black text-foreground tracking-tight">
                Thông báo &amp; Nhắc nhở Khóa học
              </h1>
            </div>
            <p className="text-xs text-muted-foreground">
              Gửi thông báo chung tới toàn bộ lớp hoặc gửi nhắc nhở riêng cho từng nhóm học viên kèm
              lịch sử theo dõi đầy đủ.
            </p>
          </div>
        </div>

        <Tabs defaultValue="broadcast" className="space-y-5">
          <Tabs.List className="flex-wrap">
            <Tabs.Trigger value="broadcast">
              <Megaphone className="size-4" aria-hidden="true" />
              <span>Thông báo toàn khóa</span>
              <Badge variant="muted" size="sm">
                {announcements.length}
              </Badge>
            </Tabs.Trigger>
            <Tabs.Trigger value="reminders">
              <BellRing className="size-4" aria-hidden="true" />
              <span>Lịch sử nhắc nhở (Cá nhân / Nhóm)</span>
              <Badge variant="primary" size="sm">
                {reminders.length}
              </Badge>
            </Tabs.Trigger>
          </Tabs.List>

          {/* TAB 1: BROADCAST ANNOUNCEMENTS */}
          <Tabs.Content value="broadcast" className="space-y-5">
            {isInstructorOrAdmin && (
              <Surface variant="container" shape="2xl" padding="md" className="space-y-4">
                <h2 className="text-base font-bold text-foreground flex items-center gap-2">
                  <Plus className="size-4 text-primary" aria-hidden="true" />
                  Tạo Thông báo Toàn khóa
                </h2>

                <div className="space-y-4">
                  <div>
                    <label
                      htmlFor="announcementTitle"
                      className="block text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-1"
                    >
                      Tiêu đề thông báo *
                    </label>
                    <Input
                      id="announcementTitle"
                      type="text"
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      placeholder="Ví dụ: Cập nhật hạn nộp bài tập Tuần 2 & Lịch livestream hỏi đáp"
                      required
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="announcementContent"
                      className="block text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-1"
                    >
                      Nội dung chi tiết *
                    </label>
                    <Textarea
                      id="announcementContent"
                      rows={4}
                      value={content}
                      onChange={(e) => setContent(e.target.value)}
                      placeholder="Nhập chi tiết nội dung thông báo gửi tới toàn bộ học viên trong khóa…"
                      required
                    />
                  </div>

                  <div className="flex justify-end">
                    <Button
                      type="button"
                      variant="filled"
                      size="sm"
                      disabled={submitting}
                      onClick={() => handlePostAnnouncement()}
                    >
                      <span aria-live="polite">
                        {submitting ? "Đang gửi…" : "Đăng Thông báo Ngay"}
                      </span>
                    </Button>
                  </div>
                </div>
              </Surface>
            )}

            <div className="space-y-4">
              <h2 className="text-base font-bold text-foreground">
                Lịch sử Thông báo ({announcements.length})
              </h2>

              {loading ? (
                <div className="py-12 text-center text-muted-foreground flex flex-col items-center justify-center">
                  <Progress.Circular size="sm" className="mx-auto mb-2" />
                  <span aria-live="polite">Đang tải danh sách thông báo…</span>
                </div>
              ) : announcements.length === 0 ? (
                <EmptyState
                  icon={<Megaphone className="size-6 text-muted-foreground" aria-hidden="true" />}
                  title="Chưa có thông báo toàn khóa nào"
                  description="Các thông báo bạn đăng cho toàn bộ học viên trong khóa học này sẽ được lưu trữ tại đây."
                />
              ) : (
                <div className="space-y-4">
                  {announcements.map((ann) => (
                    <Surface
                      key={ann.id}
                      variant="low"
                      shape="2xl"
                      padding="md"
                      className="space-y-3"
                    >
                      <div className="flex justify-between items-start gap-4">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h3 className="font-extrabold text-base text-foreground">{ann.title}</h3>
                          <Badge variant="secondary" size="sm">
                            Toàn bộ lớp
                          </Badge>
                        </div>
                        <span className="text-xs font-mono text-muted-foreground shrink-0">
                          {ann.createdAt
                            ? new Date(ann.createdAt).toLocaleDateString("vi-VN")
                            : "Gần đây"}
                        </span>
                      </div>

                      <p className="text-sm text-muted-foreground whitespace-pre-wrap leading-relaxed">
                        {ann.content}
                      </p>

                      <div className="pt-3 border-t border-border flex items-center gap-2 text-xs text-muted-foreground">
                        <User className="size-4 text-primary" aria-hidden="true" />
                        <span>
                          Người đăng: <strong>{ann.authorName}</strong>
                        </span>
                      </div>
                    </Surface>
                  ))}
                </div>
              )}
            </div>
          </Tabs.Content>

          {/* TAB 2: TARGETED STUDENT REMINDERS HISTORY & SENDER */}
          <Tabs.Content value="reminders" className="space-y-5">
            <div className="p-3.5 rounded-2xl bg-surface-container-low border border-outline-variant/60 flex items-start gap-2.5 text-xs text-muted-foreground">
              <Lock className="size-4 text-primary shrink-0 mt-0.5" aria-hidden="true" />
              <span>
                <strong className="text-foreground">Lịch sử nội bộ cho Giảng viên:</strong> Mọi lời
                nhắc gửi riêng cho cá nhân hoặc nhóm học viên (từ tab <strong>Học viên</strong>,{" "}
                <strong>Sổ điểm</strong> hoặc biểu mẫu bên dưới) được lưu riêng tại đây và chỉ gửi
                tới đúng người nhận, không hiển thị công khai cho cả lớp.
              </span>
            </div>

            {/* Targeted Reminder Composer */}
            {isInstructorOrAdmin && (
              <Surface variant="container" shape="2xl" padding="md" className="space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <h2 className="text-base font-bold text-foreground flex items-center gap-2">
                    <Send className="size-4 text-primary" aria-hidden="true" />
                    Gửi Nhắc nhở theo Nhóm Học viên
                  </h2>
                  <Badge variant={isOverBatchLimit ? "destructive" : "primary"} size="sm">
                    Đang chọn: {targetStudentIds.length} / {MAX_REMINDER_RECIPIENTS} học viên
                  </Badge>
                </div>

                <form onSubmit={handleSendTargetedReminder} className="space-y-4">
                  <div className="space-y-2">
                    <span className="block text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                      Nhóm học viên nhận nhắc nhở
                    </span>
                    <div className="flex flex-wrap items-center gap-2">
                      <Chip
                        variant="filter"
                        selected={audiencePreset === "BEHIND"}
                        onClick={() => setAudiencePreset("BEHIND")}
                      >
                        Chậm tiến độ ({audienceGroups.behind.length})
                      </Chip>
                      <Chip
                        variant="filter"
                        selected={audiencePreset === "NOT_STARTED"}
                        onClick={() => setAudiencePreset("NOT_STARTED")}
                      >
                        Chưa bắt đầu ({audienceGroups.notStarted.length})
                      </Chip>
                      <Chip
                        variant="filter"
                        selected={audiencePreset === "IN_PROGRESS"}
                        onClick={() => setAudiencePreset("IN_PROGRESS")}
                      >
                        Đang học ({audienceGroups.inProgress.length})
                      </Chip>
                      <Chip
                        variant="filter"
                        selected={audiencePreset === "CUSTOM"}
                        onClick={() => setAudiencePreset("CUSTOM")}
                      >
                        Chọn thủ công ({customSelectedIds.size})
                      </Chip>
                    </div>
                  </div>

                  {isOverBatchLimit && (
                    <div className="p-3.5 rounded-xl bg-warning/10 border border-warning/30 text-warning-text text-xs flex items-start gap-2.5">
                      <AlertTriangle className="size-4 shrink-0 mt-0.5" aria-hidden="true" />
                      <span>
                        Nhóm này có <strong>{targetStudentIds.length} học viên</strong>, vượt giới
                        hạn tối đa <strong>{MAX_REMINDER_RECIPIENTS} học viên/lần gửi</strong>. Hãy
                        chuyển sang <strong>Chọn thủ công</strong> để lọc và chia đợt gửi, hoặc dùng
                        tab <strong>Thông báo toàn khóa</strong> nếu muốn gửi toàn bộ lớp.
                      </span>
                    </div>
                  )}

                  {audiencePreset === "CUSTOM" && (
                    <div className="p-4 rounded-2xl bg-card border border-border space-y-3">
                      {/* Thanh tìm kiếm & lọc trong khung Chọn thủ công */}
                      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
                        <div className="flex-1 min-w-0">
                          <Input
                            type="text"
                            value={pickerSearch}
                            onChange={(e) => {
                              setPickerSearch(e.target.value);
                              setPickerVisibleLimit(PICKER_PAGE_SIZE);
                            }}
                            placeholder="Tìm theo họ tên (không dấu), email hoặc mã học viên…"
                            startAdornment={<Search className="size-4" aria-hidden="true" />}
                          />
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                          <Chip
                            variant="filter"
                            selected={pickerFilter === "ALL"}
                            onClick={() => {
                              setPickerFilter("ALL");
                              setPickerVisibleLimit(PICKER_PAGE_SIZE);
                            }}
                          >
                            Tất cả ({audienceGroups.allStudents.length})
                          </Chip>
                          <Chip
                            variant="filter"
                            selected={pickerFilter === "BEHIND"}
                            onClick={() => {
                              setPickerFilter("BEHIND");
                              setPickerVisibleLimit(PICKER_PAGE_SIZE);
                            }}
                          >
                            Chậm ({audienceGroups.behind.length})
                          </Chip>
                          <Chip
                            variant="filter"
                            selected={pickerFilter === "NOT_STARTED"}
                            onClick={() => {
                              setPickerFilter("NOT_STARTED");
                              setPickerVisibleLimit(PICKER_PAGE_SIZE);
                            }}
                          >
                            Chưa học ({audienceGroups.notStarted.length})
                          </Chip>
                          <Chip
                            variant="filter"
                            selected={pickerFilter === "SELECTED"}
                            onClick={() => {
                              setPickerFilter("SELECTED");
                              setPickerVisibleLimit(PICKER_PAGE_SIZE);
                            }}
                          >
                            Đã chọn ({customSelectedIds.size})
                          </Chip>
                        </div>
                      </div>

                      {/* Thanh thao tác chọn nhanh & đếm kết quả */}
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-border/60 text-xs">
                        <span className="text-muted-foreground">
                          Khớp{" "}
                          <strong className="text-foreground">
                            {filteredPickerStudents.length}
                          </strong>{" "}
                          / {audienceGroups.allStudents.length} học viên
                        </span>
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {filteredPickerStudents.length > 0 && (
                            <Button
                              type="button"
                              variant="outlined"
                              size="xs"
                              onClick={handleSelectFilteredStudents}
                            >
                              <CheckSquare className="size-3.5" aria-hidden="true" />
                              <span>
                                Chọn kết quả lọc (
                                {Math.min(filteredPickerStudents.length, MAX_REMINDER_RECIPIENTS)})
                              </span>
                            </Button>
                          )}
                          {customSelectedIds.size > 0 && (
                            <Button
                              type="button"
                              variant="text"
                              size="xs"
                              onClick={() => setCustomSelectedIds(new Set())}
                            >
                              <X className="size-3.5" aria-hidden="true" />
                              <span>Bỏ chọn tất cả</span>
                            </Button>
                          )}
                        </div>
                      </div>

                      {/* Dải thẻ người nhận đã chọn (luôn nhìn thấy dù đang tìm kiếm người khác) */}
                      {selectedCustomStudents.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5 p-2.5 rounded-xl bg-surface-container-low border border-outline-variant/50">
                          <span className="text-xs font-semibold text-muted-foreground mr-1">
                            Đã chọn:
                          </span>
                          {(showAllSelectedChips
                            ? selectedCustomStudents
                            : selectedCustomStudents.slice(0, 8)
                          ).map((st) => {
                            const isDup = duplicateNameSet.has(normalizeVi(st.userName || ""));
                            const chipText =
                              isDup && st.userEmail
                                ? `${st.userName} (${st.userEmail})`
                                : st.userName;
                            return (
                              <Chip
                                key={`sel-${st.userId}`}
                                variant="input"
                                onRemove={() => toggleCustomStudent(st.userId)}
                                removeAriaLabel={`Bỏ chọn ${st.userName}`}
                                title={`${st.userName}${st.userEmail ? ` — ${st.userEmail}` : ""}`}
                              >
                                {chipText}
                              </Chip>
                            );
                          })}
                          {selectedCustomStudents.length > 8 && (
                            <Button
                              type="button"
                              variant="text"
                              size="xs"
                              onClick={() => setShowAllSelectedChips((v) => !v)}
                            >
                              {showAllSelectedChips
                                ? "Thu gọn"
                                : `+${selectedCustomStudents.length - 8} học viên khác`}
                            </Button>
                          )}
                        </div>
                      )}

                      {/* Danh sách Checkbox 2 dòng (Tên + % tiến độ + Email để phân biệt trùng tên) & phân trang nhẹ */}
                      {filteredPickerStudents.length === 0 ? (
                        <div className="py-6 text-center text-xs text-muted-foreground space-y-2">
                          <p>Không tìm thấy học viên nào khớp với điều kiện lọc hiện tại.</p>
                          {(pickerSearch || pickerFilter !== "ALL") && (
                            <Button
                              type="button"
                              variant="outlined"
                              size="xs"
                              onClick={() => {
                                setPickerSearch("");
                                setPickerFilter("ALL");
                              }}
                            >
                              Xóa bộ lọc tìm kiếm
                            </Button>
                          )}
                        </div>
                      ) : (
                        <div className="space-y-3">
                          <div className="max-h-72 overflow-y-auto pr-1 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                            {visiblePickerStudents.map((student) => {
                              const isChecked = customSelectedIds.has(student.userId);
                              const isDup = duplicateNameSet.has(
                                normalizeVi(student.userName || ""),
                              );
                              return (
                                <div
                                  key={student.userId}
                                  className={
                                    isChecked
                                      ? "p-2 rounded-xl bg-primary/5 border border-primary/40"
                                      : "p-2 rounded-xl bg-surface-container-low border border-outline-variant/40"
                                  }
                                >
                                  <Checkbox
                                    id={`rem-stu-${student.userId}`}
                                    checked={isChecked}
                                    onCheckedChange={() => toggleCustomStudent(student.userId)}
                                    label={
                                      <span className="flex items-center justify-between gap-1.5 min-w-0">
                                        <span className="truncate font-semibold">
                                          {student.userName || "Học viên"}
                                        </span>
                                        <span className="text-xs font-mono text-muted-foreground shrink-0">
                                          {Math.round(student.progressPercent)}%
                                        </span>
                                      </span>
                                    }
                                    description={
                                      <span
                                        className="flex items-center gap-1.5 min-w-0"
                                        title={student.userEmail || student.userId}
                                      >
                                        <span className="truncate font-mono">
                                          {student.userEmail || student.userId}
                                        </span>
                                        {isDup && (
                                          <span className="text-warning-text font-semibold shrink-0">
                                            · Trùng tên
                                          </span>
                                        )}
                                      </span>
                                    }
                                  />
                                </div>
                              );
                            })}
                          </div>

                          {filteredPickerStudents.length > visiblePickerStudents.length && (
                            <div className="flex items-center justify-between pt-2 border-t border-border/60 text-xs text-muted-foreground">
                              <span>
                                Đang hiển thị {visiblePickerStudents.length} /{" "}
                                {filteredPickerStudents.length} học viên
                              </span>
                              <Button
                                type="button"
                                variant="outlined"
                                size="xs"
                                onClick={() =>
                                  setPickerVisibleLimit((prev) => prev + PICKER_PAGE_SIZE)
                                }
                              >
                                Xem thêm{" "}
                                {Math.min(
                                  PICKER_PAGE_SIZE,
                                  filteredPickerStudents.length - visiblePickerStudents.length,
                                )}{" "}
                                học viên
                              </Button>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  <Input
                    label="Tiêu đề lời nhắc *"
                    type="text"
                    value={reminderTitle}
                    onChange={(e) => setReminderTitle(e.target.value)}
                    placeholder="Ví dụ: Nhắc nhở hoàn thành bài học Tuần 2 trước hạn"
                    required
                  />

                  <Textarea
                    label="Nội dung nhắc nhở *"
                    rows={3}
                    value={reminderContent}
                    onChange={(e) => setReminderContent(e.target.value)}
                    placeholder="Nhập lời nhắn động viên hoặc nhắc hạn nộp bài gửi tới nhóm học viên đã chọn…"
                    required
                  />

                  <div className="flex justify-end">
                    <Button
                      type="submit"
                      variant="filled"
                      size="sm"
                      disabled={
                        sendReminderMutation.isPending ||
                        targetStudentIds.length === 0 ||
                        isOverBatchLimit ||
                        !reminderTitle.trim() ||
                        !reminderContent.trim()
                      }
                    >
                      <Send className="size-3.5" aria-hidden="true" />
                      <span>
                        {sendReminderMutation.isPending
                          ? "Đang gửi…"
                          : `Gửi nhắc nhở (${targetStudentIds.length} học viên)`}
                      </span>
                    </Button>
                  </div>
                </form>
              </Surface>
            )}

            {/* Reminder History List + Search */}
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <h2 className="text-base font-bold text-foreground">
                  Lịch sử Nhắc nhở đã gửi (
                  {historySearch.trim()
                    ? `${filteredReminders.length}/${reminders.length}`
                    : reminders.length}
                  )
                </h2>
                {reminders.length > 0 && (
                  <div className="w-full sm:w-80">
                    <Input
                      type="text"
                      value={historySearch}
                      onChange={(e) => setHistorySearch(e.target.value)}
                      placeholder="Tìm theo tên/email người nhận, tiêu đề…"
                      startAdornment={<Search className="size-4" aria-hidden="true" />}
                    />
                  </div>
                )}
              </div>

              {loadingReminders ? (
                <div className="py-12 text-center text-muted-foreground flex flex-col items-center justify-center">
                  <Progress.Circular size="sm" className="mx-auto mb-2" />
                  <span aria-live="polite">Đang tải lịch sử nhắc nhở…</span>
                </div>
              ) : isRemindersError ? (
                <ErrorState
                  title="Không thể tải lịch sử nhắc nhở"
                  description={remindersError?.message || "Đã xảy ra lỗi khi kết nối máy chủ."}
                  onRetry={() => void refetchReminders()}
                />
              ) : reminders.length === 0 ? (
                <EmptyState
                  icon={<BellRing className="size-6 text-muted-foreground" aria-hidden="true" />}
                  title="Chưa có lịch sử nhắc nhở nào"
                  description="Khi bạn gửi lời nhắc tới 1 học viên hoặc một nhóm học viên cần hỗ trợ, nhật ký gửi sẽ tự động lưu tại đây."
                />
              ) : filteredReminders.length === 0 ? (
                <EmptyState
                  icon={<Search className="size-6 text-muted-foreground" aria-hidden="true" />}
                  title="Không tìm thấy lịch sử nhắc nhở phù hợp"
                  description={`Không có lần gửi nào khớp với từ khóa "${historySearch}".`}
                  action={
                    <Button
                      type="button"
                      variant="outlined"
                      size="sm"
                      onClick={() => setHistorySearch("")}
                    >
                      Xóa tìm kiếm
                    </Button>
                  }
                />
              ) : (
                <div className="space-y-4">
                  {filteredReminders.map((log) => {
                    const recipientEntries = (
                      log.recipientIds.length > 0
                        ? log.recipientIds
                        : log.recipientNames.map((_, idx) => String(idx))
                    ).map((rid, idx) => {
                      const rawName =
                        log.recipientNames[idx] || studentById.get(rid)?.userName || rid;
                      const email = studentById.get(rid)?.userEmail || "";
                      return { id: rid, name: rawName, email };
                    });

                    // Kiểm tra trùng tên ngay trong danh sách người nhận của log hoặc toàn lớp
                    const localNameCounts = new Map<string, number>();
                    for (const entry of recipientEntries) {
                      const norm = normalizeVi(entry.name);
                      localNameCounts.set(norm, (localNameCounts.get(norm) || 0) + 1);
                    }

                    const isExpanded = expandedLogIds.has(log.id) || Boolean(historySearch.trim());
                    const visibleEntries = isExpanded
                      ? recipientEntries
                      : recipientEntries.slice(0, 6);
                    const hiddenCount = Math.max(
                      0,
                      recipientEntries.length - visibleEntries.length,
                    );

                    return (
                      <Surface
                        key={log.id}
                        variant="low"
                        shape="2xl"
                        padding="md"
                        className="space-y-3"
                      >
                        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                          <div className="flex items-center gap-2 flex-wrap">
                            <h3 className="font-extrabold text-base text-foreground">
                              {log.title}
                            </h3>
                            <Badge variant="warning" size="sm">
                              <Users className="size-3" aria-hidden="true" />
                              <span>{log.recipientCount} học viên nhận</span>
                            </Badge>
                          </div>
                          <span className="text-xs font-mono text-muted-foreground shrink-0">
                            {formatViDateTime(log.createdAt)}
                          </span>
                        </div>

                        <p className="text-sm text-muted-foreground whitespace-pre-wrap leading-relaxed">
                          {log.content}
                        </p>

                        {/* Recipient List (hiển thị kèm email nếu trùng tên + tooltip đầy đủ) */}
                        {recipientEntries.length > 0 && (
                          <div className="flex flex-wrap items-center gap-1.5 pt-1">
                            <span className="text-xs font-semibold text-muted-foreground mr-1">
                              Người nhận:
                            </span>
                            {visibleEntries.map((entry, idx) => {
                              const norm = normalizeVi(entry.name);
                              const showEmail =
                                Boolean(entry.email) &&
                                ((localNameCounts.get(norm) || 0) > 1 ||
                                  duplicateNameSet.has(norm));
                              return (
                                <Badge
                                  key={`${log.id}-r-${entry.id}-${idx}`}
                                  variant="outlined"
                                  size="sm"
                                  title={
                                    entry.email ? `${entry.name} — ${entry.email}` : entry.name
                                  }
                                >
                                  {showEmail ? `${entry.name} (${entry.email})` : entry.name}
                                </Badge>
                              );
                            })}
                            {hiddenCount > 0 && (
                              <Button
                                type="button"
                                variant="text"
                                size="xs"
                                onClick={() => toggleExpandRecipients(log.id)}
                              >
                                +{hiddenCount} học viên khác
                              </Button>
                            )}
                            {expandedLogIds.has(log.id) &&
                              !historySearch.trim() &&
                              recipientEntries.length > 6 && (
                                <Button
                                  type="button"
                                  variant="text"
                                  size="xs"
                                  onClick={() => toggleExpandRecipients(log.id)}
                                >
                                  Thu gọn
                                </Button>
                              )}
                          </div>
                        )}

                        <div className="pt-3 border-t border-border flex items-center gap-2 text-xs text-muted-foreground">
                          <User className="size-4 text-primary" aria-hidden="true" />
                          <span>
                            Người gửi: <strong>{log.senderName || "Giảng viên"}</strong>
                          </span>
                        </div>
                      </Surface>
                    );
                  })}
                </div>
              )}
            </div>
          </Tabs.Content>
        </Tabs>
      </main>
    </div>
  );
}

export default function InstructorAnnouncementsPage({
  params,
}: {
  params: Promise<{ courseId: string }>;
}) {
  return (
    <Suspense
      fallback={
        <div className="py-12 text-center text-muted-foreground animate-pulse">
          Đang tải thông báo khóa học…
        </div>
      }
    >
      <InstructorAnnouncementsContent params={params} />
    </Suspense>
  );
}
