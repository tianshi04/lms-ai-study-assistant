"use client";

import { useEffect, useState, use, Suspense } from "react";
import Link from "next/link";
import { getRpcClient } from "@/lib/connect_client";
import { CatalogService, type CourseAnnouncement } from "@/gen/catalog/v1/catalog_pb";
import { useAuth } from "@/components/providers/AuthProvider";
import { Plus, User } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Surface } from "@/components/ui/Surface";
import { Input } from "@/components/ui/Input";
import { Textarea } from "@/components/ui/Textarea";
import { Progress } from "@/components/ui/Progress";
import { parsePageActionPayload, usePageAction } from "@/lib/ai_page_actions";

function InstructorAnnouncementsContent({ params }: { params: Promise<{ courseId: string }> }) {
  const { isInstructorOrAdmin } = useAuth();
  const resolvedParams = use(params);
  const courseId = resolvedParams.courseId;

  const [announcements, setAnnouncements] = useState<CourseAnnouncement[]>([]);
  const [loading, setLoading] = useState(true);
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);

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
      setMessage(null);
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
          setMessage({ type: "success", text: "Đã đăng thông báo khóa học thành công!" });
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
    setMessage(null);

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
        setMessage({ type: "success", text: "Đã đăng thông báo khóa học thành công!" });
        await refreshAnnouncements();
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Đăng thông báo thất bại.";
      setMessage({ type: "error", text: msg });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col transition-colors">
      <main className="flex-1 max-w-5xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8">
        {/* Breadcrumbs */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Link href="/studio/courses" className="hover:text-primary">
              Giảng viên
            </Link>
            <span>/</span>
            <Link href={`/studio/courses/${courseId}`} className="hover:text-primary">
              Chi tiết khóa học
            </Link>
            <span>/</span>
            <span className="font-semibold text-foreground">Thông báo khóa học</span>
          </div>

          <Link
            href={`/studio/courses/${courseId}`}
            className="text-xs font-semibold px-3 py-1.5 rounded-lg bg-muted text-muted-foreground hover:bg-muted/80 transition-colors"
          >
            Quay lại Biên soạn
          </Link>
        </div>

        {/* Page Header */}
        <div className="bg-card rounded-3xl p-6 sm:p-8 border border-border shadow-sm flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
          <div>
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-primary/10 text-primary text-xs font-extrabold uppercase mb-2">
              Course Announcements
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-foreground text-balance">
              Thông báo Khóa học
            </h1>
            <p className="text-sm text-muted-foreground mt-1">
              Gửi thông tin cập nhật, nhắc nhở hạn nộp bài và các thông điệp quan trọng tới toàn bộ
              học viên.
            </p>
          </div>
        </div>

        {message && (
          <div
            className={`p-4 rounded-2xl text-sm font-semibold flex items-center justify-between shadow-sm ${
              message.type === "success"
                ? "bg-success/10 text-success border border-success/20"
                : "bg-destructive/10 text-destructive border border-destructive/20"
            }`}
          >
            <span>{message.text}</span>
            <Button type="button" variant="text" size="sm" onClick={() => setMessage(null)}>
              Đóng
            </Button>
          </div>
        )}

        {/* Post Announcement Form */}
        {isInstructorOrAdmin && (
          <Surface variant="container" shape="2xl" className="space-y-4 p-6">
            <h2 className="text-lg font-bold text-foreground flex items-center gap-2">
              <Plus className="size-5 text-primary" aria-hidden="true" />
              Tạo Thông báo Mới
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
                  placeholder="Nhập chi tiết nội dung thông báo gửi tới học viên…"
                  required
                />
              </div>

              <div className="flex justify-end">
                <Button
                  type="button"
                  disabled={submitting}
                  onClick={() => handlePostAnnouncement()}
                  className="cursor-pointer font-bold"
                >
                  <span aria-live="polite">{submitting ? "Đang gửi…" : "Đăng Thông báo Ngay"}</span>
                </Button>
              </div>
            </div>
          </Surface>
        )}

        {/* Announcements List */}
        <div className="space-y-4 pt-4">
          <h2 className="text-lg font-bold text-foreground">
            Lịch sử Thông báo ({announcements.length})
          </h2>

          {loading ? (
            <div className="py-12 text-center text-muted-foreground flex flex-col items-center justify-center">
              <Progress.Circular size="sm" className="mx-auto mb-2" />
              <span aria-live="polite">Đang tải danh sách thông báo…</span>
            </div>
          ) : announcements.length === 0 ? (
            <Surface
              variant="low"
              shape="2xl"
              className="py-12 text-center text-muted-foreground text-sm p-6"
            >
              Chưa có thông báo nào được đăng cho khóa học này.
            </Surface>
          ) : (
            <div className="space-y-4">
              {announcements.map((ann) => (
                <Surface key={ann.id} variant="low" shape="2xl" className="space-y-3 p-6">
                  <div className="flex justify-between items-start gap-4">
                    <h3 className="font-extrabold text-base text-foreground">{ann.title}</h3>
                    <span className="text-xs font-mono text-muted-foreground flex-shrink-0">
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
