"use client";

import { useState, type KeyboardEvent } from "react";
import { CheckCircle2, ChevronLeft, ChevronRight, Layers, RotateCcw, RotateCw } from "lucide-react";
import { z } from "zod";
import { Surface } from "@/components/ui/Surface";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import { Skeleton } from "@/components/ui/Skeleton";
import { AIChatMarkdownRenderer } from "@/components/ai/AIChatMarkdownRenderer";

export const flashcardItemSchema = z.object({
  front: z.string().describe("Mặt trước thẻ: khái niệm, thuật ngữ hoặc câu hỏi ngắn"),
  back: z.string().describe("Mặt sau thẻ: giải thích súc tích, công thức hoặc ví dụ minh họa"),
});

export const flashcardDeckSchema = z.object({
  title: z
    .string()
    .optional()
    .describe("Tiêu đề bộ thẻ ghi nhớ (ví dụ: 'Ôn nhanh khái niệm chính')"),
  cards: z.array(flashcardItemSchema).min(1).max(5).describe("Danh sách 1 đến 5 thẻ ghi nhớ"),
});

export type FlashcardDeckArgs = z.infer<typeof flashcardDeckSchema>;

type CardRecallStatus = "known" | "review";

export function FlashcardDeckLoadingCard({ title }: { title?: string }) {
  return (
    <Surface
      variant="low"
      shape="xl"
      className="my-1.5 p-3 border border-outline-variant/35 space-y-2.5 w-full"
    >
      <div className="flex items-center gap-1.5 text-[11px] font-semibold text-on-surface-variant">
        <Layers className="w-3.5 h-3.5 text-primary animate-pulse shrink-0" aria-hidden="true" />
        <span className="truncate">
          {title ? `Đang tạo bộ thẻ: ${title}…` : "Đang tạo bộ thẻ ghi nhớ…"}
        </span>
      </div>
      <Skeleton className="h-28 w-full rounded-xl" />
      <div className="flex items-center justify-between">
        <Skeleton className="h-7 w-24 rounded-lg" />
        <Skeleton className="h-7 w-16 rounded-lg" />
      </div>
    </Surface>
  );
}

export function FlashcardDeckCard({ args }: { args?: Partial<FlashcardDeckArgs> }) {
  const validCards = (args?.cards ?? []).filter(
    (c) =>
      c &&
      typeof c.front === "string" &&
      c.front.trim().length > 0 &&
      typeof c.back === "string" &&
      c.back.trim().length > 0,
  );

  const [currentIndex, setCurrentIndex] = useState(0);
  const [isFlipped, setIsFlipped] = useState(false);
  const [recallByIndex, setRecallByIndex] = useState<Record<number, CardRecallStatus>>({});

  if (validCards.length === 0) return null;

  const safeIndex = Math.min(currentIndex, validCards.length - 1);
  const card = validCards[safeIndex];
  const currentRecall = recallByIndex[safeIndex];

  const knownCount = Object.values(recallByIndex).filter((s) => s === "known").length;
  const reviewCount = Object.values(recallByIndex).filter((s) => s === "review").length;
  const assessedCount = knownCount + reviewCount;

  const goToCard = (nextIdx: number) => {
    const clamped = Math.max(0, Math.min(validCards.length - 1, nextIdx));
    setCurrentIndex(clamped);
    setIsFlipped(false);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "ArrowLeft") {
      e.preventDefault();
      goToCard(safeIndex - 1);
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      goToCard(safeIndex + 1);
    }
  };

  const handleMarkRecall = (status: CardRecallStatus) => {
    setRecallByIndex((prev) => ({ ...prev, [safeIndex]: status }));
    if (safeIndex < validCards.length - 1) {
      goToCard(safeIndex + 1);
    }
  };

  const handleReset = () => {
    setRecallByIndex({});
    setCurrentIndex(0);
    setIsFlipped(false);
  };

  return (
    <Surface
      variant="low"
      shape="2xl"
      onKeyDown={handleKeyDown}
      className="my-1.5 p-3 border border-outline-variant/40 space-y-2.5 w-full shadow-2xs"
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <Layers className="w-3.5 h-3.5 text-primary shrink-0" aria-hidden="true" />
          <span className="text-[11px] font-bold text-on-surface truncate">
            {args?.title || "Bộ thẻ ghi nhớ"}
          </span>
        </div>
        <Badge size="sm" variant="secondary" className="text-[10px] shrink-0">
          {safeIndex + 1} / {validCards.length}
        </Badge>
      </div>

      {/* 2D Tonal Surface Cross-fade Card (WCAG + prefers-reduced-motion friendly) */}
      <div
        onClick={() => {
          if (typeof window !== "undefined" && window.getSelection()?.toString()) return;
          setIsFlipped((prev) => !prev);
        }}
        className={`w-full min-h-[116px] p-3.5 rounded-xl border text-left transition-colors duration-m3-short-4 ease-m3-emphasized cursor-pointer flex flex-col justify-between gap-2.5 ${
          isFlipped
            ? "bg-primary-container/35 border-primary/35"
            : "bg-surface-container-lowest border-outline-variant/40 hover:border-primary/40"
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <Badge size="sm" variant={isFlipped ? "primary" : "secondary"} className="text-[10px]">
            {isFlipped ? "Đáp án & Giải thích" : "Câu hỏi / Khái niệm"}
          </Badge>
          {currentRecall && (
            <Badge
              size="sm"
              variant={currentRecall === "known" ? "success" : "warning"}
              className="text-[10px]"
            >
              {currentRecall === "known" ? "Đã nhớ" : "Cần ôn lại"}
            </Badge>
          )}
        </div>

        <div aria-live="polite" className="w-full min-w-0 font-medium">
          <AIChatMarkdownRenderer
            content={isFlipped ? card.back : card.front}
            controls={false}
            compact
          />
        </div>

        <div className="flex justify-end">
          <Button
            type="button"
            variant="text"
            size="xs"
            aria-pressed={isFlipped}
            onClick={(e) => {
              e.stopPropagation();
              setIsFlipped((prev) => !prev);
            }}
            leadingIcon={<RotateCw className="w-3 h-3" aria-hidden="true" />}
            className="h-6 px-2 text-[10px] text-on-surface-variant hover:text-on-surface"
          >
            {isFlipped ? "Nhấn để xem câu hỏi" : "Nhấn để lật xem đáp án"}
          </Button>
        </div>
      </div>

      {/* Active Recall Self-Assessment (shown when flipped) */}
      {isFlipped && (
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <Button
            type="button"
            variant="outlined"
            size="xs"
            onClick={() => handleMarkRecall("review")}
            className="flex-1 min-w-[110px] h-8 text-[11px]"
          >
            Cần ôn lại
          </Button>
          <Button
            type="button"
            variant="tonal"
            size="xs"
            onClick={() => handleMarkRecall("known")}
            leadingIcon={<CheckCircle2 className="w-3.5 h-3.5 text-success" aria-hidden="true" />}
            className="flex-1 min-w-[110px] h-8 text-[11px]"
          >
            Đã nhớ
          </Button>
        </div>
      )}

      {/* Navigation & Summary Footer */}
      <div className="pt-1.5 border-t border-outline-variant/25 flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-1.5 text-[11px] text-on-surface-variant">
          {assessedCount > 0 ? (
            <>
              <span>
                Đã thuộc{" "}
                <strong className="text-on-surface">
                  {knownCount}/{validCards.length}
                </strong>
                {reviewCount > 0 ? ` · Cần ôn ${reviewCount}` : ""}
              </span>
              {assessedCount === validCards.length && (
                <Button
                  type="button"
                  variant="text"
                  size="xs"
                  onClick={handleReset}
                  leadingIcon={<RotateCcw className="w-3 h-3" aria-hidden="true" />}
                  className="h-6 px-1.5 text-[11px]"
                >
                  Ôn lại
                </Button>
              )}
            </>
          ) : (
            <span>Dùng mũi tên ← / → để chuyển thẻ</span>
          )}
        </div>

        {validCards.length > 1 && (
          <div className="flex items-center gap-1">
            <IconButton
              type="button"
              variant="outlined"
              size="xs"
              disabled={safeIndex === 0}
              onClick={() => goToCard(safeIndex - 1)}
              aria-label="Thẻ trước"
              title="Thẻ trước"
              className="w-7 h-7"
            >
              <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
            </IconButton>
            <IconButton
              type="button"
              variant="outlined"
              size="xs"
              disabled={safeIndex === validCards.length - 1}
              onClick={() => goToCard(safeIndex + 1)}
              aria-label="Thẻ tiếp theo"
              title="Thẻ tiếp theo"
              className="w-7 h-7"
            >
              <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
            </IconButton>
          </div>
        )}
      </div>
    </Surface>
  );
}
