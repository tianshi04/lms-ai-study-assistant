"use client";

import React from "react";
import Link from "next/link";
import { Plus, Users, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";

interface InstructorExecutiveToolbarProps {
  userName: string;
  coursesCount: number;
  onOpenOrgModal: () => void;
}

function getDynamicGreeting(): string {
  const hour = new Date().getHours();
  if (hour >= 5 && hour < 12) return "Chào buổi sáng";
  if (hour >= 12 && hour < 18) return "Chào buổi chiều";
  return "Chào buổi tối";
}

export function InstructorExecutiveToolbar({
  userName,
  coursesCount,
  onOpenOrgModal,
}: InstructorExecutiveToolbarProps) {
  const hasNoCourses = coursesCount === 0;
  const greeting = getDynamicGreeting();

  return (
    <div className="p-4 sm:p-5 rounded-2xl bg-card border border-border shadow-sm">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        {/* Thông tin giảng viên & phạm vi tổng quan */}
        <div className="flex items-center gap-3.5 min-w-0">
          <div className="size-11 rounded-2xl bg-primary/10 text-primary border border-primary/20 flex items-center justify-center font-bold text-lg shadow-2xs shrink-0">
            {userName ? userName.charAt(0).toUpperCase() : "G"}
          </div>
          <div className="min-w-0">
            <span
              suppressHydrationWarning
              className="text-xs text-muted-foreground font-medium block"
            >
              {greeting}, Thầy/Cô
            </span>
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-lg sm:text-xl font-black text-foreground tracking-tight truncate">
                {userName || "Giảng viên"}
              </h1>
              <Badge variant="muted" size="sm">
                Tổng quan {coursesCount} khóa học
              </Badge>
            </div>
          </div>
        </div>

        {/* Cụm phím tắt nghiệp vụ */}
        <div className="flex flex-wrap items-center gap-2 self-start sm:self-center">
          <Button
            type="button"
            variant="outlined"
            size="sm"
            onClick={onOpenOrgModal}
            className="text-xs font-bold gap-1.5 shrink-0 h-9 px-3"
          >
            <Users className="size-3.5" aria-hidden="true" />
            <span>Thành viên tổ chức</span>
          </Button>

          <Button
            variant="filled"
            size="sm"
            render={<Link href="/studio/courses/new" />}
            className={`text-xs font-bold shadow-xs shrink-0 ${
              hasNoCourses ? "ring-4 ring-primary/25 shadow-md" : ""
            }`}
          >
            {hasNoCourses ? (
              <Sparkles className="size-4" aria-hidden="true" />
            ) : (
              <Plus className="size-4" aria-hidden="true" />
            )}
            <span>Tạo khóa học mới</span>
          </Button>
        </div>
      </div>
    </div>
  );
}
