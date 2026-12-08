"use client";

import { use, useState, Suspense } from "react";
import { BookOpen, Check, Save, Users } from "lucide-react";
import { CatalogService, type Course } from "@/gen/catalog/v1/catalog_pb";
import { useQueryClient } from "@tanstack/react-query";
import { getRpcClient } from "@/lib/connect_client";
import { invalidateCourseCatalogCaches, useCourseDetailQuery } from "@/lib/query_hooks";
import { CourseCollaboratorsModal } from "@/components/course/CourseCollaboratorsModal";
import { FoundationalCoursePickerModal } from "@/app/(studio)/studio/courses/components/modals/FoundationalCoursePickerModal";
import { Surface } from "@/components/ui/Surface";
import { Input } from "@/components/ui/Input";
import { Textarea } from "@/components/ui/Textarea";
import { Switch } from "@/components/ui/Switch";
import { Button } from "@/components/ui/Button";
import { Progress } from "@/components/ui/Progress";
import { useToast } from "@/components/ui/Toast";

function CourseSettingsForm({ course, onSaved }: { course: Course; onSaved: () => void }) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const [title, setTitle] = useState(course.title || "");
  const [description, setDescription] = useState(course.description || "");
  const [partnerName, setPartnerName] = useState(course.partnerName || "");
  const [partnerLogoUrl, setPartnerLogoUrl] = useState(course.partnerLogoUrl || "");
  const [financialAidEnabled, setFinancialAidEnabled] = useState(course.financialAidEnabled);
  const [foundationalCourses, setFoundationalCourses] = useState<Course[]>([]);
  const [showFoundationalPicker, setShowFoundationalPicker] = useState(false);
  const [showCollaborators, setShowCollaborators] = useState(false);
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      toast.error("Tiêu đề khóa học không được để trống.");
      return;
    }
    setSaving(true);
    try {
      const client = getRpcClient(CatalogService);
      const foundationalIds =
        foundationalCourses.length > 0
          ? foundationalCourses.map((c) => c.id)
          : Array.from(course.foundationalCourseIds || []);
      await client.updateCourse({
        id: course.id,
        title: title.trim(),
        description: description.trim(),
        partnerName: partnerName.trim(),
        partnerLogoUrl: partnerLogoUrl.trim(),
        financialAidEnabled,
        foundationalCourseIds: foundationalIds,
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
    <div className="space-y-6">
      <Surface variant="low" shape="2xl" className="p-6 sm:p-8 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-border">
          <div>
            <h1 className="text-xl font-extrabold text-foreground">
              Thông tin &amp; Cài đặt Khóa học
            </h1>
            <p className="text-xs text-muted-foreground mt-1">
              Chỉnh sửa tiêu đề, mô tả, chính sách hỗ trợ tài chính và danh sách môn tiên quyết.
            </p>
          </div>
          <Button
            type="button"
            variant="tonal"
            size="sm"
            onClick={() => setShowCollaborators(true)}
            className="gap-2 shrink-0"
          >
            <Users className="w-4 h-4" aria-hidden="true" />
            <span>Quản lý Cộng tác viên &amp; Trợ giảng</span>
          </Button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-5">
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

          <div className="p-4 rounded-2xl bg-surface-container border border-outline-variant/60 flex items-center justify-between gap-4">
            <div>
              <p className="text-sm font-bold text-foreground">Cho phép xin Hỗ trợ Tài chính</p>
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

          <div className="p-4 rounded-2xl bg-surface-container border border-outline-variant/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <p className="text-sm font-bold text-foreground flex items-center gap-2">
                <BookOpen className="w-4 h-4 text-primary" aria-hidden="true" />
                <span>Khóa học Nền tảng (Foundational Courses)</span>
              </p>
              <p className="text-xs text-muted-foreground mt-0.5">
                Hiện có{" "}
                <strong>
                  {foundationalCourses.length || (course.foundationalCourseIds || []).length}
                </strong>{" "}
                khóa học tiên quyết được cấu hình.
              </p>
            </div>
            <Button
              type="button"
              variant="outlined"
              size="sm"
              onClick={() => setShowFoundationalPicker(true)}
            >
              Chọn môn nền tảng
            </Button>
          </div>

          <div className="flex justify-end pt-2">
            <Button type="submit" variant="filled" disabled={saving} className="gap-2">
              {saving ? (
                <Check className="w-4 h-4 animate-pulse" aria-hidden="true" />
              ) : (
                <Save className="w-4 h-4" aria-hidden="true" />
              )}
              <span>{saving ? "Đang lưu…" : "Lưu thay đổi khóa học"}</span>
            </Button>
          </div>
        </form>
      </Surface>

      <FoundationalCoursePickerModal
        open={showFoundationalPicker}
        onOpenChange={setShowFoundationalPicker}
        currentCourseId={course.id}
        selectedCourses={foundationalCourses}
        onSave={(next) => setFoundationalCourses(next)}
      />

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
    <main className="max-w-4xl mx-auto px-4 sm:px-6 py-8">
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
