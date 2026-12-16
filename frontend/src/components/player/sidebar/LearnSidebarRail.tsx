"use client";

import { AlignLeft, FileText, MessageSquare, Clock } from "lucide-react";
import type { ResponsivePanelState } from "@/lib/player_initial_state";
import type { SidebarTab } from "./types";

interface LearnSidebarRailProps {
  activeTab: SidebarTab;
  isPanelOpen: ResponsivePanelState;
  isVideoItem: boolean;
  isLectureItem: boolean;
  isPreviewMode: boolean;
  onTabClick: (tab: SidebarTab) => void;
}

function getTabIconClasses(isPanelOpen: ResponsivePanelState, isCurrentTab: boolean): string {
  if (!isCurrentTab || isPanelOpen === false) {
    return "text-on-surface-variant group-hover:bg-surface-container-high group-hover:text-on-surface";
  }
  if (isPanelOpen === "auto") {
    return "text-on-surface-variant group-hover:bg-surface-container-high group-hover:text-on-surface min-[1440px]:bg-primary-container min-[1440px]:text-on-primary-container min-[1440px]:font-bold";
  }
  return "bg-primary-container text-on-primary-container font-bold";
}

function getTabLabelClasses(isPanelOpen: ResponsivePanelState, isCurrentTab: boolean): string {
  if (!isCurrentTab || isPanelOpen === false) {
    return "text-on-surface-variant group-hover:text-on-surface";
  }
  if (isPanelOpen === "auto") {
    return "text-on-surface-variant group-hover:text-on-surface min-[1440px]:text-primary min-[1440px]:font-bold";
  }
  return "text-primary font-bold";
}

export function LearnSidebarRail({
  activeTab,
  isPanelOpen,
  isVideoItem,
  isLectureItem,
  isPreviewMode,
  onTabClick,
}: LearnSidebarRailProps) {
  if (!isVideoItem && isPreviewMode) {
    return null;
  }

  return (
    <div className="w-full h-14 bg-surface-container-lowest flex flex-row items-center justify-around px-2 py-1.5 rounded-2xl shadow-xs shrink-0 select-none z-0 lg:absolute lg:top-0 lg:bottom-0 lg:right-0 lg:w-20 lg:h-auto lg:bg-surface-container-low lg:flex-col lg:items-center lg:justify-start lg:px-0 lg:py-5 lg:gap-5 lg:rounded-3xl lg:shadow-none">
      {/* Transcript Button: Only for Video Items */}
      {isVideoItem && (
        <button
          type="button"
          onClick={() => onTabClick("transcript")}
          className="group flex flex-col items-center gap-1 cursor-pointer select-none bg-transparent border-0 p-0 outline-none focus-visible:ring-2 focus-visible:ring-primary/40 focus-visible:ring-offset-2 rounded-xl transition-transform active:scale-[0.98] disabled:active:scale-100"
          title="Phụ đề"
          aria-label="Xem Phụ đề Tương tác"
        >
          <div
            className={`w-12 h-7 rounded-full flex items-center justify-center transition-colors duration-200 ${getTabIconClasses(isPanelOpen, activeTab === "transcript")}`}
          >
            <AlignLeft className="size-4" aria-hidden="true" />
          </div>
          <span
            className={`text-xs tracking-tight leading-none transition-colors ${getTabLabelClasses(isPanelOpen, activeTab === "transcript")}`}
          >
            Phụ đề
          </span>
        </button>
      )}

      {!isPreviewMode && (
        <>
          {/* Notes Button: For Video & Reading Lecture Items */}
          {isLectureItem && (
            <button
              type="button"
              onClick={() => onTabClick("notes")}
              className="group flex flex-col items-center gap-1 cursor-pointer select-none bg-transparent border-0 p-0 outline-none focus-visible:ring-2 focus-visible:ring-primary/40 focus-visible:ring-offset-2 rounded-xl transition-transform active:scale-[0.98] disabled:active:scale-100"
              title="Ghi chú"
              aria-label="Xem Ghi chú Cá nhân"
            >
              <div
                className={`w-12 h-7 rounded-full flex items-center justify-center transition-colors duration-200 ${getTabIconClasses(isPanelOpen, activeTab === "notes")}`}
              >
                <FileText className="size-4" aria-hidden="true" />
              </div>
              <span
                className={`text-xs tracking-tight leading-none transition-colors ${getTabLabelClasses(isPanelOpen, activeTab === "notes")}`}
              >
                Ghi chú
              </span>
            </button>
          )}

          {/* Forum Button: For Video & Reading Lecture Items */}
          {isLectureItem && (
            <button
              type="button"
              onClick={() => onTabClick("forum")}
              className="group flex flex-col items-center gap-1 cursor-pointer select-none bg-transparent border-0 p-0 outline-none focus-visible:ring-2 focus-visible:ring-primary/40 focus-visible:ring-offset-2 rounded-xl transition-transform active:scale-[0.98] disabled:active:scale-100"
              title="Thảo luận"
              aria-label="Mở Thảo luận Bài học"
            >
              <div
                className={`w-12 h-7 rounded-full flex items-center justify-center transition-colors duration-200 ${getTabIconClasses(isPanelOpen, activeTab === "forum")}`}
              >
                <MessageSquare className="size-4" aria-hidden="true" />
              </div>
              <span
                className={`text-xs tracking-tight leading-none transition-colors ${getTabLabelClasses(isPanelOpen, activeTab === "forum")}`}
              >
                Thảo luận
              </span>
            </button>
          )}

          {/* Deadlines Button */}
          <button
            type="button"
            onClick={() => onTabClick("deadlines")}
            className="group flex flex-col items-center gap-1 cursor-pointer select-none bg-transparent border-0 p-0 outline-none focus-visible:ring-2 focus-visible:ring-primary/40 focus-visible:ring-offset-2 rounded-xl transition-transform active:scale-[0.98] disabled:active:scale-100"
            title="Thời hạn"
            aria-label="Xem Thời hạn & Tiến độ"
          >
            <div
              className={`w-12 h-7 rounded-full flex items-center justify-center transition-colors duration-200 ${getTabIconClasses(isPanelOpen, activeTab === "deadlines")}`}
            >
              <Clock className="size-4" aria-hidden="true" />
            </div>
            <span
              className={`text-xs tracking-tight leading-none transition-colors ${getTabLabelClasses(isPanelOpen, activeTab === "deadlines")}`}
            >
              Thời hạn
            </span>
          </button>
        </>
      )}
    </div>
  );
}
