"use client";

import { useState } from "react";
import { Streamdown, type AnimateOptions } from "streamdown";
import { code } from "@streamdown/code";
import { createMathPlugin } from "@streamdown/math";
import { ChatMarkdownLink } from "@/components/ai/ChatMarkdownLink";
import { cn } from "@/lib/utils";

const math = createMathPlugin({
  singleDollarTextMath: true,
});

const SMOOTH_STREAM_ANIMATION: AnimateOptions = {
  animation: "fadeIn",
  duration: 200,
  easing: "ease-out",
  sep: "word",
  maxBacklogMs: 500,
};

interface AIChatMarkdownRendererProps {
  content: string;
  isStreaming?: boolean;
  controls?: boolean;
  compact?: boolean;
  as?: "div" | "span";
  className?: string;
}

export function AIChatMarkdownRenderer({
  content,
  isStreaming = false,
  controls = true,
  compact = false,
  as = "div",
  className,
}: AIChatMarkdownRendererProps) {
  // Keep streaming mode active once a message has streamed so final words finish fading smoothly
  // instead of snapping when `isStreaming` flips to false; historical messages stay static.
  const [hasStreamed, setHasStreamed] = useState(isStreaming);
  if (isStreaming && !hasStreamed) {
    setHasStreamed(true);
  }
  const useSmoothStreaming = isStreaming || hasStreamed;

  const Wrapper = as;
  return (
    <Wrapper
      className={cn(
        "w-full text-foreground leading-relaxed",
        compact
          ? "text-xs [&_p]:my-1 [&_p:first-child]:mt-0 [&_p:last-child]:mb-0 [&_ul]:my-1 [&_ol]:my-1"
          : "text-sm",
        as === "span" && "block",
        className,
      )}
    >
      <Streamdown
        plugins={{ code: code as any, math }}
        isAnimating={isStreaming}
        mode={useSmoothStreaming ? "streaming" : "static"}
        animated={useSmoothStreaming ? SMOOTH_STREAM_ANIMATION : false}
        linkSafety={{ enabled: false }}
        controls={controls ? { code: { copy: true, download: false }, table: false } : false}
        tableMaxHeight={Infinity}
        components={{
          a: ChatMarkdownLink,
          table: ({ children, className: tableClassName, ...props }) => (
            <div className="my-2 w-full overflow-x-auto rounded-xl border border-border/40 bg-card">
              <table className={cn("w-full border-collapse text-left", tableClassName)} {...props}>
                {children}
              </table>
            </div>
          ),
        }}
        className="w-full"
      >
        {content}
      </Streamdown>
    </Wrapper>
  );
}

export function renderMarkdown(text: string, isStreaming = false): React.ReactNode {
  return <AIChatMarkdownRenderer content={text} isStreaming={isStreaming} />;
}
