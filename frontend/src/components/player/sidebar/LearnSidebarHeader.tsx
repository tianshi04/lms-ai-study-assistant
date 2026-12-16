"use client";

import { X, MessageSquarePlus, Maximize2, Minimize2 } from "lucide-react";
import { IconButton } from "@/components/ui/IconButton";
import type { SidebarTab } from "./types";

interface LearnSidebarHeaderProps {
  activeTab: SidebarTab;
  isAiSupported: boolean;
  isExpanded: boolean;
  onNewChat: () => void;
  onToggleExpand: () => void;
  onClose: () => void;
}

export function LearnSidebarHeader({
  activeTab,
  isAiSupported,
  isExpanded,
  onNewChat,
  onToggleExpand,
  onClose,
}: LearnSidebarHeaderProps) {
  const isAiActive = activeTab === "ai_assistant";

  return (
    <div className="absolute top-2 right-2.5 z-30 flex items-center gap-1">
      {/* New Chat & Expand Buttons: Smoothly appear in AI mode only */}
      {isAiSupported && isAiActive && (
        <div className="flex items-center gap-1 animate-fade-in">
          <IconButton
            type="button"
            variant="standard"
            size="xs"
            onClick={onNewChat}
            title="Tạo cuộc trò chuyện mới"
            aria-label="Tạo cuộc trò chuyện mới"
          >
            <MessageSquarePlus className="size-4" aria-hidden="true" />
          </IconButton>

          <span className="h-4 w-px bg-outline-variant/45 mx-0.5 shrink-0" aria-hidden="true" />

          {/* Expand / Collapse AI 50/50 Focus Mode Toggle (Desktop only) */}
          <IconButton
            type="button"
            variant="standard"
            size="xs"
            onClick={onToggleExpand}
            className="hidden lg:inline-flex"
            title={isExpanded ? "Thu gọn khung Trợ lý AI" : "Mở rộng khung Trợ lý AI"}
            aria-label={isExpanded ? "Thu gọn khung Trợ lý AI" : "Mở rộng khung Trợ lý AI"}
            aria-pressed={isExpanded}
          >
            {isExpanded ? (
              <Minimize2 className="size-4" aria-hidden="true" />
            ) : (
              <Maximize2 className="size-4" aria-hidden="true" />
            )}
          </IconButton>
        </div>
      )}

      {/* Morphing Gliding Close (X) Button */}
      <IconButton
        type="button"
        variant="standard"
        size="xs"
        onClick={onClose}
        title={isAiActive ? "Đóng Trợ lý AI" : "Đóng bảng công cụ"}
        aria-label={isAiActive ? "Đóng Trợ lý AI" : "Đóng bảng công cụ"}
      >
        <X className="size-4" aria-hidden="true" />
      </IconButton>
    </div>
  );
}
