"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { History, MessageSquare, Search, Trash2, X } from "lucide-react";
import { ButtonPrimitive } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import { Input } from "@/components/ui/Input";
import { Popover } from "@/components/ui/Popover";
import { Spinner } from "@/components/ui/Spinner";
import { useAuth } from "@/components/providers/AuthProvider";
import {
  useDeleteChatThreadMutation,
  useInfiniteChatThreadsQuery,
} from "@/lib/queries/useAiChatQueries";
import type { ChatThreadItem } from "@/gen/ai_chat/v1/ai_chat_pb";
import { cn } from "@/lib/utils";

type DateBucket = "Hôm nay" | "Hôm qua" | "7 ngày trước" | "Cũ hơn";

const BUCKET_ORDER: readonly DateBucket[] = ["Hôm nay", "Hôm qua", "7 ngày trước", "Cũ hơn"];

function getDateBucket(isoString: string, now: Date): DateBucket {
  const dt = new Date(isoString);
  if (Number.isNaN(dt.getTime())) return "Cũ hơn";

  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfTarget = new Date(dt.getFullYear(), dt.getMonth(), dt.getDate()).getTime();
  const diffDays = Math.floor((startOfToday - startOfTarget) / 86_400_000);

  if (diffDays <= 0) return "Hôm nay";
  if (diffDays === 1) return "Hôm qua";
  if (diffDays <= 7) return "7 ngày trước";
  return "Cũ hơn";
}

export interface AIChatHistoryPopoverProps {
  agentId: string;
  contextKey?: string;
  activeThreadId: string | null;
  isLoadingThread?: boolean;
  onSelectThread: (thread: ChatThreadItem) => void;
  onDeletedThread?: (threadId: string) => void;
}

export function AIChatHistoryPopover({
  agentId,
  contextKey = "",
  activeThreadId,
  isLoadingThread = false,
  onSelectThread,
  onDeletedThread,
}: AIChatHistoryPopoverProps) {
  const { isAuthenticated } = useAuth();
  const [open, setOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [confirmingDeleteId, setConfirmingDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const sentinelRef = useRef<HTMLDivElement>(null);

  const { data, isLoading, isError, hasNextPage, isFetchingNextPage, fetchNextPage, refetch } =
    useInfiniteChatThreadsQuery({
      agentId,
      contextKey,
      enabled: open && isAuthenticated,
    });

  const deleteMutation = useDeleteChatThreadMutation();

  const threads = useMemo(() => {
    const pages = data?.pages ?? [];
    const seen = new Set<string>();
    const merged: ChatThreadItem[] = [];
    for (const page of pages) {
      for (const item of page.threads) {
        if (!seen.has(item.id)) {
          seen.add(item.id);
          merged.push(item);
        }
      }
    }
    return merged;
  }, [data]);

  const filteredThreads = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return threads;
    return threads.filter((t) => t.title.toLowerCase().includes(q));
  }, [searchQuery, threads]);

  const groupedThreads = useMemo(() => {
    const now = new Date();
    const map = new Map<DateBucket, ChatThreadItem[]>();
    for (const bucket of BUCKET_ORDER) {
      map.set(bucket, []);
    }
    for (const thread of filteredThreads) {
      const bucket = getDateBucket(thread.updatedAt || thread.createdAt, now);
      map.get(bucket)?.push(thread);
    }
    return BUCKET_ORDER.map((label) => ({
      label,
      items: map.get(label) ?? [],
    })).filter((group) => group.items.length > 0);
  }, [filteredThreads]);

  // Infinite scroll via IntersectionObserver inside the popover list
  useEffect(() => {
    if (!open || !hasNextPage || isFetchingNextPage) return;
    const root = scrollContainerRef.current;
    const target = sentinelRef.current;
    if (!root || !target) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          void fetchNextPage();
        }
      },
      { root, rootMargin: "80px" },
    );

    observer.observe(target);
    return () => observer.disconnect();
  }, [open, hasNextPage, isFetchingNextPage, fetchNextPage, filteredThreads.length]);

  const handleOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen);
    if (!nextOpen) {
      setSearchQuery("");
      setConfirmingDeleteId(null);
    }
  };

  const handleConfirmDelete = async (e: React.MouseEvent, threadId: string) => {
    e.stopPropagation();
    if (deletingId) return;
    setDeletingId(threadId);
    try {
      await deleteMutation.mutateAsync(threadId);
      setConfirmingDeleteId(null);
      onDeletedThread?.(threadId);
    } catch {
      // Keep list intact on transient failure
    } finally {
      setDeletingId(null);
    }
  };

  if (!isAuthenticated) {
    return null;
  }

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <Popover.Trigger
        render={
          <IconButton
            type="button"
            variant="standard"
            size="xs"
            selected={open}
            title="Lịch sử cuộc trò chuyện"
            aria-label="Lịch sử cuộc trò chuyện"
          />
        }
      >
        <History className="size-4" aria-hidden="true" />
      </Popover.Trigger>

      <Popover.Content data-ai-ignore="true" align="end" sideOffset={8} className="w-76 sm:w-80">
        <div className="bg-surface-container-lowest flex flex-col">
          {/* Top Quick-Search Header */}
          <div className="flex items-center gap-1.5 px-3 py-1.5 border-b border-outline-variant/30">
            <Search className="size-3.5 text-on-surface-variant/70 shrink-0" aria-hidden="true" />
            <div className="flex-1 min-w-0">
              <Input
                variant="ghost"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Tìm cuộc trò chuyện…"
                aria-label="Tìm cuộc trò chuyện"
              />
            </div>
            {isLoadingThread && <Spinner variant="arc" size={14} />}
          </div>

          {/* Scrollable Thread List */}
          <div
            ref={scrollContainerRef}
            className="max-h-76 overflow-y-auto overscroll-contain p-1.5 space-y-2"
          >
            {isLoading ? (
              <div className="flex items-center justify-center gap-2 py-8 text-xs text-on-surface-variant">
                <Spinner variant="arc" size={16} />
                <span>Đang tải lịch sử…</span>
              </div>
            ) : isError ? (
              <div className="px-3 py-6 text-center space-y-2">
                <p className="text-xs text-destructive">Không thể tải lịch sử trò chuyện.</p>
                <ButtonPrimitive
                  type="button"
                  onClick={() => void refetch()}
                  className="text-xs font-medium text-primary hover:underline cursor-pointer"
                >
                  Thử lại
                </ButtonPrimitive>
              </div>
            ) : groupedThreads.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-8 px-4 text-center gap-1.5">
                <MessageSquare className="size-5 text-on-surface-variant/50" aria-hidden="true" />
                <p className="text-xs font-medium text-on-surface-variant">
                  {searchQuery.trim()
                    ? "Không tìm thấy cuộc trò chuyện nào"
                    : "Chưa có cuộc trò chuyện nào"}
                </p>
              </div>
            ) : (
              <>
                {groupedThreads.map((group) => (
                  <div key={group.label} className="space-y-0.5">
                    <p className="px-2.5 pt-1 pb-0.5 text-xs font-medium text-on-surface-variant/75">
                      {group.label}
                    </p>
                    {group.items.map((thread) => {
                      const isActive = thread.id === activeThreadId;
                      const isDeleting = deletingId === thread.id;
                      const isConfirming = confirmingDeleteId === thread.id;
                      return (
                        <div
                          key={thread.id}
                          className={cn(
                            "group relative flex items-center rounded-xl transition-colors",
                            isConfirming
                              ? "bg-destructive/5"
                              : isActive
                                ? "bg-primary/10 text-primary"
                                : "hover:bg-surface-container-low text-on-surface",
                          )}
                        >
                          <ButtonPrimitive
                            type="button"
                            disabled={isLoadingThread || isDeleting}
                            onClick={() => {
                              setConfirmingDeleteId(null);
                              onSelectThread(thread);
                              setOpen(false);
                            }}
                            title={thread.title}
                            className={cn(
                              "w-full min-w-0 text-left px-2.5 py-2 rounded-xl cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40",
                              isConfirming ? "pr-20" : "group-hover:pr-8 group-focus-within:pr-8",
                            )}
                          >
                            <span
                              className={cn(
                                "block truncate text-xs leading-snug",
                                isActive
                                  ? "font-semibold text-primary"
                                  : "font-normal text-on-surface",
                              )}
                            >
                              {thread.title}
                            </span>
                          </ButtonPrimitive>

                          {isConfirming ? (
                            <div className="absolute right-1.5 top-1/2 -translate-y-1/2 inline-flex items-center gap-1">
                              <ButtonPrimitive
                                type="button"
                                disabled={isDeleting}
                                onClick={(e) => void handleConfirmDelete(e, thread.id)}
                                aria-label={`Xác nhận xóa cuộc trò chuyện ${thread.title}`}
                                className="h-6 px-2 rounded-lg text-xs font-semibold bg-destructive text-destructive-foreground hover:bg-destructive-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-destructive/40 transition-colors cursor-pointer disabled:opacity-50"
                              >
                                {isDeleting ? "…" : "Xóa"}
                              </ButtonPrimitive>
                              <ButtonPrimitive
                                type="button"
                                disabled={isDeleting}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setConfirmingDeleteId(null);
                                }}
                                title="Hủy xóa"
                                aria-label="Hủy xóa cuộc trò chuyện"
                                className="size-6 inline-flex items-center justify-center rounded-lg text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 transition-colors cursor-pointer"
                              >
                                <X className="size-3.5" aria-hidden="true" />
                              </ButtonPrimitive>
                            </div>
                          ) : (
                            <ButtonPrimitive
                              type="button"
                              disabled={isDeleting}
                              onClick={(e) => {
                                e.stopPropagation();
                                setConfirmingDeleteId(thread.id);
                              }}
                              title="Xóa cuộc trò chuyện"
                              aria-label={`Xóa cuộc trò chuyện ${thread.title}`}
                              className="absolute right-1.5 top-1/2 -translate-y-1/2 size-6 inline-flex items-center justify-center rounded-lg text-on-surface-variant hover:text-destructive hover:bg-destructive/10 focus-visible:text-destructive focus-visible:bg-destructive/10 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-destructive/40 transition-[opacity,color,background-color] cursor-pointer disabled:opacity-40"
                            >
                              <Trash2 className="size-3.5" aria-hidden="true" />
                            </ButtonPrimitive>
                          )}
                        </div>
                      );
                    })}
                  </div>
                ))}

                {/* Infinite scroll sentinel */}
                <div ref={sentinelRef} className="h-2 w-full" aria-hidden="true" />

                {isFetchingNextPage && (
                  <div className="flex items-center justify-center gap-2 py-2 text-xs text-on-surface-variant">
                    <Spinner variant="arc" size={14} />
                    <span>Đang tải thêm…</span>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </Popover.Content>
    </Popover>
  );
}
