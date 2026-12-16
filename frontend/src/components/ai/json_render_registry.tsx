"use client";

import { useMemo } from "react";
import { useRouter } from "next/navigation";
import { applySpecPatch, splitSpecText, type Spec } from "@json-render/core";
import { defineRegistry, JSONUIProvider, Renderer } from "@json-render/react";
import { ArrowUpRight, AlertCircle, CheckCircle2, Info, AlertTriangle } from "lucide-react";
import { lmsJsonRenderCatalog } from "@/lib/ai/json_render_catalog";
import { sanitizeAiNavigationPath } from "@/lib/safe_redirect";
import { Badge, type BadgeProps } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Divider } from "@/components/ui/Divider";
import { Progress } from "@/components/ui/Progress";
import { cn } from "@/lib/utils";

type Tone = "neutral" | "primary" | "success" | "warning" | "danger";

function mapToneToBadgeVariant(tone?: Tone): BadgeProps["variant"] {
  switch (tone) {
    case "primary":
      return "primary";
    case "success":
      return "success";
    case "warning":
      return "warning";
    case "danger":
      return "error";
    default:
      return "muted";
  }
}

const METRIC_TONE_CLASS: Record<Tone, string> = {
  neutral: "text-on-surface",
  primary: "text-primary",
  success: "text-success",
  warning: "text-warning-text",
  danger: "text-destructive",
};

const ALERT_TONE_STYLES: Record<
  "info" | "success" | "warning" | "danger",
  { box: string; icon: typeof Info }
> = {
  info: {
    box: "bg-primary/8 border-primary/25 text-on-surface",
    icon: Info,
  },
  success: {
    box: "bg-success/10 border-success/25 text-on-surface",
    icon: CheckCircle2,
  },
  warning: {
    box: "bg-warning/10 border-warning/30 text-warning-text",
    icon: AlertTriangle,
  },
  danger: {
    box: "bg-destructive/10 border-destructive/25 text-destructive",
    icon: AlertCircle,
  },
};

function useSafeChatNavigate() {
  const router = useRouter();
  return (href: string) => {
    const safePath = sanitizeAiNavigationPath(href);
    if (!safePath) return;
    router.push(safePath);
  };
}

export const { registry: lmsJsonRenderRegistry } = defineRegistry(lmsJsonRenderCatalog, {
  components: {
    Stack: ({ props, children }) => {
      const gapClass = props.gap === "xs" ? "gap-1.5" : props.gap === "md" ? "gap-3" : "gap-2";
      const dirClass = props.direction === "horizontal" ? "flex-row items-center" : "flex-col";
      return (
        <div className={cn("flex w-full", dirClass, gapClass, props.wrap && "flex-wrap")}>
          {children}
        </div>
      );
    },

    Card: ({ props, children }) => {
      const navigate = useSafeChatNavigate();
      const safeHref = props.href ? sanitizeAiNavigationPath(props.href) : "";
      const hasHeader = Boolean(props.title || props.subtitle || props.badge || safeHref);

      return (
        <div className="w-full rounded-2xl border border-outline-variant/45 bg-surface-container-lowest p-3 text-on-surface shadow-2xs flex flex-col gap-2">
          {hasHeader && (
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 flex-1 flex flex-col gap-0.5">
                {props.title && (
                  <div className="text-sm font-semibold text-on-surface leading-snug">
                    {props.title}
                  </div>
                )}
                {props.subtitle && (
                  <div className="text-xs text-on-surface-variant leading-snug">
                    {props.subtitle}
                  </div>
                )}
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {props.badge && (
                  <Badge variant={mapToneToBadgeVariant(props.badgeTone)} size="sm">
                    {props.badge}
                  </Badge>
                )}
                {safeHref && (
                  <Button
                    type="button"
                    variant="text"
                    size="xs"
                    onClick={() => navigate(safeHref)}
                    trailingIcon={<ArrowUpRight className="size-3.5" aria-hidden="true" />}
                    aria-label={props.title ? `Mở ${props.title}` : "Mở trang"}
                  >
                    Mở
                  </Button>
                )}
              </div>
            </div>
          )}
          {children}
        </div>
      );
    },

    Text: ({ props }) => {
      switch (props.variant) {
        case "title":
          return (
            <div className="text-sm font-semibold text-on-surface leading-snug">
              {props.content}
            </div>
          );
        case "muted":
          return <p className="text-xs text-on-surface-variant leading-relaxed">{props.content}</p>;
        case "caption":
          return <span className="text-xs text-on-surface-variant/85">{props.content}</span>;
        default:
          return <p className="text-sm text-on-surface leading-relaxed">{props.content}</p>;
      }
    },

    Badge: ({ props }) => (
      <Badge variant={mapToneToBadgeVariant(props.tone)} size="sm">
        {props.label}
      </Badge>
    ),

    Metric: ({ props }) => (
      <div className="flex-1 min-w-28 rounded-xl border border-outline-variant/35 bg-surface-container-low/65 px-3 py-2 flex flex-col gap-0.5">
        <span className="text-xs text-on-surface-variant truncate">{props.label}</span>
        <span
          className={cn(
            "text-base font-bold leading-tight",
            METRIC_TONE_CLASS[props.tone ?? "neutral"] ?? METRIC_TONE_CLASS.neutral,
          )}
        >
          {props.value}
        </span>
        {props.detail && (
          <span className="text-xs text-on-surface-variant/85 truncate">{props.detail}</span>
        )}
      </div>
    ),

    ProgressBar: ({ props }) => {
      const rawMax = Number(props.max);
      const max = Number.isFinite(rawMax) && rawMax > 0 ? rawMax : 100;
      const rawValue = Number(props.value);
      const safeValue = Number.isFinite(rawValue) ? rawValue : 0;
      const pct = Math.max(0, Math.min(100, Math.round((safeValue / max) * 100)));
      return (
        <div className="w-full flex flex-col gap-1">
          {(props.label || props.caption) && (
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-medium text-on-surface truncate">{props.label ?? ""}</span>
              <span className="text-on-surface-variant shrink-0">{props.caption ?? `${pct}%`}</span>
            </div>
          )}
          <Progress value={pct} max={100} />
        </div>
      );
    },

    KeyValueList: ({ props }) => {
      const items = Array.isArray(props.items) ? props.items : [];
      if (items.length === 0) return null;
      return (
        <dl className="w-full divide-y divide-outline-variant/25 text-xs">
          {items.map((item, idx) => (
            <div
              key={`${item?.label ?? idx}-${idx}`}
              className="flex items-baseline justify-between gap-3 py-1.5 first:pt-0 last:pb-0"
            >
              <dt className="text-on-surface-variant shrink-0">{item?.label ?? ""}</dt>
              <dd className="text-on-surface font-medium text-right break-words min-w-0">
                {item?.value ?? ""}
              </dd>
            </div>
          ))}
        </dl>
      );
    },

    Alert: ({ props }) => {
      const tone = props.tone ?? "info";
      const { box, icon: Icon } = ALERT_TONE_STYLES[tone] ?? ALERT_TONE_STYLES.info;
      return (
        <div
          className={cn("w-full rounded-xl border px-3 py-2 flex items-start gap-2 text-xs", box)}
        >
          <Icon className="size-4 shrink-0 mt-0.5" aria-hidden="true" />
          <div className="min-w-0 flex-1 flex flex-col gap-0.5">
            {props.title && <span className="font-semibold">{props.title}</span>}
            <span className="leading-relaxed">{props.message}</span>
          </div>
        </div>
      );
    },

    LinkButton: ({ props }) => {
      const navigate = useSafeChatNavigate();
      const safeHref = sanitizeAiNavigationPath(props.href);
      const variant =
        props.variant === "primary" ? "filled" : props.variant === "ghost" ? "text" : "outlined";
      return (
        <Button
          type="button"
          variant={variant}
          size="sm"
          disabled={!safeHref}
          onClick={() => safeHref && navigate(safeHref)}
          trailingIcon={<ArrowUpRight className="size-3.5" aria-hidden="true" />}
        >
          {props.label}
        </Button>
      );
    },

    Divider: () => <Divider />,
  },
  actions: {},
});

export type MixedMessagePart = { kind: "markdown"; text: string } | { kind: "spec"; spec: Spec };

/**
 * Splits a mixed Markdown + ```spec JSONL assistant message into alternating
 * prose blocks and progressively compiled `json-render` Spec trees.
 * Works identically during live streaming and when reloading stored history.
 */
export function parseMixedJsonRenderMessage(rawText: string): MixedMessagePart[] {
  if (!rawText.includes("```spec")) {
    return [{ kind: "markdown", text: rawText }];
  }

  const { segments } = splitSpecText(rawText);
  const parts: MixedMessagePart[] = [];
  let pendingSpec: Spec | null = null;

  const flushSpec = () => {
    if (
      pendingSpec &&
      typeof pendingSpec.root === "string" &&
      pendingSpec.root.length > 0 &&
      pendingSpec.elements &&
      typeof pendingSpec.elements === "object"
    ) {
      parts.push({ kind: "spec", spec: pendingSpec });
    }
    pendingSpec = null;
  };

  for (const seg of segments) {
    if (seg.type === "patch") {
      if (!pendingSpec) pendingSpec = { root: "", elements: {} };
      try {
        applySpecPatch(pendingSpec, seg.patch);
      } catch {
        // Ignore incomplete/invalid patch lines while streaming
      }
      continue;
    }

    flushSpec();
    const trimmed = seg.text.trim();
    if (trimmed) {
      parts.push({ kind: "markdown", text: seg.text });
    }
  }

  flushSpec();
  return parts;
}

export function JsonRenderBlock({
  spec,
  isStreaming = false,
}: {
  spec: Spec;
  isStreaming?: boolean;
}) {
  const router = useRouter();
  const navigate = useMemo(
    () => (path: string) => {
      const safePath = sanitizeAiNavigationPath(path);
      if (safePath) router.push(safePath);
    },
    [router],
  );

  return (
    <div className="my-2 w-full">
      <JSONUIProvider registry={lmsJsonRenderRegistry} navigate={navigate}>
        <Renderer spec={spec} registry={lmsJsonRenderRegistry} loading={isStreaming} />
      </JSONUIProvider>
    </div>
  );
}
