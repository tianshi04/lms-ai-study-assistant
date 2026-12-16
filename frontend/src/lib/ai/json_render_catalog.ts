import { defineCatalog } from "@json-render/core";
import { schema } from "@json-render/react/schema";
import { z } from "zod";

const toneSchema = z.enum(["neutral", "primary", "success", "warning", "danger"]);

/**
 * Compact, sidebar-friendly Generative UI catalog powered by `json-render`.
 * Shared between the server system prompt (`/copilotkit/route.ts`) and the
 * client Academic Calm renderer (`json_render_registry.tsx`).
 */
export const lmsJsonRenderCatalog = defineCatalog(schema, {
  components: {
    Stack: {
      description:
        "Flex layout container arranging child elements vertically (default) or horizontally inside the chat sidebar.",
      slots: ["default"],
      props: z.object({
        direction: z.enum(["vertical", "horizontal"]).optional(),
        gap: z.enum(["xs", "sm", "md"]).optional(),
        wrap: z.boolean().optional(),
      }),
    },
    Card: {
      description:
        "Compact content card for a single entity (course, certificate, KPI summary, review item). When `href` is provided, renders an internal navigation button.",
      slots: ["default"],
      props: z.object({
        title: z.string().optional(),
        subtitle: z.string().optional(),
        badge: z.string().optional(),
        badgeTone: toneSchema.optional(),
        href: z.string().optional(),
      }),
    },
    Text: {
      description: "Short text block or label inside a Card or Stack.",
      props: z.object({
        content: z.string(),
        variant: z.enum(["title", "body", "muted", "caption"]).optional(),
      }),
    },
    Badge: {
      description: "Compact status or category pill (level, status, subject).",
      props: z.object({
        label: z.string(),
        tone: toneSchema.optional(),
      }),
    },
    Metric: {
      description:
        "Highlighted single KPI tile (progress %, course count, average score, pending reviews).",
      props: z.object({
        label: z.string(),
        value: z.string(),
        detail: z.string().optional(),
        tone: toneSchema.optional(),
      }),
    },
    ProgressBar: {
      description: "Percentage progress bar (0–100) with optional label and caption.",
      props: z.object({
        label: z.string().optional(),
        value: z.number(),
        max: z.number().optional(),
        caption: z.string().optional(),
      }),
    },
    KeyValueList: {
      description: "Compact label-value list summarizing course metadata, stats, or applications.",
      props: z.object({
        items: z.array(
          z.object({
            label: z.string(),
            value: z.string(),
          }),
        ),
      }),
    },
    Alert: {
      description: "Callout box for tips, deadline warnings, or permission notices.",
      props: z.object({
        title: z.string().optional(),
        message: z.string(),
        tone: z.enum(["info", "success", "warning", "danger"]).optional(),
      }),
    },
    LinkButton: {
      description:
        "Safe internal navigation button (e.g., `/courses/[slug]`, `/learn/[courseId]`, `/verify/[certId]`).",
      props: z.object({
        label: z.string(),
        href: z.string(),
        variant: z.enum(["primary", "secondary", "ghost"]).optional(),
      }),
    },
    Divider: {
      description: "Subtle horizontal separator between sections.",
      props: z.object({}),
    },
  },
  actions: {},
});

/**
 * Compact English inline prompt (~1.9 KB vs ~19.4 KB default catalog.prompt())
 * covering only the 10 display components and flat JSONL RFC 6902 patch syntax.
 * Saves ~90% input tokens and improves adherence on fast models while enforcing
 * Vietnamese user-facing labels.
 */
export const JSON_RENDER_INLINE_PROMPT = `### Inline UI Spec (\`json-render\` — \`\`\`spec fenced JSONL)
When rendering structured data in the ~400px chat sidebar, write 1–2 brief Vietnamese sentences first, then emit a \`\`\`spec code block containing RFC 6902 JSONL patch lines (\`{"op":"add","path":...,"value":...}\`).
- Start with \`/root\`, then add each element under \`/elements/<id>\` (\`{ "type", "props", "children"?: string[] }\`).
- Do NOT use \`$state\`, \`$cond\`, \`repeat\`, or undefined components.
- Never repeat the full card contents as prose after the \`\`\`spec block.
- All visible labels, titles, metrics, and button text MUST be concise, natural Vietnamese.
- Every \`href\` MUST be a valid relative internal path starting with \`/\` using real IDs/slugs from context or tool results.

Allowed components:
- \`Stack\`: \`{ direction?: "vertical"|"horizontal", gap?: "xs"|"sm"|"md", wrap?: boolean }\` (children; prefer vertical, use horizontal+wrap only for badges/metrics/buttons)
- \`Card\`: \`{ title?: string, subtitle?: string, badge?: string, badgeTone?: Tone, href?: string }\` (children; \`href\` adds an "Mở" link button)
- \`Text\`: \`{ content: string, variant?: "title"|"body"|"muted"|"caption" }\`
- \`Badge\`: \`{ label: string, tone?: Tone }\`
- \`Metric\`: \`{ label: string, value: string, detail?: string, tone?: Tone }\`
- \`ProgressBar\`: \`{ label?: string, value: number, max?: number, caption?: string }\`
- \`KeyValueList\`: \`{ items: Array<{ label: string, value: string }> }\`
- \`Alert\`: \`{ title?: string, message: string, tone?: "info"|"success"|"warning"|"danger" }\`
- \`LinkButton\`: \`{ label: string, href: string, variant?: "primary"|"secondary"|"ghost" }\`
- \`Divider\`: \`{}\`
Where \`Tone = "neutral"|"primary"|"success"|"warning"|"danger"\`.

Example:
\`\`\`spec
{"op":"add","path":"/root","value":"root"}
{"op":"add","path":"/elements/root","value":{"type":"Stack","props":{"gap":"sm"},"children":["c1"]}}
{"op":"add","path":"/elements/c1","value":{"type":"Card","props":{"title":"Machine Learning Cơ bản","subtitle":"Đại học Bách Khoa","badge":"Cơ bản","badgeTone":"primary","href":"/courses/ml-basics"},"children":["p1"]}}
{"op":"add","path":"/elements/p1","value":{"type":"ProgressBar","props":{"label":"Tiến độ","value":65,"caption":"65%"}}}
\`\`\``;
