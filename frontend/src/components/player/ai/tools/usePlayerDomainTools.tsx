"use client";

import { useEffect, useRef } from "react";
import { ToolCallStatus, useFrontendTool } from "@copilotkit/react-core/v2";
import { z } from "zod";
import type { PersonalNote } from "@/gen/learning/v1/learning_pb";
import {
  PlayerToolLoadingCard,
  SaveNoteCard,
  TimestampSeekCard,
} from "@/components/player/ai/AIChatToolCards";

function parseJsonObject<T extends Record<string, unknown>>(raw: unknown): Partial<T> | null {
  if (typeof raw === "object" && raw !== null) {
    return raw as Partial<T>;
  }
  if (typeof raw === "string") {
    try {
      const parsed: unknown = JSON.parse(raw);
      if (typeof parsed === "object" && parsed !== null) {
        return parsed as Partial<T>;
      }
    } catch {
      return null;
    }
  }
  return null;
}

export interface OpenLessonResult {
  success: boolean;
  message: string;
}

/**
 * Registers Layer 2 Player-specific Domain Tools bound to the Course Player & LearningService:
 * 1. `recommendVideoTimestamp` (`available: isVideoItem`, `followUp: false`)
 * 2. `recommendSaveToNotes` (`followUp: false`, snapshots `sourceItemId`)
 * 3. `openLesson` (next, previous or by title; the player enforces lesson locks)
 *
 * Callbacks and current `activeItemId` are held in refs to prevent stale closures caused by
 * CopilotKit v2's `JSON.stringify(extraDeps)` dependency serialization.
 */
export function usePlayerDomainTools({
  agentId,
  courseId,
  activeItemId,
  isVideoItem,
  onSeek,
  onOpenLesson,
  onNoteCreated,
}: {
  agentId?: string;
  courseId: string;
  activeItemId?: string;
  isVideoItem: boolean;
  onSeek: (seconds: number) => void;
  onOpenLesson: (target: string) => OpenLessonResult;
  onNoteCreated?: (note: PersonalNote) => void;
}) {
  const activeItemIdRef = useRef(activeItemId);
  const onSeekRef = useRef(onSeek);
  const onOpenLessonRef = useRef(onOpenLesson);
  const onNoteCreatedRef = useRef(onNoteCreated);

  useEffect(() => {
    activeItemIdRef.current = activeItemId;
    onSeekRef.current = onSeek;
    onOpenLessonRef.current = onOpenLesson;
    onNoteCreatedRef.current = onNoteCreated;
  }, [activeItemId, onSeek, onOpenLesson, onNoteCreated]);

  useFrontendTool(
    {
      agentId,
      available: isVideoItem,
      name: "recommendVideoTimestamp",
      description:
        "Đề xuất học viên tua đến mốc thời gian quan trọng trong Video bài giảng hiện tại (chỉ dùng khi bài học là Video). Gọi tối đa 1 mốc mỗi lượt và luôn viết lời giải thích/đồng cảm ngắn gọn bằng chữ kèm theo.",
      parameters: z.object({
        timestampSeconds: z.number().describe("Mốc thời gian tính bằng giây"),
        timestampLabel: z.string().optional().describe("Nhãn hiển thị mốc thời gian dạng MM:SS"),
        reason: z.string().optional().describe("Lý do đề xuất xem đoạn video này"),
      }),
      followUp: false,
      handler: async ({ timestampSeconds, timestampLabel, reason }) => ({
        timestampSeconds,
        timestampLabel,
        reason,
        sourceItemId: activeItemIdRef.current ?? "",
      }),
      render: ({ args, status, result }) => {
        if (status === ToolCallStatus.InProgress) {
          return <PlayerToolLoadingCard label="Đang tạo gợi ý mốc video…" />;
        }
        const parsed = parseJsonObject<{
          timestampSeconds?: number;
          timestampLabel?: string;
          reason?: string;
          sourceItemId?: string;
        }>(result);
        const seconds = parsed?.timestampSeconds ?? args?.timestampSeconds;
        if (typeof seconds !== "number" || !Number.isFinite(seconds)) return null;

        const label = parsed?.timestampLabel ?? args?.timestampLabel;
        const reason = parsed?.reason ?? args?.reason;
        const sourceItemId = parsed?.sourceItemId;
        const isFromPreviousLesson = Boolean(
          sourceItemId && activeItemIdRef.current && sourceItemId !== activeItemIdRef.current,
        );

        return (
          <TimestampSeekCard
            seconds={seconds}
            label={label}
            reason={reason}
            isFromPreviousLesson={isFromPreviousLesson}
            onSeek={(sec) => onSeekRef.current(sec)}
          />
        );
      },
    },
    [agentId, isVideoItem],
  );

  useFrontendTool(
    {
      agentId,
      name: "recommendSaveToNotes",
      description:
        "Đề xuất lưu một đoạn kiến thức quan trọng vào Ghi chú cá nhân dưới dạng thẻ bấm lưu trực tiếp.",
      parameters: z.object({
        highlightedContent: z.string().describe("Nội dung kiến thức đề xuất lưu vào ghi chú"),
        commentText: z.string().optional().describe("Ghi chú bổ sung hoặc lý do đề xuất"),
      }),
      followUp: false,
      handler: async ({ highlightedContent, commentText }) => ({
        highlightedContent,
        commentText: commentText || "Lưu từ Trợ lý AI Socratic",
        sourceItemId: activeItemIdRef.current ?? "",
      }),
      render: ({ args, status, result }) => {
        if (status === ToolCallStatus.InProgress) {
          return <PlayerToolLoadingCard label="Đang tạo thẻ lưu ghi chú…" />;
        }
        const parsed = parseJsonObject<{
          highlightedContent?: string;
          commentText?: string;
          sourceItemId?: string;
        }>(result);
        const content = parsed?.highlightedContent ?? args?.highlightedContent;
        if (!content) return null;

        const comment = parsed?.commentText ?? args?.commentText ?? "Lưu từ Trợ lý AI Socratic";
        const resolvedItemId = parsed?.sourceItemId || activeItemIdRef.current;

        return (
          <SaveNoteCard
            courseId={courseId}
            itemId={resolvedItemId}
            content={content}
            comment={comment}
            onNoteCreated={(note) => onNoteCreatedRef.current?.(note)}
          />
        );
      },
    },
    [agentId, courseId],
  );

  useFrontendTool(
    {
      agentId,
      name: "openLesson",
      description:
        "Mở bài học khác trong khóa đang học khi học viên yêu cầu rõ ràng: bài tiếp theo, bài trước, hoặc một bài cụ thể.",
      parameters: z.object({
        target: z
          .string()
          .describe("'next', 'previous', hoặc đúng tên bài học trong đề cương khóa học"),
      }),
      handler: async ({ target }) => onOpenLessonRef.current(target),
    },
    [agentId],
  );
}
