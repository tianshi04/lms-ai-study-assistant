"use client";

import * as React from "react";
import { ArrowRight, Bell, BookOpen, Plus, Search, Sparkles, Trash2 } from "lucide-react";
import { ThemeToggle } from "@/components/providers/ThemeToggle";
import { Accordion } from "@/components/ui/Accordion";
import { AlertDialog } from "@/components/ui/AlertDialog";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Checkbox } from "@/components/ui/Checkbox";
import { Dialog } from "@/components/ui/Dialog";
import { Drawer } from "@/components/ui/Drawer";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { Input } from "@/components/ui/Input";
import { Popover } from "@/components/ui/Popover";
import { Select } from "@/components/ui/Select";
import { Skeleton } from "@/components/ui/Skeleton";
import { Switch } from "@/components/ui/Switch";
import { Tabs } from "@/components/ui/Tabs";
import { useToast } from "@/components/ui/Toast";
import { Tooltip } from "@/components/ui/Tooltip";

const COLOR_SWATCHES = [
  { name: "Primary", bg: "bg-primary", fg: "text-on-primary", note: "Primary CTA" },
  {
    name: "Secondary Container",
    bg: "bg-secondary-container",
    fg: "text-on-secondary-container",
    note: "Tonal action",
  },
  { name: "Success", bg: "bg-success", fg: "text-success-foreground", note: "WCAG AA" },
  {
    name: "Warning (Solid)",
    bg: "bg-warning",
    fg: "text-warning-foreground",
    note: "Dark text AAA",
  },
  {
    name: "Warning (Subtle)",
    bg: "bg-warning/15 border border-warning/30",
    fg: "text-warning-text",
    note: "WCAG AAA >=6.4:1",
  },
  {
    name: "Destructive",
    bg: "bg-destructive",
    fg: "text-destructive-foreground",
    note: "Danger / Error",
  },
];

export function DesignSystemShowcaseClient() {
  const { toast } = useToast();
  const [selectVal, setSelectVal] = React.useState("newest");
  const [checked, setChecked] = React.useState(true);
  const [switchOn, setSwitchOn] = React.useState(true);

  return (
    <main className="min-h-screen bg-background text-foreground">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-10">
        {/* Header */}
        <header className="flex flex-wrap items-center justify-between gap-4 pb-6 border-b border-border">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Badge variant="primary" size="sm">
                DEV ONLY
              </Badge>
              <span className="text-caption text-muted-foreground font-mono">
                docs/10_design_system.md
              </span>
            </div>
            <h1 className="text-page-title text-foreground">LMS Design System Showcase</h1>
            <p className="text-body text-muted-foreground">
              Không gian kiểm thử trực quan toàn bộ Token, Typography tiếng Việt, Primitives và
              Motion chuẩn Base UI.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-caption text-muted-foreground">Đổi giao diện:</span>
            <ThemeToggle />
          </div>
        </header>

        {/* 1. Colors & WCAG */}
        <section className="space-y-4">
          <h2 className="text-section-title">1. Màu sắc &amp; Chuẩn tương phản WCAG</h2>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            {COLOR_SWATCHES.map((s) => (
              <div key={s.name} className={`rounded-2xl p-4 space-y-1 ${s.bg} ${s.fg}`}>
                <div className="text-sm font-bold">{s.name}</div>
                <div className="text-caption opacity-85">{s.note}</div>
              </div>
            ))}
          </div>
        </section>

        {/* 2. Vietnamese Typography */}
        <section className="space-y-4">
          <h2 className="text-section-title">2. Hệ thống Typography (Be Vietnam Pro — Sàn 12px)</h2>
          <Card variant="outlined" className="space-y-3">
            <div className="text-hero">text-hero — Học trực tuyến có lộ trình</div>
            <div className="text-page-title">text-page-title — Quản lý Khóa học Giảng dạy</div>
            <div className="text-section-title">
              text-section-title — Đề cương &amp; Bài tập chấm điểm
            </div>
            <div className="text-card-title">
              text-card-title — Kiến trúc Modular Monolith &amp; DDD
            </div>
            <p className="text-body text-muted-foreground">
              text-body (14px) — Nền tảng học tập trực tuyến thông minh tích hợp trợ lý AI và chứng
              chỉ xác minh OpenBadges 2.0.
            </p>
            <p className="text-caption text-muted-foreground">
              text-caption (12px sàn tối thiểu) — Cập nhật lúc 21:00 • 8 Tuần học • Bản nháp • Chờ
              kiểm duyệt học bổng
            </p>
          </Card>
        </section>

        {/* 3. Buttons & Badges */}
        <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <Card variant="outlined" className="space-y-4">
            <h2 className="text-section-title">3. Button Scale &amp; Variants</h2>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="filled"
                leadingIcon={<Plus className="w-4 h-4" aria-hidden="true" />}
              >
                Filled
              </Button>
              <Button
                variant="tonal"
                trailingIcon={<ArrowRight className="w-4 h-4" aria-hidden="true" />}
              >
                Tonal
              </Button>
              <Button variant="outlined">Outlined</Button>
              <Button variant="ghost">Ghost</Button>
              <Button variant="text">Text</Button>
              <Button
                variant="destructive"
                leadingIcon={<Trash2 className="w-4 h-4" aria-hidden="true" />}
              >
                Destructive
              </Button>
            </div>
            <div className="flex flex-wrap items-end gap-2 pt-2 border-t border-border">
              <Button size="xs">xs (32px)</Button>
              <Button size="sm">sm (36px)</Button>
              <Button size="md">md (40px mặc định)</Button>
              <Button size="lg">lg (48px)</Button>
            </div>
          </Card>

          <Card variant="outlined" className="space-y-4">
            <h2 className="text-section-title">4. Badge (12px Floor &amp; WCAG Warning)</h2>
            <div className="flex flex-wrap items-center gap-2">
              <Badge>Default (Outlined)</Badge>
              <Badge variant="primary">Primary</Badge>
              <Badge variant="secondary">Secondary</Badge>
              <Badge variant="success">Đã xuất bản</Badge>
              <Badge variant="warning">Bản nháp • Chờ duyệt</Badge>
              <Badge variant="destructive">Từ chối</Badge>
              <Badge variant="muted">Lưu trữ</Badge>
            </div>
            <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-border">
              <Badge variant="warning" size="sm">
                size=&quot;sm&quot; (12px)
              </Badge>
              <Badge variant="success" size="pill">
                size=&quot;pill&quot; (12px)
              </Badge>
              <Badge variant="error" size="counter">
                9+
              </Badge>
              <Badge variant="error" dot aria-label="Có thông báo mới" />
            </div>
          </Card>
        </section>

        {/* 5. Form Controls */}
        <section className="space-y-4">
          <h2 className="text-section-title">5. Form Controls (Viền --input dịu &amp; Base UI)</h2>
          <Card variant="outlined" className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
            <Input
              label="Tìm kiếm khóa học"
              placeholder="Nhập tên khóa học..."
              startAdornment={<Search className="w-4 h-4" aria-hidden="true" />}
            />
            <div className="space-y-1.5">
              <span className="text-sm font-medium text-foreground block">Sắp xếp theo</span>
              <Select value={selectVal} onValueChange={(v) => v && setSelectVal(v)}>
                <Select.Trigger>
                  <Select.Value />
                </Select.Trigger>
                <Select.Content>
                  <Select.Item value="newest">Mới nhất</Select.Item>
                  <Select.Item value="popular">Phổ biến nhất</Select.Item>
                  <Select.Item value="rating">Đánh giá cao nhất</Select.Item>
                </Select.Content>
              </Select>
            </div>
            <div className="flex items-center gap-6 pb-2">
              <Checkbox checked={checked} onCheckedChange={setChecked} label="Nhận thông báo" />
              <label className="inline-flex items-center gap-2.5 text-sm font-medium text-foreground cursor-pointer">
                <Switch checked={switchOn} onCheckedChange={setSwitchOn} />
                <span>Tự động lưu</span>
              </label>
            </div>
          </Card>
        </section>

        {/* 6. Interactive Motion Lab */}
        <section className="space-y-4">
          <h2 className="text-section-title">6. Motion Lab (Base UI Interruptible Transitions)</h2>
          <Card variant="outlined" className="space-y-5">
            <div className="flex flex-wrap items-center gap-3">
              <Dialog>
                <Dialog.Trigger
                  render={<Button variant="tonal">Mở Dialog (220ms / 140ms)</Button>}
                />
                <Dialog.Content>
                  <Dialog.Header>
                    <Dialog.Title>Xác nhận thao tác</Dialog.Title>
                    <Dialog.Description>
                      Chuyển động mượt bằng Tailwind v4
                      transition-[opacity,scale,translate,transform] &amp; Base UI starting-style.
                    </Dialog.Description>
                  </Dialog.Header>
                  <Dialog.Footer>
                    <Dialog.Close render={<Button variant="outlined">Hủy</Button>} />
                    <Dialog.Close render={<Button variant="filled">Đồng ý</Button>} />
                  </Dialog.Footer>
                </Dialog.Content>
              </Dialog>

              <AlertDialog>
                <AlertDialog.Trigger
                  render={<Button variant="destructive">Mở AlertDialog</Button>}
                />
                <AlertDialog.Content>
                  <AlertDialog.Header>
                    <AlertDialog.Title>Xóa bản nháp khóa học?</AlertDialog.Title>
                    <AlertDialog.Description>
                      Hành động này không thể hoàn tác. Dữ liệu tuần học sẽ bị xóa vĩnh viễn.
                    </AlertDialog.Description>
                  </AlertDialog.Header>
                  <AlertDialog.Footer>
                    <AlertDialog.Close render={<Button variant="outlined">Giữ lại</Button>} />
                    <AlertDialog.Close
                      render={<Button variant="destructive">Xóa vĩnh viễn</Button>}
                    />
                  </AlertDialog.Footer>
                </AlertDialog.Content>
              </AlertDialog>

              <Drawer>
                <Drawer.Trigger render={<Button variant="outlined">Mở Drawer (280ms)</Button>} />
                <Drawer.Content side="right">
                  <Drawer.Header>
                    <Drawer.Title>Đề cương khóa học</Drawer.Title>
                  </Drawer.Header>
                  <p className="text-body text-muted-foreground pt-4">
                    Trượt ngang mượt mà cùng trục vào/ra trên GPU translate.
                  </p>
                </Drawer.Content>
              </Drawer>

              <Popover>
                <Popover.Trigger
                  render={<Button variant="outlined">Origin-Aware Popover</Button>}
                />
                <Popover.Content className="p-4 space-y-1.5">
                  <div className="text-card-title">Bung ra từ đúng nút bấm</div>
                  <p className="text-caption text-muted-foreground">
                    Sử dụng origin-[var(--transform-origin)] của Base UI Positioner.
                  </p>
                </Popover.Content>
              </Popover>

              <Tooltip content="Tooltip bung từ đúng gốc nút">
                <Button
                  variant="ghost"
                  leadingIcon={<Sparkles className="w-4 h-4" aria-hidden="true" />}
                >
                  Di chuột xem Tooltip
                </Button>
              </Tooltip>

              <Button
                variant="tonal"
                leadingIcon={<Bell className="w-4 h-4" aria-hidden="true" />}
                onClick={() =>
                  toast({
                    type: "warning",
                    title: "Cảnh báo chuẩn WCAG AAA",
                    description: "Icon và chữ hổ phách sắc nét ở cả Light & Dark Mode.",
                  })
                }
              >
                Bắn Warning Toast
              </Button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-3 border-t border-border">
              <Accordion>
                <Accordion.Item value="item-1" className="border border-border rounded-xl px-4">
                  <Accordion.Trigger>Accordion mượt với --accordion-panel-height</Accordion.Trigger>
                  <Accordion.Content>
                    Hiệu ứng trượt chiều cao mượt mà và ngắt giữa chừng không bị giật cục.
                  </Accordion.Content>
                </Accordion.Item>
              </Accordion>

              <div className="space-y-2">
                <div className="text-caption text-muted-foreground font-medium">
                  GPU Shimmer Skeleton
                </div>
                <div className="flex items-center gap-3">
                  <Skeleton className="h-10 w-10 rounded-full shrink-0" />
                  <div className="space-y-2 flex-1">
                    <Skeleton className="h-3.5 w-3/4" />
                    <Skeleton className="h-3 w-1/2" />
                  </div>
                </div>
              </div>
            </div>
          </Card>
        </section>

        {/* 7. Card Static vs Interactive + EmptyState & ErrorState */}
        <section className="space-y-4">
          <h2 className="text-section-title">
            7. Static vs Interactive Card, EmptyState &amp; ErrorState
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Card variant="outlined">
              <div className="text-card-title">Static Card (Mặc định)</div>
              <p className="text-body text-muted-foreground mt-1">
                Đứng yên khi rê chuột, không tạo cảm giác bấm giả (zero fake affordance).
              </p>
            </Card>
            <Card variant="outlined" interactive className="hover:border-primary/40">
              <div className="text-card-title text-primary">
                Interactive Card (prop interactive)
              </div>
              <p className="text-body text-muted-foreground mt-1">
                Nâng nhẹ -2px và hiện bóng mượt khi hover, dùng cho CourseCard hoặc thẻ chọn được.
              </p>
            </Card>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <EmptyState
              icon={<BookOpen className="w-6 h-6" aria-hidden="true" />}
              title="Chưa có khóa học nào"
              description="Khám phá danh mục khóa học hoặc bắt đầu tạo khóa học đầu tiên của bạn."
              action={<Button size="sm">Khám phá khóa học</Button>}
            />
            <ErrorState
              title="Không thể tải danh sách khóa học"
              description="Kết nối máy chủ tạm thời gián đoạn. Vui lòng thử lại."
              onRetry={() =>
                toast({
                  type: "info",
                  title: "Đang tải lại dữ liệu...",
                })
              }
            />
          </div>
        </section>

        {/* 8. Tabs */}
        <section className="space-y-4 pb-8">
          <h2 className="text-section-title">8. Tabs (Instant 80ms Switch)</h2>
          <Card variant="outlined">
            <Tabs defaultValue="t1">
              <Tabs.List>
                <Tabs.Trigger value="t1">Tổng quan</Tabs.Trigger>
                <Tabs.Trigger value="t2">Thành phần</Tabs.Trigger>
                <Tabs.Trigger value="t3">Chuyển động</Tabs.Trigger>
              </Tabs.List>
              <Tabs.Content value="t1">
                <p className="text-body text-muted-foreground">
                  Chuyển tab tức thì, không có delay 250ms thừa.
                </p>
              </Tabs.Content>
              <Tabs.Content value="t2">
                <p className="text-body text-muted-foreground">
                  Toàn bộ primitives dùng Base UI v1.8 + Tailwind v4.
                </p>
              </Tabs.Content>
              <Tabs.Content value="t3">
                <p className="text-body text-muted-foreground">
                  Tôn trọng prefers-reduced-motion toàn cục.
                </p>
              </Tabs.Content>
            </Tabs>
          </Card>
        </section>
      </div>
    </main>
  );
}
