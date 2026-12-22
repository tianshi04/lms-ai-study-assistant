import { createHash } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { generateText, Output } from "ai";
import { z } from "zod";
import { createConnectTransport } from "@connectrpc/connect-web";
import { createClient } from "@connectrpc/connect";
import { AssessmentService } from "@/gen/assessment/v1/assessment_pb";
import { createAgentModel, parseModelSpec } from "@/lib/ai/registry";
import { decodeJwtPayload } from "@/lib/jwt";
import { getInternalApiUrl } from "@/lib/server_connect_client";
import {
  buildExtractionChunks,
  ChunkExtractionResultSchema,
  findUncoveredQuestionSpans,
  getReferenceTail,
  TABULAR_ROWS_PER_CHUNK,
  type ExtractionChunkPlan,
  type ExtractionStreamEvent,
  type ParsedBlockInput,
} from "@/lib/ai/question_import_schema";

const TOKEN_VERIFY_CACHE_TTL_MS = 60_000;
const TOKEN_VERIFY_CACHE_MAX_SIZE = 500;
const MAX_TOTAL_REQUEST_CHARS = 250_000;
const verifiedCourseAccessCache = new Map<string, number>();

function pruneAccessCache(now: number): void {
  if (verifiedCourseAccessCache.size < TOKEN_VERIFY_CACHE_MAX_SIZE) return;
  for (const [k, exp] of verifiedCourseAccessCache) {
    if (exp <= now) verifiedCourseAccessCache.delete(k);
  }
  while (verifiedCourseAccessCache.size >= TOKEN_VERIFY_CACHE_MAX_SIZE) {
    const oldest = verifiedCourseAccessCache.keys().next().value;
    if (!oldest) break;
    verifiedCourseAccessCache.delete(oldest);
  }
}

/**
 * Verifies BOTH JWT validity AND course-level MANAGE_CURRICULUM authorization via Backend
 * AssessmentService.listQuestionBanks (enforcing the 3-layer security model).
 */
async function verifyCourseStaffAccess(
  token: string,
  courseId: string,
): Promise<"OK" | "UNAUTHORIZED" | "FORBIDDEN"> {
  const payload = decodeJwtPayload(token);
  if (!payload?.sub) return "UNAUTHORIZED";
  if (payload.type && payload.type !== "access") return "UNAUTHORIZED";
  const now = Date.now();
  const jwtExpMs = payload.exp * 1000;
  if (jwtExpMs <= now) return "UNAUTHORIZED";

  const cacheKey = `${createHash("sha256").update(token).digest("hex")}:${courseId}`;
  const cachedUntil = verifiedCourseAccessCache.get(cacheKey);
  if (cachedUntil !== undefined && cachedUntil > now) return "OK";

  try {
    const transport = createConnectTransport({
      baseUrl: getInternalApiUrl(),
      interceptors: [
        (next) => async (req) => {
          req.header.set("Authorization", `Bearer ${token}`);
          return await next(req);
        },
      ],
    });
    const assessmentClient = createClient(AssessmentService, transport);
    await assessmentClient.listQuestionBanks({ courseId });

    pruneAccessCache(now);
    verifiedCourseAccessCache.set(cacheKey, Math.min(jwtExpMs, now + TOKEN_VERIFY_CACHE_TTL_MS));
    return "OK";
  } catch (err) {
    verifiedCourseAccessCache.delete(cacheKey);
    const msg = err instanceof Error ? err.message.toLowerCase() : "";
    if (msg.includes("permission") || msg.includes("quyền")) {
      return "FORBIDDEN";
    }
    return "UNAUTHORIZED";
  }
}

const IMAGE_DATA_URI_RE = /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;
const MAX_VISION_IMAGE_BLOCKS = 30;

const RequestBodySchema = z.object({
  courseId: z.string().min(1).max(128),
  detectedFormat: z.enum(["docx", "xlsx", "csv", "pdf", "pdf_scan", "image"]),
  headerRow: z.string().max(2000).optional().default(""),
  blocks: z
    .array(
      z.object({
        blockId: z.number().int(),
        sourceRef: z.string().max(200),
        sectionHeading: z.string().max(240).default(""),
        text: z.string().max(4000),
        blockKind: z.string().max(32).default("PARAGRAPH"),
        imageDataUri: z
          .string()
          .max(4_000_000)
          .refine((val) => val === "" || IMAGE_DATA_URI_RE.test(val), {
            message: "Định dạng dữ liệu hình ảnh không hợp lệ.",
          })
          .optional()
          .default(""),
      }),
    )
    .min(1)
    .max(1500),
  answerKeyText: z.string().max(20_000).optional().default(""),
  courseTitle: z.string().max(200).optional().default(""),
  defaultTopic: z.string().max(160).optional().default("Tổng quan"),
});

/**
 * Fast-path parser for common answer-key tables (e.g. "1-A, 2-B", "1. C", "Câu 1: A, B", "1 | B").
 */
function parseStructuredAnswerKey(raw: string): Map<number, string> {
  const map = new Map<number, string>();
  if (!raw.trim()) return map;
  const pairRe =
    /(?:^|[\s,;|])(?:câu|cau|q|question)?\s*(\d{1,4})\s*(?:[:.\-|]|\s*\|\s*)\s*([A-F](?:\s*[,/&+]\s*[A-F])*|đúng|sai|true|false)(?=$|[\s,;|])/gi;
  for (const match of raw.matchAll(pairRe)) {
    const num = Number.parseInt(match[1], 10);
    const ans = match[2].trim().toUpperCase();
    if (Number.isFinite(num) && num > 0 && ans) {
      map.set(num, ans);
    }
  }
  return map;
}

function buildAnswerKeySliceForChunk(
  chunk: ExtractionChunkPlan,
  rawAnswerKey: string,
  parsedMap: Map<number, string>,
): string {
  if (!rawAnswerKey.trim()) return "";

  if (parsedMap.size > 0) {
    const mentionedNums = new Set<number>();
    const qNumRe = /(?:câu|cau|question|bài|bai|q)?\s*(\d{1,4})\s*[:.)\-|]/gi;
    for (const b of chunk.blocks) {
      for (const m of b.text.matchAll(qNumRe)) {
        const n = Number.parseInt(m[1], 10);
        if (parsedMap.has(n)) mentionedNums.add(n);
      }
    }
    if (mentionedNums.size > 0) {
      const lines = Array.from(mentionedNums)
        .sort((a, b) => a - b)
        .map((n) => `Câu ${n}: ${parsedMap.get(n)}`);
      return lines.join("\n");
    }
    // Tabular fallback: use row position offset if no explicit number matched
    const startIdx = chunk.chunkIndex * TABULAR_ROWS_PER_CHUNK + 1;
    const endIdx = startIdx + chunk.blocks.length + 2;
    const fallbackLines: string[] = [];
    for (let n = startIdx; n <= endIdx; n += 1) {
      if (parsedMap.has(n)) fallbackLines.push(`Câu ${n}: ${parsedMap.get(n)}`);
    }
    if (fallbackLines.length > 0) return fallbackLines.join("\n");
  }

  // Short unstructured answer key fallback (capped to avoid bloating prompt)
  return rawAnswerKey.slice(0, 1800);
}

/** Parallel AI calls per import; tune `COPILOT_IMPORT_CONCURRENCY` to the API key's rate limit. */
function getImportConcurrency(): number {
  const parsed = Number.parseInt(process.env.COPILOT_IMPORT_CONCURRENCY ?? "", 10);
  return parsed > 0 ? Math.min(parsed, MAX_CONCURRENCY) : DEFAULT_CONCURRENCY;
}

function getImportLanguageModel() {
  const override = process.env.COPILOT_IMPORT_MODEL;
  if (override?.trim()) {
    const { adapter, modelId } = parseModelSpec(override, "learn");
    return adapter.createLanguageModel(modelId);
  }
  return createAgentModel("learn");
}

const SYSTEM_PROMPT = `Bạn là chuyên gia chuẩn hóa dữ liệu Ngân hàng câu hỏi cho Hệ thống LMS (tiếng Việt).
Nhiệm vụ: Trích xuất TẤT CẢ các câu hỏi hợp lệ từ đoạn tài liệu đã được parse sang JSON chuẩn theo schema.

QUY TẮC NHẬN DIỆN ĐÁP ÁN ĐÚNG (CỰC KỲ QUAN TRỌNG):
1. Trong tài liệu Word/Excel, giảng viên thường đánh dấu đáp án đúng bằng các thẻ định dạng sau:
   - In đậm: **...**
   - Gạch chân: <u>...</u>
   - Màu chữ nổi (đỏ/xanh...): [COLOR:#...]...[/COLOR]
   - Tô nền highlight: [HIGHLIGHT:...]...[/HIGHLIGHT] hoặc [BG:#...]...[/BG]
   - Ký hiệu * trước đáp án, cột "Đáp án đúng" trong bảng Excel, hoặc "Bảng đáp án tham khảo" đính kèm.
2. CHỈ đặt isCorrect = true khi có dấu hiệu rõ ràng từ tài liệu hoặc bảng đáp án. TUYỆT ĐỐI KHÔNG tự đoán bừa đáp án nếu tài liệu không đánh dấu — khi đó hãy đặt tất cả isCorrect = false, confidence = "LOW", và thêm cảnh báo "Chưa xác định được đáp án đúng từ tài liệu gốc" vào warnings.
3. Khi xuất optionText và text, hãy gỡ bỏ các thẻ kỹ thuật [COLOR:...], [/COLOR], [HIGHLIGHT:...], [/HIGHLIGHT], [BG:...], [/BG], <u>, </u>, ký hiệu A., B., C., D. ở đầu lựa chọn, và số thứ tự "Câu 1:" ở đầu câu hỏi. Giữ nguyên nội dung chuyên môn, code hoặc công thức.
4. Phân loại questionType chính xác:
   - SINGLE_CHOICE: 1 đáp án đúng (mặc định cho trắc nghiệm thông thường).
   - MULTIPLE_CHOICE: từ 2 đáp án đúng trở lên.
   - TRUE_FALSE: câu Đúng/Sai (2 lựa chọn Đúng/Sai hoặc True/False).
   - Câu điền từ vào chỗ trống không có lựa chọn A/B/C/D KHÔNG được hỗ trợ: vẫn xuất câu hỏi với questionType = SINGLE_CHOICE, options = [], confidence = "LOW" và thêm cảnh báo "Câu điền từ không được hỗ trợ, hãy bổ sung các lựa chọn" vào warnings. Nếu tài liệu có ghi đáp án của câu đó, hãy chép đáp án vào explanation theo dạng "Đáp án gốc: ...".
5. Bắt buộc điền sourceBlockIds là mảng các số nguyên block_id đứng sau dấu # trong tiền tố [#12] của các dòng thuộc câu hỏi đó.
6. Nếu đoạn văn bị cắt dở ở mép hoặc không chứa câu hỏi nào (chỉ là lời giới thiệu, tiêu đề chung), hãy bỏ qua, không bịa câu hỏi.
7. Luôn viết warnings và explanation (nếu có trong tài liệu) bằng tiếng Việt rõ ràng.`;

function buildChunkUserPrompt(params: {
  detectedFormat: string;
  headerRow: string;
  courseTitle: string;
  defaultTopic: string;
  chunk: ExtractionChunkPlan;
  answerKeySlice: string;
  referenceTail: ParsedBlockInput[];
}): string {
  const {
    detectedFormat,
    headerRow,
    courseTitle,
    defaultTopic,
    chunk,
    answerKeySlice,
    referenceTail,
  } = params;
  const lines: string[] = [];
  if (courseTitle) lines.push(`Khóa học: ${courseTitle}`);
  lines.push(`Định dạng nguồn: ${detectedFormat.toUpperCase()}`);
  lines.push(`Chủ đề mặc định (nếu không có tiêu đề chương): ${defaultTopic}`);
  if (chunk.sectionHeading) {
    lines.push(`Tiêu đề chương/phần hiện tại: ${chunk.sectionHeading}`);
  }
  if (headerRow) {
    lines.push(`Dòng tiêu đề cột (Header): ${headerRow}`);
  }
  if (answerKeySlice) {
    lines.push(`\n--- BẢNG ĐÁP ÁN THAM KHẢO CHO PHẦN NÀY ---\n${answerKeySlice}`);
  }
  lines.push(`\n--- NỘI DUNG CẦN TRÍCH XUẤT (${chunk.label}) ---`);
  for (const b of chunk.blocks) {
    const secPrefix = b.sectionHeading ? `[Chương: ${b.sectionHeading}] ` : "";
    lines.push(`[#${b.blockId} | ${b.sourceRef}] ${secPrefix}${b.text}`);
  }
  if (referenceTail.length > 0) {
    lines.push(
      "\n--- PHẦN CUỐI TÀI LIỆU (CHỈ ĐỂ TRA ĐÁP ÁN: không trích xuất câu hỏi hay answerKeyEntries từ phần này) ---",
      ...referenceTail.map((b) => b.text),
    );
  }
  return lines.join("\n");
}

const DEFAULT_CONCURRENCY = 12;
const MAX_CONCURRENCY = 32;
const MAX_RETRIES_PER_CHUNK = 2;

export async function POST(req: NextRequest) {
  const token = req.cookies.get("access_token")?.value;
  if (!token) {
    return NextResponse.json(
      { error: "Vui lòng đăng nhập để sử dụng tính năng trích xuất AI." },
      { status: 401 },
    );
  }
  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return NextResponse.json({ error: "Dữ liệu yêu cầu không phải JSON hợp lệ." }, { status: 400 });
  }

  const parsedBody = RequestBodySchema.safeParse(rawBody);
  if (!parsedBody.success) {
    return NextResponse.json(
      { error: "Dữ liệu đầu vào không hợp lệ.", details: parsedBody.error.flatten() },
      { status: 400 },
    );
  }

  const { courseId, detectedFormat, headerRow, blocks, answerKeyText, courseTitle, defaultTopic } =
    parsedBody.data;

  const accessResult = await verifyCourseStaffAccess(token, courseId);
  if (accessResult === "FORBIDDEN") {
    return NextResponse.json(
      { error: "Bạn không có quyền quản lý ngân hàng câu hỏi của khóa học này." },
      { status: 403 },
    );
  }
  if (accessResult !== "OK") {
    return NextResponse.json(
      { error: "Phiên đăng nhập không hợp lệ hoặc đã hết hạn." },
      { status: 401 },
    );
  }

  const imagePageCount = blocks.filter(
    (b) => b.blockKind === "IMAGE_PAGE" || Boolean(b.imageDataUri),
  ).length;
  if (imagePageCount > MAX_VISION_IMAGE_BLOCKS) {
    return NextResponse.json(
      {
        error: `Tối đa ${MAX_VISION_IMAGE_BLOCKS} trang ảnh Vision AI mỗi lượt trích xuất.`,
      },
      { status: 413 },
    );
  }

  const totalChars =
    headerRow.length + answerKeyText.length + blocks.reduce((sum, b) => sum + b.text.length, 0);
  if (totalChars > MAX_TOTAL_REQUEST_CHARS) {
    return NextResponse.json(
      {
        error: `Phạm vi trích xuất vượt quá giới hạn tối đa ${MAX_TOTAL_REQUEST_CHARS.toLocaleString("vi-VN")} ký tự/lượt. Hãy thu hẹp phạm vi xử lý và thử lại.`,
      },
      { status: 413 },
    );
  }

  const chunks = buildExtractionChunks(detectedFormat, blocks as ParsedBlockInput[]);
  if (chunks.length === 0) {
    return NextResponse.json(
      { error: "Không có khối dữ liệu nào để trích xuất." },
      { status: 400 },
    );
  }

  const answerKeyMap = parseStructuredAnswerKey(answerKeyText);
  const model = getImportLanguageModel();
  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      const emit = (event: ExtractionStreamEvent) => {
        try {
          controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
        } catch {
          // Stream closed by client abort
        }
      };

      emit({
        type: "plan",
        totalChunks: chunks.length,
        chunks: chunks.map((c) => ({
          chunkIndex: c.chunkIndex,
          label: c.label,
          blockCount: c.blocks.length,
        })),
      });

      let nextIdx = 0;
      let succeededChunks = 0;
      let failedChunks = 0;
      const coveredBlockIds = new Set<number>();

      const runChunkExtraction = async (current: ExtractionChunkPlan, isRecovery = false) => {
        const isVisionChunk = current.blocks.some(
          (b) => b.blockKind === "IMAGE_PAGE" && Boolean(b.imageDataUri),
        );
        const answerKeySlice = buildAnswerKeySliceForChunk(current, answerKeyText, answerKeyMap);
        const userPrompt = buildChunkUserPrompt({
          detectedFormat,
          headerRow,
          courseTitle,
          defaultTopic,
          chunk: current,
          answerKeySlice,
          referenceTail:
            chunks.length > 1 && (detectedFormat === "docx" || detectedFormat === "pdf")
              ? getReferenceTail(blocks as ParsedBlockInput[], current)
              : [],
        });

        let attempt = 0;
        let lastError = "Lỗi không xác định khi gọi AI.";
        let success = false;

        while (attempt <= MAX_RETRIES_PER_CHUNK && !req.signal.aborted) {
          try {
            const result = isVisionChunk
              ? await generateText({
                  model,
                  system: SYSTEM_PROMPT,
                  messages: [
                    {
                      role: "user",
                      content: [
                        {
                          type: "text",
                          text: `${userPrompt}\n\nHãy đọc trực tiếp toàn bộ câu hỏi, phương án, dấu khoanh/gạch chân/in đậm đáp án đúng và giải thích (nếu có) từ các hình ảnh trang đề thi dưới đây. Ghi đúng block_id tương ứng vào sourceBlockIds.`,
                        },
                        ...current.blocks.flatMap((b) =>
                          b.imageDataUri
                            ? [
                                {
                                  type: "text" as const,
                                  text: `[#${b.blockId} | ${b.sourceRef}]`,
                                },
                                {
                                  type: "image" as const,
                                  image: b.imageDataUri,
                                },
                              ]
                            : [],
                        ),
                      ],
                    },
                  ],
                  output: Output.object({ schema: ChunkExtractionResultSchema }),
                  abortSignal: req.signal,
                })
              : await generateText({
                  model,
                  system: SYSTEM_PROMPT,
                  prompt: userPrompt,
                  output: Output.object({ schema: ChunkExtractionResultSchema }),
                  abortSignal: req.signal,
                });

            const extracted = result.output?.questions ?? [];
            const answerKeyEntries = result.output?.answerKeyEntries ?? [];
            for (const q of extracted) {
              for (const id of q.sourceBlockIds ?? []) {
                coveredBlockIds.add(id);
              }
            }
            emit({
              type: "chunk_done",
              chunkIndex: current.chunkIndex,
              label: current.label,
              questions: extracted,
              answerKeyEntries,
              retried: attempt,
              ...(isRecovery ? { isRecovery: true } : {}),
            });
            if (!isRecovery) {
              succeededChunks += 1;
            }
            success = true;
            break;
          } catch (err) {
            if (req.signal.aborted) return;
            lastError =
              err instanceof Error ? err.message : "Không thể trích xuất JSON từ mô hình AI.";
            attempt += 1;
            if (attempt <= MAX_RETRIES_PER_CHUNK) {
              // Jitter keeps parallel chunks from retrying in lockstep after a rate limit
              const delayMs = 1000 * 2 ** attempt * (0.5 + Math.random() / 2);
              await new Promise((resolve) => setTimeout(resolve, delayMs));
            }
          }
        }

        if (!success && !req.signal.aborted && !isRecovery) {
          failedChunks += 1;
          emit({
            type: "chunk_error",
            chunkIndex: current.chunkIndex,
            label: current.label,
            error: lastError,
            blocks: current.blocks,
          });
        }
      };

      const worker = async () => {
        while (nextIdx < chunks.length) {
          if (req.signal.aborted) return;
          const current = chunks[nextIdx];
          nextIdx += 1;

          emit({
            type: "chunk_start",
            chunkIndex: current.chunkIndex,
            label: current.label,
          });

          await runChunkExtraction(current);
        }
      };

      const workers = Array.from({ length: Math.min(getImportConcurrency(), chunks.length) }, () =>
        worker(),
      );
      await Promise.all(workers);

      // Coverage Audit + Gap Recovery Pass (for large multi-chunk linear documents)
      if (
        !req.signal.aborted &&
        chunks.length > 1 &&
        detectedFormat !== "image" &&
        detectedFormat !== "pdf_scan" &&
        coveredBlockIds.size > 0
      ) {
        const recoverySpans = findUncoveredQuestionSpans(
          blocks as ParsedBlockInput[],
          coveredBlockIds,
        );
        await Promise.all(
          recoverySpans.map((span, idx) =>
            runChunkExtraction({ ...span, chunkIndex: chunks.length + idx }, true),
          ),
        );
      }

      if (!req.signal.aborted) {
        emit({
          type: "complete",
          totalChunks: chunks.length,
          succeededChunks,
          failedChunks,
        });
      }
      try {
        controller.close();
      } catch {
        // Already closed
      }
    },
  });

  return new NextResponse(stream, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}
