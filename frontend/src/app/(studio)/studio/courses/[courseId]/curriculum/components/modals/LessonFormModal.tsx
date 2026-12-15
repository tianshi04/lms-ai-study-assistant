"use client";

import { useEffect, useState } from "react";
import { Dialog } from "@/components/ui/Dialog";
import { Input } from "@/components/ui/Input";
import { Button } from "@/components/ui/Button";

interface LessonFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (title: string, estimatedMinutes: number) => Promise<boolean>;
  initialTitle?: string;
  initialMinutes?: number;
  derivedItemsMinutes?: number;
  isEdit?: boolean;
  saving: boolean;
}

export function LessonFormModal({
  isOpen,
  onClose,
  onSubmit,
  initialTitle = "",
  initialMinutes = 15,
  derivedItemsMinutes = 0,
  isEdit = false,
  saving,
}: LessonFormModalProps) {
  const [title, setTitle] = useState(initialTitle);
  const [minutes, setMinutes] = useState(initialMinutes);
  const isAutoDerived = derivedItemsMinutes > 0;

  useEffect(() => {
    setTitle(initialTitle);
    setMinutes(derivedItemsMinutes > 0 ? derivedItemsMinutes : initialMinutes);
  }, [initialTitle, initialMinutes, derivedItemsMinutes, isOpen]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const effectiveMinutes = isAutoDerived ? derivedItemsMinutes : minutes;
    const success = await onSubmit(title, effectiveMinutes);
    if (success) {
      onClose();
    }
  };

  return (
    <Dialog
      open={isOpen}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <Dialog.Content size="md">
        <Dialog.Header>
          <Dialog.Title>{isEdit ? "Chỉnh sửa bài học" : "Thêm bài học mới"}</Dialog.Title>
        </Dialog.Header>
        <form onSubmit={handleSubmit} className="space-y-4 my-2">
          <Input
            label="Tên bài học"
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Ví dụ: 1.1 Khái niệm cơ bản về Perceptron"
            required
          />

          {isAutoDerived ? (
            <div className="px-3.5 py-2.5 rounded-xl bg-surface-container-low border border-border/70 text-xs text-muted-foreground leading-relaxed">
              Thời lượng bài học đang được tự động tính từ tổng các học liệu bên trong:{" "}
              <span className="font-semibold text-foreground tabular-nums">
                {derivedItemsMinutes} phút
              </span>
              .
            </div>
          ) : (
            <div className="space-y-1">
              <Input
                label="Thời lượng ước tính ban đầu (phút)"
                type="number"
                min={1}
                value={minutes}
                onChange={(e) => setMinutes(parseInt(e.target.value) || 1)}
                required
              />
              <p className="text-xs text-muted-foreground">
                Khi bạn thêm học liệu bên trong, thời lượng sẽ tự động cộng từ các học liệu.
              </p>
            </div>
          )}

          <Dialog.Footer>
            <Button type="button" variant="text" size="sm" onClick={onClose}>
              Hủy
            </Button>
            <Button type="submit" variant="filled" size="sm" disabled={saving}>
              {isEdit ? "Cập nhật bài học" : "Tạo bài học"}
            </Button>
          </Dialog.Footer>
        </form>
      </Dialog.Content>
    </Dialog>
  );
}
