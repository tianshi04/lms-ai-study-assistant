"use client";

import { useEffect, useState } from "react";
import { Check, Copy } from "lucide-react";
import { IconButton } from "@/components/ui/IconButton";
import { renderMarkdown } from "./AIChatMarkdownRenderer";

/**
 * Smooths bursty LLM chunks (e.g. Gemini 50-150 word chunks) into a fluid 60fps reading flow.
 * Historical messages (`isStreaming === false` on mount) render instantaneously.
 */
function useSmoothedText(
  text: string,
  isStreaming: boolean,
): {
  displayedText: string;
  isCatchingUp: boolean;
} {
  const [shouldPace, setShouldPace] = useState(isStreaming);
  const [shownLen, setShownLen] = useState(() => (isStreaming ? 0 : text.length));

  if (isStreaming && !shouldPace) {
    setShouldPace(true);
  }

  useEffect(() => {
    if (!shouldPace) return;

    let rafId = 0;
    const tick = () => {
      if (
        typeof window !== "undefined" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches
      ) {
        setShownLen(text.length);
        return;
      }

      let done = false;
      setShownLen((prev) => {
        const remaining = text.length - prev;
        if (remaining <= 0) {
          done = true;
          return text.length;
        }
        // Dynamic catch-up speed: smooth at steady flow, gently accelerates on huge bursts
        const step = Math.max(2, Math.min(14, Math.ceil(remaining * 0.055)));
        let next = Math.min(text.length, prev + step);
        if (next < text.length) {
          const nextSpace = text.indexOf(" ", next);
          if (nextSpace !== -1 && nextSpace - next <= 5) {
            next = nextSpace + 1;
          }
        }
        if (next >= text.length) done = true;
        return next;
      });

      if (!done) {
        rafId = requestAnimationFrame(tick);
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [text, shouldPace]);

  if (!shouldPace || shownLen >= text.length) {
    return { displayedText: text, isCatchingUp: false };
  }

  return {
    displayedText: text.slice(0, shownLen),
    isCatchingUp: true,
  };
}

export function AssistantMessageItem({
  text,
  isStreaming = false,
}: {
  text: string;
  isStreaming?: boolean;
}) {
  const [copied, setCopied] = useState(false);
  const { displayedText, isCatchingUp } = useSmoothedText(text, isStreaming);
  const activeStreaming = isStreaming || isCatchingUp;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (err) {
      console.error("Failed to copy AI text:", err);
    }
  };

  return (
    <div className="flex flex-col items-start w-full py-1 group">
      <div className="w-full text-sm text-on-surface leading-relaxed">
        {renderMarkdown(displayedText, activeStreaming)}
      </div>
      {!activeStreaming && (
        <IconButton
          type="button"
          variant="standard"
          size="xs"
          onClick={handleCopy}
          className="w-6 h-6 text-on-surface-variant/70 hover:text-primary mt-1 animate-fade-in"
          title="Sao chép câu trả lời"
          aria-label="Sao chép câu trả lời"
        >
          {copied ? (
            <Check className="w-3.5 h-3.5 text-success" aria-hidden="true" />
          ) : (
            <Copy className="w-3.5 h-3.5" aria-hidden="true" />
          )}
        </IconButton>
      )}
    </div>
  );
}
