"use client";

import { Streamdown } from "streamdown";
import { code } from "@streamdown/code";
import { createMathPlugin } from "@streamdown/math";
import { cn } from "@/lib/utils";

const math = createMathPlugin({
  singleDollarTextMath: true,
});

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
  const Wrapper = as;
  return (
    <Wrapper
      className={cn(
        "w-full text-xs text-on-surface leading-relaxed",
        as === "span" && "block",
        compact &&
          "[&_p]:my-1 [&_p:first-child]:mt-0 [&_p:last-child]:mb-0 [&_ul]:my-1 [&_ol]:my-1",
        className,
      )}
    >
      <Streamdown
        plugins={{ code: code as any, math }}
        caret="block"
        isAnimating={isStreaming}
        mode={isStreaming ? "streaming" : "static"}
        linkSafety={{ enabled: false }}
        controls={controls}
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
