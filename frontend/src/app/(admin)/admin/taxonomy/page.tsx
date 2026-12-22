"use client";

import { usePageAction } from "@/lib/ai_page_actions";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { type Category } from "@/gen/catalog/v1/catalog_pb";

import {
  useCategoriesQuery,
  useCreateCategoryMutation,
  useDeleteCategoryMutation,
} from "@/lib/query_hooks";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Surface } from "@/components/ui/Surface";
import { useAuth } from "@/components/providers/AuthProvider";
import { Select } from "@/components/ui/Select";
import { useToast } from "@/components/ui/Toast";
import { Trash2 } from "lucide-react";
import { Dialog } from "@/components/ui/Dialog";
import { PageHeader } from "@/components/ui/LayoutPrimitives";

const CategoryList = ({
  title,
  items,
  type,
  handleDelete,
  noCategoriesText,
  deleteText,
}: {
  title: string;
  items: Category[];
  type: string;
  handleDelete: (id: string, type: string) => void;
  noCategoriesText: string;
  deleteText: string;
}) => (
  <Surface variant="low" shape="2xl" className="p-6 flex-1">
    <h3 className="text-xl font-bold mb-4 text-foreground">
      {title} ({items.length})
    </h3>
    {items.length === 0 ? (
      <p className="text-muted-foreground text-sm">{noCategoriesText}</p>
    ) : (
      <ul className="space-y-2">
        {items.map((item) => (
          <li
            key={item.id}
            className="flex justify-between items-center bg-muted p-3 rounded-lg border border-border"
          >
            <div>
              <p className="font-semibold text-foreground">{item.name}</p>
              <p className="text-xs text-muted-foreground">Slug: {item.slug}</p>
            </div>
            <Button
              variant="outlined"
              className="bg-destructive/10 text-destructive border-destructive/30 hover:bg-destructive/20"
              size="sm"
              onClick={() => handleDelete(item.id, type)}
              title={deleteText}
            >
              {deleteText}
            </Button>
          </li>
        ))}
      </ul>
    )}
  </Surface>
);

export default function AdminCategoriesPage() {
  const router = useRouter();
  const { isSuperAdmin } = useAuth();
  const toast = useToast();

  const [newName, setNewName] = useState("");
  const [newType, setNewType] = useState<"SUBJECT" | "LEVEL">("SUBJECT");
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; type: string } | null>(null);

  const { data: subjects = [], refetch: refetchSubjects } = useCategoriesQuery("SUBJECT");
  const { data: levels = [], refetch: refetchLevels } = useCategoriesQuery("LEVEL");

  usePageAction({
    id: "switch-taxonomy-type",
    label: "Chọn loại danh mục cần thêm mới (SUBJECT=Chủ đề / LEVEL=Cấp độ)",
    policy: "auto",
    enabled: isSuperAdmin,
    paramsHint: "SUBJECT | LEVEL",
    run: (value) => {
      const next = (value || "").trim().toUpperCase();
      if (next === "SUBJECT" || next === "LEVEL") {
        setNewType(next);
        return next === "SUBJECT"
          ? "Đã chọn loại Chủ đề (SUBJECT)."
          : "Đã chọn loại Cấp độ (LEVEL).";
      }
      throw new Error("Loại danh mục không hợp lệ (SUBJECT hoặc LEVEL).");
    },
  });

  usePageAction({
    id: "refresh-taxonomy",
    label: "Làm mới danh sách Chủ đề và Cấp độ",
    policy: "auto",
    enabled: isSuperAdmin,
    run: () => {
      void refetchSubjects();
      void refetchLevels();
      return "Đã làm mới danh sách danh mục.";
    },
  });

  const createCategoryMutation = useCreateCategoryMutation();
  const deleteCategoryMutation = useDeleteCategoryMutation();

  if (!isSuperAdmin) {
    return <div className="p-12 text-center text-destructive font-bold">{"Từ chối truy cập"}</div>;
  }

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;

    try {
      await createCategoryMutation.mutateAsync({ name: newName, type: newType });
      setNewName("");
      if (newType === "SUBJECT") refetchSubjects();
      else refetchLevels();
      toast.success("Tạo danh mục thành công!");
    } catch (err: unknown) {
      toast.error((err as Error).message || "Không thể tạo danh mục");
    }
  };

  const handleDelete = (id: string, type: string) => {
    setDeleteTarget({ id, type });
  };

  const executeDelete = async () => {
    if (!deleteTarget) return;

    try {
      await deleteCategoryMutation.mutateAsync({ id: deleteTarget.id });
      if (deleteTarget.type === "SUBJECT") refetchSubjects();
      else refetchLevels();
      toast.success("Xóa danh mục thành công!");
    } catch (err: unknown) {
      toast.error((err as Error).message || "Không thể xoá danh mục");
    } finally {
      setDeleteTarget(null);
    }
  };

  return (
    <main className="max-w-5xl mx-auto px-6 py-12 flex-1">
      <PageHeader>
        <div>
          <PageHeader.Title>Quản lý Danh mục</PageHeader.Title>
          <PageHeader.Description>Quản lý danh mục khóa học</PageHeader.Description>
        </div>
        <PageHeader.Actions>
          <Button variant="text" size="sm" onClick={() => router.push("/admin")}>
            &larr; {"Về trang quản trị"}
          </Button>
        </PageHeader.Actions>
      </PageHeader>

      <Surface variant="container" shape="2xl" className="p-6 mb-8">
        <h2 className="text-lg font-semibold mb-4 text-foreground">{"Thêm danh mục mới"}</h2>
        <form onSubmit={handleCreate} className="flex flex-col md:flex-row gap-4 items-end">
          <div className="flex-1 w-full">
            <Input
              label="Tên danh mục"
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Nhập tên danh mục"
              required
            />
          </div>
          <div className="w-full md:w-48">
            <label className="block text-xs font-semibold text-foreground mb-1.5">
              {"Loại danh mục"}
            </label>
            <Select
              value={newType}
              onValueChange={(val) => {
                if (val) setNewType(val as "SUBJECT" | "LEVEL");
              }}
            >
              <Select.Trigger className="w-full">
                <Select.Value placeholder="Loại danh mục">
                  {newType === "SUBJECT" ? "Chủ đề" : "Cấp độ"}
                </Select.Value>
              </Select.Trigger>
              <Select.Content>
                <Select.Item value="SUBJECT">{"Chủ đề"}</Select.Item>
                <Select.Item value="LEVEL">{"Cấp độ"}</Select.Item>
              </Select.Content>
            </Select>
          </div>
          <Button
            type="submit"
            disabled={createCategoryMutation.isPending}
            className="w-full md:w-auto"
          >
            Thêm danh mục
          </Button>
        </form>
      </Surface>

      <div className="flex flex-col md:flex-row gap-6">
        <CategoryList
          title={"Danh sách chủ đề"}
          items={subjects}
          type="SUBJECT"
          handleDelete={handleDelete}
          noCategoriesText={"Chưa có danh mục"}
          deleteText={"Xoá"}
        />
        <CategoryList
          title={"Danh sách cấp độ"}
          items={levels}
          type="LEVEL"
          handleDelete={handleDelete}
          noCategoriesText={"Chưa có danh mục"}
          deleteText={"Xoá"}
        />
      </div>

      <Dialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
      >
        <Dialog.Content>
          <Dialog.Header>
            <Dialog.Icon icon={<Trash2 className="size-6 text-destructive" aria-hidden="true" />} />
            <Dialog.Title>Xác nhận xóa danh mục</Dialog.Title>
            <Dialog.Description>
              Bạn có chắc chắn muốn xóa danh mục này? Thao tác này không thể hoàn tác.
            </Dialog.Description>
          </Dialog.Header>
          <Dialog.Footer>
            <Button variant="text" onClick={() => setDeleteTarget(null)}>
              Hủy
            </Button>
            <Button
              variant="filled"
              className="bg-destructive text-destructive-foreground hover:bg-destructive-hover active:bg-destructive-active"
              onClick={executeDelete}
              disabled={deleteCategoryMutation.isPending}
            >
              Xóa danh mục
            </Button>
          </Dialog.Footer>
        </Dialog.Content>
      </Dialog>
    </main>
  );
}
