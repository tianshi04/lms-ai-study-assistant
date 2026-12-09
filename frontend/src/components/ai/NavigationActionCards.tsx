"use client";

import {
  ArrowUpRight,
  Award,
  Bell,
  BookOpen,
  Building2,
  Compass,
  CreditCard,
  GraduationCap,
  LayoutDashboard,
  MessageSquare,
  Settings,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { z } from "zod";
import { Badge } from "@/components/ui/Badge";

export const navigationCardIconSchema = z.enum([
  "compass",
  "book",
  "graduation",
  "credit-card",
  "message",
  "bell",
  "settings",
  "award",
  "dashboard",
  "building",
  "shield",
  "sparkles",
]);

export type NavigationCardIcon = z.infer<typeof navigationCardIconSchema>;

export const navigationActionCardsSchema = z.object({
  heading: z
    .string()
    .optional()
    .describe("Tiêu đề ngắn gọn cho nhóm lối tắt điều hướng (ví dụ: 'Lối tắt nhanh dành cho bạn')"),
  items: z
    .array(
      z.object({
        title: z.string().describe("Tên trang hoặc hành động ngắn gọn bằng tiếng Việt"),
        description: z.string().describe("Mô tả 1 dòng ngắn gọn về chức năng của trang"),
        path: z.string().describe("Đường dẫn tương đối hợp lệ để điều hướng"),
        badge: z.string().optional().describe("Nhãn phụ ngắn (nếu cần)"),
        icon: navigationCardIconSchema
          .optional()
          .describe("Biểu tượng phù hợp với loại trang (mặc định: 'compass')"),
      }),
    )
    .min(1)
    .max(5)
    .describe("Danh sách 1 đến 5 thẻ điều hướng đề xuất"),
});

export type NavigationActionCardsInput = z.infer<typeof navigationActionCardsSchema>;

const ICON_MAP: Record<NavigationCardIcon, typeof Compass> = {
  compass: Compass,
  book: BookOpen,
  graduation: GraduationCap,
  "credit-card": CreditCard,
  message: MessageSquare,
  bell: Bell,
  settings: Settings,
  award: Award,
  dashboard: LayoutDashboard,
  building: Building2,
  shield: ShieldCheck,
  sparkles: Sparkles,
};

export function NavigationActionCards({
  heading,
  items,
  onNavigate,
  isAllowedPath,
}: {
  heading?: string;
  items?: NavigationActionCardsInput["items"];
  onNavigate: (path: string) => void;
  isAllowedPath?: (path: string) => boolean;
}) {
  const safeItems = (items ?? []).filter(
    (item) =>
      item && typeof item.path === "string" && (isAllowedPath ? isAllowedPath(item.path) : true),
  );

  if (safeItems.length === 0) return null;

  return (
    <div className="my-1.5 flex flex-col gap-2 w-full">
      <div className="flex items-center gap-1.5 px-0.5 text-[11px] font-semibold text-on-surface-variant">
        <Compass className="w-3.5 h-3.5 text-primary shrink-0" aria-hidden="true" />
        <span>{heading || "Lối tắt điều hướng"}</span>
      </div>

      <div className="flex flex-col gap-1.5">
        {safeItems.map((item, index) => {
          const Icon = (item.icon && ICON_MAP[item.icon]) || Compass;
          return (
            <button
              key={`${item.path}-${index}`}
              type="button"
              onClick={() => onNavigate(item.path)}
              className="w-full text-left rounded-xl bg-surface-container-low hover:bg-surface-container border border-outline-variant/35 hover:border-primary/40 p-2.5 transition-colors cursor-pointer group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
            >
              <div className="flex items-start gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-primary/10 text-primary flex items-center justify-center shrink-0 mt-0.5">
                  <Icon className="w-4 h-4" aria-hidden="true" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-xs font-semibold text-on-surface group-hover:text-primary leading-snug">
                      {item.title}
                    </span>
                    {item.badge && (
                      <Badge size="sm" variant="secondary" className="text-[10px] py-0 px-1.5">
                        {item.badge}
                      </Badge>
                    )}
                  </div>
                  {item.description && (
                    <p className="text-[11px] text-on-surface-variant line-clamp-2 mt-0.5 leading-relaxed">
                      {item.description}
                    </p>
                  )}
                </div>
                <ArrowUpRight
                  className="w-4 h-4 text-on-surface-variant group-hover:text-primary shrink-0 mt-0.5 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5"
                  aria-hidden="true"
                />
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
