"use client";

import { useState } from "react";
import Link from "next/link";
import {
  useInstructorSpecializationsQuery,
  useDeleteSpecializationMutation,
} from "@/lib/queries/useCatalogQueries";
import type { Specialization } from "@/gen/catalog/v1/catalog_pb";
import { SpecializationFormModal } from "./modals/SpecializationFormModal";
import { PartnerLogo } from "@/components/course/PartnerLogo";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { EmptyState } from "@/components/ui/EmptyState";
import { IconButton } from "@/components/ui/IconButton";
import { Progress } from "@/components/ui/Progress";
import { useToast } from "@/components/ui/Toast";
import { usePageAction } from "@/lib/ai_page_actions";
import { Layers, Plus, Pencil, Trash2, ExternalLink, AlertTriangle } from "lucide-react";

interface SpecializationsTabProps {
  isInstructorOrAdmin: boolean;
}

export function SpecializationsTab({ isInstructorOrAdmin }: SpecializationsTabProps) {
  const toast = useToast();
  const [formOpen, setFormOpen] = useState(false);
  const [editingSpec, setEditingSpec] = useState<Specialization | null>(null);
  const [deletingTarget, setDeletingTarget] = useState<{
    id: string;
    title: string;
  } | null>(null);

  const { data: specializations = [], isLoading, refetch } = useInstructorSpecializationsQuery();
  const deleteMutation = useDeleteSpecializationMutation();

  const totalLinkedCourses = specializations.reduce(
    (sum, spec) => sum + (spec.courses?.length ?? 0),
    0,
  );

  const handleOpenCreate = () => {
    if (!isInstructorOrAdmin) {
      toast.error("Chỉ tài khoản giảng viên mới có quyền tạo chuyên ngành.");
      return;
    }
    setEditingSpec(null);
    setFormOpen(true);
  };

  usePageAction({
    id: "open-create-specialization-modal",
    label: "Mở hộp thoại tạo Lộ trình Chuyên ngành mới",
    policy: "auto",
    enabled: isInstructorOrAdmin,
    run: () => {
      handleOpenCreate();
      return "Đã mở hộp thoại tạo chuyên ngành mới.";
    },
  });

  usePageAction({
    id: "refresh-specializations",
    label: "Làm mới danh sách Chuyên ngành",
    policy: "auto",
    run: () => {
      void refetch();
      return "Đã làm mới danh sách chuyên ngành.";
    },
  });

  const handleOpenEdit = (spec: Specialization) => {
    if (!isInstructorOrAdmin) {
      toast.error("Chỉ tài khoản giảng viên mới có quyền chỉnh sửa chuyên ngành.");
      return;
    }
    setEditingSpec(spec);
    setFormOpen(true);
  };

  const handleConfirmDelete = async () => {
    if (!deletingTarget) return;
    try {
      await deleteMutation.mutateAsync({ id: deletingTarget.id });
      toast.success(`Đã xóa chuyên ngành "${deletingTarget.title}" thành công.`);
      setDeletingTarget(null);
      void refetch();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Xóa chuyên ngành thất bại.";
      toast.error(msg);
    }
  };

  return (
    <div className="space-y-5">
      {/* Single Unified Studio Header */}
      <div className="bg-card rounded-2xl px-5 py-4 border border-border/80 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1 max-w-2xl">
          <div className="flex items-center gap-2">
            <Layers className="size-5 text-primary shrink-0" aria-hidden="true" />
            <h1 className="text-xl font-bold text-foreground tracking-tight">
              Quản lý chuyên ngành
            </h1>
          </div>
          <p className="text-xs text-muted-foreground leading-relaxed">
            Gộp từ 2 khóa học đơn lẻ trở lên thành lộ trình chuyên sâu và cấp chứng chỉ chuyên ngành
            cho học viên.
          </p>
        </div>

        <div className="flex flex-wrap sm:flex-nowrap items-center gap-4 shrink-0">
          {!isLoading && (
            <dl className="flex items-center gap-4 px-1">
              <div className="min-w-0 flex flex-col-reverse">
                <dt className="text-xs text-muted-foreground">Chuyên ngành</dt>
                <dd className="text-lg font-bold text-foreground tabular-nums leading-tight">
                  {specializations.length}
                </dd>
              </div>
              <div className="min-w-0 flex flex-col-reverse">
                <dt className="text-xs text-muted-foreground">Khóa học ghép</dt>
                <dd className="text-lg font-bold text-foreground tabular-nums leading-tight">
                  {totalLinkedCourses}
                </dd>
              </div>
            </dl>
          )}

          <div className="hidden sm:block h-8 w-px bg-border/80 shrink-0" aria-hidden="true" />

          <Button
            onClick={handleOpenCreate}
            variant="filled"
            size="sm"
            className="gap-1.5 shrink-0"
          >
            <Plus className="size-4" aria-hidden="true" />
            <span>Tạo chuyên ngành</span>
          </Button>
        </div>
      </div>

      {/* Specializations List */}
      {isLoading ? (
        <div className="flex flex-col items-center justify-center py-20 text-muted-foreground">
          <Progress.Circular size="md" className="mb-3" />
          <span aria-live="polite" className="text-xs">
            Đang tải danh sách chuyên ngành…
          </span>
        </div>
      ) : specializations.length === 0 ? (
        <div className="rounded-2xl bg-card border border-border/80 py-10 px-4">
          <EmptyState
            icon={<Layers className="size-6 text-muted-foreground" aria-hidden="true" />}
            title="Chưa có chuyên ngành nào"
            description="Kết nối các khóa học của bạn thành một lộ trình học tập chuyên sâu để học viên phát triển kỹ năng bài bản và nhận chứng chỉ chuyên ngành."
            action={
              <Button onClick={handleOpenCreate} variant="filled" size="sm" className="gap-1.5">
                <Plus className="size-4" aria-hidden="true" />
                <span>Tạo chuyên ngành đầu tiên</span>
              </Button>
            }
          />
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4">
          {specializations.map((spec) => {
            const coursesList = spec.courses || [];
            const savings =
              spec.totalIndividualPrice > spec.bundlePrice
                ? spec.totalIndividualPrice - spec.bundlePrice
                : 0;
            const computedDiscount =
              spec.discountPercent > 0
                ? spec.discountPercent
                : spec.totalIndividualPrice > 0 && savings > 0
                  ? Math.round((savings / spec.totalIndividualPrice) * 100)
                  : 0;

            return (
              <section
                key={spec.id}
                className="rounded-2xl bg-card border border-border/80 p-5 transition-colors hover:border-border"
              >
                <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-5">
                  {/* Left Column: Details & Roadmap */}
                  <div className="space-y-3.5 flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <PartnerLogo
                        partnerName={spec.partnerName || "LMS AI Platform"}
                        logoUrl={spec.partnerLogoUrl}
                      />
                      <Badge variant="secondary" size="sm">
                        Chuyên ngành
                      </Badge>
                      {computedDiscount > 0 && (
                        <Badge variant="success" size="sm">
                          Giảm {computedDiscount}%
                        </Badge>
                      )}
                    </div>

                    <div className="space-y-1">
                      <h2 className="text-base sm:text-lg font-bold text-foreground leading-snug">
                        {spec.title}
                      </h2>
                      {spec.description && (
                        <p className="text-xs text-muted-foreground line-clamp-2 leading-relaxed">
                          {spec.description}
                        </p>
                      )}
                    </div>

                    {/* Courses Sequence Roadmap (flat hairline list, no card-in-card) */}
                    <div className="space-y-2 pt-1">
                      <p className="text-xs font-medium text-muted-foreground">
                        Lộ trình gồm {coursesList.length} khóa học
                      </p>

                      {coursesList.length > 0 ? (
                        <ol className="rounded-xl border border-border/70 bg-surface-container-low/40 divide-y divide-border/60 overflow-hidden">
                          {coursesList.map((c, index) => (
                            <li
                              key={c.id}
                              className="flex items-center justify-between gap-3 px-3 py-2 text-xs"
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <span className="size-5 rounded-full bg-muted text-muted-foreground font-semibold flex items-center justify-center shrink-0 tabular-nums">
                                  {index + 1}
                                </span>
                                <span className="font-medium text-foreground truncate">
                                  {c.title}
                                </span>
                              </div>
                              <span className="text-muted-foreground tabular-nums shrink-0">
                                {c.price > 0 ? `${c.price.toLocaleString("vi-VN")} đ` : "Miễn phí"}
                              </span>
                            </li>
                          ))}
                        </ol>
                      ) : (
                        <p className="text-xs text-muted-foreground italic">
                          Chưa tải được danh sách khóa học hoặc khóa học đã bị gỡ.
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Right Column: Pricing & Action Controls */}
                  <div className="flex flex-col justify-between items-start lg:items-end gap-4 shrink-0 lg:w-64 lg:border-l lg:border-border/70 lg:pl-5 pt-4 lg:pt-0 border-t border-border/70 lg:border-t-0">
                    <div className="lg:text-right space-y-1">
                      <p className="text-xs text-muted-foreground">Giá trọn gói chuyên ngành</p>
                      <div className="flex items-baseline gap-2 lg:justify-end tabular-nums">
                        <span className="text-xl font-bold text-foreground">
                          {spec.bundlePrice > 0
                            ? `${spec.bundlePrice.toLocaleString("vi-VN")} đ`
                            : "Miễn phí"}
                        </span>
                        {spec.totalIndividualPrice > spec.bundlePrice && (
                          <span className="text-xs line-through text-muted-foreground">
                            {spec.totalIndividualPrice.toLocaleString("vi-VN")} đ
                          </span>
                        )}
                      </div>

                      {savings > 0 && (
                        <p className="text-xs font-medium text-success tabular-nums">
                          Tiết kiệm {savings.toLocaleString("vi-VN")} đ
                        </p>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5 w-full lg:justify-end">
                      <IconButton
                        variant="outlined"
                        size="sm"
                        render={
                          <Link
                            href={`/specializations/${spec.id}`}
                            target="_blank"
                            rel="noopener noreferrer"
                          />
                        }
                        aria-label={`Xem trang chuyên ngành ${spec.title}`}
                        title="Xem trang chuyên ngành"
                      >
                        <ExternalLink className="size-4" aria-hidden="true" />
                      </IconButton>

                      <Button
                        type="button"
                        variant="outlined"
                        size="sm"
                        onClick={() => handleOpenEdit(spec)}
                        className="gap-1.5"
                      >
                        <Pencil className="size-3.5" aria-hidden="true" />
                        <span>Chỉnh sửa</span>
                      </Button>

                      <IconButton
                        type="button"
                        variant="outlined"
                        size="sm"
                        onClick={() => setDeletingTarget({ id: spec.id, title: spec.title })}
                        aria-label={`Xóa chuyên ngành ${spec.title}`}
                        title="Xóa chuyên ngành"
                        className="text-destructive"
                      >
                        <Trash2 className="size-4" aria-hidden="true" />
                      </IconButton>
                    </div>
                  </div>
                </div>
              </section>
            );
          })}
        </div>
      )}

      {/* Specialization Form Modal (Create / Edit) */}
      <SpecializationFormModal
        open={formOpen}
        onOpenChange={setFormOpen}
        initialData={editingSpec}
        onSuccess={() => void refetch()}
      />

      {/* Delete Confirmation Dialog */}
      <Dialog.Root
        open={Boolean(deletingTarget)}
        onOpenChange={(open) => !open && setDeletingTarget(null)}
      >
        <Dialog.Content size="md">
          <Dialog.Header>
            <div className="flex items-center gap-3">
              <div className="size-10 rounded-full bg-destructive/10 text-destructive flex items-center justify-center shrink-0">
                <AlertTriangle className="size-5" aria-hidden="true" />
              </div>
              <div>
                <Dialog.Title>Xác nhận xóa chuyên ngành</Dialog.Title>
                <Dialog.Description className="mt-1">
                  Thao tác này sẽ gỡ bỏ gói chuyên ngành khỏi hệ thống.
                </Dialog.Description>
              </div>
            </div>
          </Dialog.Header>

          <div className="py-4 text-sm text-foreground">
            Bạn có chắc chắn muốn xóa chuyên ngành{" "}
            <strong>&quot;{deletingTarget?.title}&quot;</strong>? Các khóa học đơn lẻ bên trong vẫn
            được giữ nguyên.
          </div>

          <Dialog.Footer className="pt-4 border-t border-border/70">
            <Button
              type="button"
              variant="outlined"
              size="sm"
              onClick={() => setDeletingTarget(null)}
              disabled={deleteMutation.isPending}
            >
              Hủy
            </Button>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              onClick={handleConfirmDelete}
              disabled={deleteMutation.isPending}
              className="gap-1.5"
            >
              {deleteMutation.isPending ? (
                <>
                  <Progress.Circular size="sm" />
                  <span>Đang xóa…</span>
                </>
              ) : (
                <>
                  <Trash2 className="size-4" aria-hidden="true" />
                  <span>Xóa chuyên ngành</span>
                </>
              )}
            </Button>
          </Dialog.Footer>
        </Dialog.Content>
      </Dialog.Root>
    </div>
  );
}
