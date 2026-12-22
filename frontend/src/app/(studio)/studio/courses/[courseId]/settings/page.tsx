"use client";

import { use, useState, Suspense } from "react";
import { Check, History, Save, Settings, Users } from "lucide-react";
import {
  CatalogService,
  CourseAuditAction,
  type Course,
  type CourseAuditLog,
} from "@/gen/catalog/v1/catalog_pb";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { getRpcClient } from "@/lib/connect_client";
import { invalidateCourseCatalogCaches, useCourseDetailQuery } from "@/lib/query_hooks";
import { CourseCollaboratorsModal } from "@/components/course/CourseCollaboratorsModal";
import { Badge } from "@/components/ui/Badge";
import { EmptyState } from "@/components/ui/EmptyState";
import { Input } from "@/components/ui/Input";
import { Textarea } from "@/components/ui/Textarea";
import { Switch } from "@/components/ui/Switch";
import { Button } from "@/components/ui/Button";
import { Progress } from "@/components/ui/Progress";
import { useToast } from "@/components/ui/Toast";
import { parsePageActionPayload, usePageAction } from "@/lib/ai_page_actions";

function getCourseAuditActionMeta(action: CourseAuditAction): {
  label: string;
  variant: "success" | "secondary" | "warning" | "error";
} {
  switch (action) {
    case CourseAuditAction.COLLABORATOR_JOINED:
      return { label: "Gia nhập qua lời mời", variant: "success" };
    case CourseAuditAction.COLLABORATOR_ADDED:
      return { label: "Thêm trực tiếp", variant: "secondary" };
    case CourseAuditAction.COLLABORATOR_REMOVED:
      return { label: "Rời / Bị gỡ khỏi khóa", variant: "warning" };
    default:
      return { label: "Cập nhật đội ngũ", variant: "secondary" };
  }
}

function CourseAuditLogsPanel({ courseId }: { courseId: string }) {
  const { data: logs = [], isLoading } = useQuery<CourseAuditLog[], Error>({
    queryKey: ["courseAuditLogs", courseId],
    queryFn: async () => {
      const client = getRpcClient(CatalogService);
      const res = await client.listCourseAuditLogs({ courseId });
      return res.logs || [];
    },
    enabled: Boolean(courseId),
  });

  return (
    <section className="bg-card rounded-2xl border border-border shadow-sm overflow-hidden">
      <div className="px-5 py-4 border-b border-border/70 flex items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-foreground flex items-center gap-2">
            <History className="size-4 text-primary shrink-0" aria-hidden="true" />
            <span>Nhật ký Đội ngũ Giảng dạy</span>
          </h2>
          <p className="text-xs text-muted-foreground mt-0.5">
            Lịch sử bất biến mọi thay đổi cộng tác viên và trợ giảng của khóa học.
          </p>
        </div>
        <span className="text-xs text-muted-foreground tabular-nums shrink-0">
          {logs.length} sự kiện
        </span>
      </div>

      {isLoading ? (
        <div className="py-10 flex items-center justify-center gap-2 text-muted-foreground text-xs">
          <Progress.Circular size="sm" />
          <span>Đang tải nhật ký đội ngũ…</span>
        </div>
      ) : logs.length === 0 ? (
        <div className="p-6">
          <EmptyState
            icon={<History className="size-6 text-muted-foreground" aria-hidden="true" />}
            title="Chưa có biến động đội ngũ giảng dạy"
            description="Mọi thao tác mời, thêm mới hoặc gỡ cộng tác viên/trợ giảng sẽ được ghi nhận bất biến tại đây."
          />
        </div>
      ) : (
        <div className="divide-y divide-border/60">
          {logs.map((log) => {
            const meta = getCourseAuditActionMeta(log.action);
            const timeLabel = log.createdAt
              ? new Date(log.createdAt).toLocaleString("vi-VN", {
                  day: "2-digit",
                  month: "2-digit",
                  year: "numeric",
                  hour: "2-digit",
                  minute: "2-digit",
                })
              : "";
            return (
              <div
                key={log.id}
                className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant={meta.variant} size="sm">
                      {meta.label}
                    </Badge>
                    <span className="font-semibold text-foreground">
                      {log.actorName || log.actorId}
                    </span>
                    {log.targetUserName && (
                      <span className="text-muted-foreground">
                        {"→ "}
                        <strong className="text-foreground">{log.targetUserName}</strong>
                      </span>
                    )}
                  </div>
                  {log.details && <p className="text-muted-foreground">{log.details}</p>}
                </div>
                {timeLabel && (
                  <span className="text-xs text-muted-foreground tabular-nums shrink-0">
                    {timeLabel}
                  </span>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

function CourseSettingsForm({ course, onSaved }: { course: Course; onSaved: () => void }) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const [title, setTitle] = useState(course.title || "");
  const [description, setDescription] = useState(course.description || "");
  const [partnerName, setPartnerName] = useState(course.partnerName || "");
  const [partnerLogoUrl, setPartnerLogoUrl] = useState(course.partnerLogoUrl || "");
  const [financialAidEnabled, setFinancialAidEnabled] = useState(course.financialAidEnabled);
  const [showCollaborators, setShowCollaborators] = useState(false);
  const [saving, setSaving] = useState(false);

  usePageAction({
    id: "open-course-collaborators",
    label: "Mở hộp thoại quản lý Cộng tác viên & Trợ giảng",
    policy: "auto",
    run: () => {
      setShowCollaborators(true);
      return "Đã mở hộp thoại quản lý Cộng tác viên & Trợ giảng.";
    },
  });

  usePageAction({
    id: "update-course-metadata",
    label: "Cập nhật tiêu đề và mô tả khóa học",
    policy: "confirm",
    risk: "write",
    paramsHint:
      "fields: [{ key: 'title', label: 'Tiêu đề khóa học' }, { key: 'description', label: 'Mô tả tổng quan' }]",
    enabled: !saving,
    run: async (value) => {
      const parsed = parsePageActionPayload(value);
      const nextTitle = (parsed.fields.title ?? title).trim();
      const nextDesc = (parsed.fields.description ?? description).trim();
      if (!nextTitle) throw new Error("Tiêu đề khóa học không được để trống.");
      setTitle(nextTitle);
      setDescription(nextDesc);
      setSaving(true);
      try {
        const client = getRpcClient(CatalogService);
        await client.updateCourse({
          id: course.id,
          title: nextTitle,
          description: nextDesc,
          partnerName: partnerName.trim(),
          partnerLogoUrl: partnerLogoUrl.trim(),
          financialAidEnabled,
        });
        await invalidateCourseCatalogCaches(queryClient, course.id);
        toast.success("Đã cập nhật cài đặt khóa học thành công!");
        onSaved();
        return `Đã cập nhật thông tin khóa học "${nextTitle}".`;
      } finally {
        setSaving(false);
      }
    },
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      toast.error("Tiêu đề khóa học không được để trống.");
      return;
    }
    setSaving(true);
    try {
      const client = getRpcClient(CatalogService);
      await client.updateCourse({
        id: course.id,
        title: title.trim(),
        description: description.trim(),
        partnerName: partnerName.trim(),
        partnerLogoUrl: partnerLogoUrl.trim(),
        financialAidEnabled,
      });
      await invalidateCourseCatalogCaches(queryClient, course.id);
      toast.success("Đã cập nhật cài đặt khóa học thành công!");
      onSaved();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Không thể cập nhật khóa học.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Compact Studio Header */}
      <div className="bg-card rounded-2xl px-5 py-4 border border-border shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1 max-w-2xl">
          <div className="flex items-center gap-2">
            <Settings className="size-5 text-primary shrink-0" aria-hidden="true" />
            <h1 className="text-xl font-black text-foreground tracking-tight">
              Cài đặt Khóa học &amp; Đội ngũ
            </h1>
          </div>
          <p className="text-xs text-muted-foreground leading-relaxed">
            Chỉnh sửa thông tin giới thiệu, chính sách hỗ trợ tài chính và quản lý cộng tác viên,
            trợ giảng của khóa học.
          </p>
        </div>
        <Button
          type="button"
          variant="outlined"
          size="sm"
          onClick={() => setShowCollaborators(true)}
          className="shrink-0"
        >
          <Users className="size-4" aria-hidden="true" />
          <span>Quản lý Cộng tác viên &amp; Trợ giảng</span>
        </Button>
      </div>

      <section className="bg-card rounded-2xl p-5 border border-border shadow-sm">
        <form onSubmit={handleSubmit} className="space-y-4">
          <Input
            label="Tiêu đề khóa học"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            required
          />
          <Textarea
            label="Mô tả tổng quan"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={4}
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input
              label="Tên Đơn vị / Đối tác phát hành"
              value={partnerName}
              onChange={(e) => setPartnerName(e.target.value)}
            />
            <Input
              label="URL Logo Đối tác"
              value={partnerLogoUrl}
              onChange={(e) => setPartnerLogoUrl(e.target.value)}
            />
          </div>

          <div className="p-4 rounded-xl bg-muted/60 border border-border/70 flex items-center justify-between gap-4">
            <div>
              <p className="text-sm font-semibold text-foreground">Cho phép xin Hỗ trợ Tài chính</p>
              <p className="text-xs text-muted-foreground mt-0.5">
                Học viên có thể nộp đơn học bổng 150 từ cho khóa học này.
              </p>
            </div>
            <Switch
              checked={financialAidEnabled}
              onCheckedChange={setFinancialAidEnabled}
              aria-label="Cho phép xin Hỗ trợ Tài chính"
            />
          </div>

          <div className="flex justify-end pt-3 border-t border-border/60">
            <Button type="submit" variant="filled" size="sm" disabled={saving} className="gap-1.5">
              {saving ? (
                <Check className="size-4 animate-pulse" aria-hidden="true" />
              ) : (
                <Save className="size-4" aria-hidden="true" />
              )}
              <span>{saving ? "Đang lưu…" : "Lưu thay đổi khóa học"}</span>
            </Button>
          </div>
        </form>
      </section>

      <CourseAuditLogsPanel courseId={course.id} />

      <CourseCollaboratorsModal
        isOpen={showCollaborators}
        onClose={() => setShowCollaborators(false)}
        courseId={course.id}
        courseTitle={course.title}
      />
    </div>
  );
}

function CourseSettingsContent({ params }: { params: Promise<{ courseId: string }> }) {
  const { courseId } = use(params);
  const {
    data: courseRes,
    isLoading,
    refetch,
  } = useCourseDetailQuery(courseId, {
    enabled: Boolean(courseId),
  });
  const course = courseRes?.course;

  if (isLoading || !course) {
    return (
      <div className="py-20 flex items-center justify-center gap-3 text-muted-foreground">
        <Progress.Circular size="sm" />
        <span className="text-sm">Đang tải cài đặt khóa học…</span>
      </div>
    );
  }

  return (
    <main className="max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 pb-20">
      <CourseSettingsForm key={course.id} course={course} onSaved={() => void refetch()} />
    </main>
  );
}

export default function CourseStudioSettingsPage({
  params,
}: {
  params: Promise<{ courseId: string }>;
}) {
  return (
    <Suspense
      fallback={
        <div className="py-20 flex items-center justify-center">
          <Progress.Circular size="md" />
        </div>
      }
    >
      <CourseSettingsContent params={params} />
    </Suspense>
  );
}
