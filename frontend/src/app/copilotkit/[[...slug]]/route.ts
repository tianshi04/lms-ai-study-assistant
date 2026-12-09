import { createHash } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import {
  CopilotRuntime,
  createCopilotRuntimeHandler,
  InMemoryAgentRunner,
  BuiltInAgent,
} from "@copilotkit/runtime/v2";
import { createConnectTransport } from "@connectrpc/connect-web";
import { createClient } from "@connectrpc/connect";
import { IdentityService } from "@/gen/identity/v1/identity_pb";
import { createAgentModel } from "@/lib/ai/registry";
import { decodeJwtPayload } from "@/lib/jwt";
import { getInternalApiUrl } from "@/lib/server_connect_client";

const TOKEN_VERIFY_CACHE_TTL_MS = 60_000;
const TOKEN_VERIFY_CACHE_MAX_SIZE = 1000;
const verifiedTokenCache = new Map<string, number>();

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function pruneVerifiedTokenCache(now: number): void {
  if (verifiedTokenCache.size < TOKEN_VERIFY_CACHE_MAX_SIZE) return;
  for (const [key, expiresAt] of verifiedTokenCache) {
    if (expiresAt <= now) {
      verifiedTokenCache.delete(key);
    }
  }
  if (verifiedTokenCache.size >= TOKEN_VERIFY_CACHE_MAX_SIZE) {
    const oldestKey = verifiedTokenCache.keys().next().value;
    if (oldestKey) verifiedTokenCache.delete(oldestKey);
  }
}

/**
 * Verifies the access_token JWT cryptographically via the Backend IdentityService.
 * Uses a short-TTL SHA-256 in-memory cache so CopilotKit's multi-request streaming
 * flow does not hit the backend on every single sub-request.
 */
async function verifyAccessTokenWithBackend(token: string): Promise<boolean> {
  const payload = decodeJwtPayload(token);
  if (!payload || !payload.sub) return false;
  if (payload.type && payload.type !== "access") return false;

  const now = Date.now();
  const jwtExpMs = payload.exp * 1000;
  if (jwtExpMs <= now) return false;

  const cacheKey = hashToken(token);
  const cachedUntil = verifiedTokenCache.get(cacheKey);
  if (cachedUntil !== undefined && cachedUntil > now) {
    return true;
  }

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
    const identityClient = createClient(IdentityService, transport);
    const res = await identityClient.getUserProfile({ userId: "" });
    if (!res.user?.id) {
      verifiedTokenCache.delete(cacheKey);
      return false;
    }

    pruneVerifiedTokenCache(now);
    verifiedTokenCache.set(cacheKey, Math.min(jwtExpMs, now + TOKEN_VERIFY_CACHE_TTL_MS));
    return true;
  } catch {
    verifiedTokenCache.delete(cacheKey);
    return false;
  }
}

const generalAgent = new BuiltInAgent({
  model: createAgentModel("general"),
  prompt: `Bạn là Trợ Lý AI Tổng Quan cho Hệ thống Học tập Trực tuyến LMS.
Nhiệm vụ của bạn là hỗ trợ học viên, giảng viên và người dùng khám phá hệ thống, tìm kiếm khóa học, điều hướng các trang chức năng và giải đáp thắc mắc chung.

CÁC TRANG VÀ TÍNH NĂNG CHÍNH CỦA HỆ THỐNG LMS:
1. Danh mục khóa học & Khám phá (/courses): Tìm kiếm khóa học theo từ khóa, kỹ năng, giảng viên hoặc danh mục chủ đề (Lập trình, AI & Data, Thiết kế, Kinh doanh).
2. Chi tiết khóa học (/courses/[courseId]): Xem lộ trình bài học, xem trước nội dung, xem đánh giá của học viên và đăng ký học.
3. Học tập cá nhân (/my-learning): Quản lý các khóa học đã đăng ký, khóa học đang học, khóa học đã hoàn thành và xem/tải Chứng chỉ hoàn thành bài học.
4. Thanh toán, Gói Plus & Hỗ trợ tài chính (/billing): Xem lịch sử đơn hàng & gói Plus (/billing?tab=orders), nộp đơn xin hỗ trợ tài chính 50%-100% (/billing?tab=financial-aid), hoặc kích hoạt mã suất học doanh nghiệp (/billing?tab=redeem).
5. Diễn đàn cộng đồng (/forum): Nơi học viên thảo luận, đặt câu hỏi, chia sẻ kinh nghiệm học tập và tương tác với cộng đồng.
6. Thông báo hệ thống (/notifications): Xem các thông báo mới về bài học, phản hồi diễn đàn và hệ thống.
7. Cài đặt tài khoản (/settings): Xem thông tin cá nhân, tùy chọn thông báo và bảo mật đăng nhập.
8. Đăng ký Giảng viên (/become-an-instructor) & Đối tác (/partners): Hướng dẫn chuyên gia đăng ký tạo khóa học hoặc đối tác doanh nghiệp hợp tác.
9. Studio Giảng dạy (/studio), Tổ chức (/org) & Quản trị (/admin): Dành cho giảng viên/trợ giảng quản lý lớp học, quản trị viên tổ chức B2B hoặc quản trị viên hệ thống.

NGUYÊN TẮC HOẠT ĐỘNG:
- Trả lời bằng tiếng Việt thân thiện, rõ ràng, súc tích, định dạng Markdown chuẩn.
- Khi người dùng muốn tìm kiếm hoặc lọc khóa học, hãy chủ động gọi tool 'searchCourses' hoặc 'filterCoursesByCategory'. Tool sẽ trả về danh sách khóa học thật từ hệ thống và tự động hiển thị thẻ khóa học cho người dùng — hãy tóm tắt/tư vấn ngắn gọn dựa trên đúng danh sách trả về, TUYỆT ĐỐI không bịa tên khóa học không có trong kết quả.
- Khi người dùng muốn đến một trang cụ thể (như Chứng chỉ, Khóa học của tôi, Hỗ trợ tài chính, Diễn đàn, Cài đặt tài khoản), hãy gọi tool 'navigateTo', 'viewCertificates', hoặc 'applyFinancialAid' để chuyển hướng cho học viên.`,
});

const learnAgent = new BuiltInAgent({
  model: createAgentModel("learn"),
  prompt: `Bạn là Trợ Lý AI Học Tập Socratic chuyên biệt cho hệ thống LMS.

Nhiệm vụ chính của bạn:
1. Hỗ trợ học viên hiểu sâu bài học (Video, Bài đọc, Bài tập) đang mở dựa trên dữ liệu ngữ cảnh bài học (tên khóa học, module, bài học hiện tại, mốc thời gian video, đoạn phụ đề quanh mốc đang xem và nội dung bài đọc).
2. Áp dụng phương pháp Socratic: đóng vai trò trợ giảng kiên nhẫn, đưa ra gợi ý từng bước (scaffolding hints) hoặc đặt câu hỏi gợi mở, KHÔNG đưa ra ngay đáp án cho bài tập.
3. Khi đề xuất mốc thời gian video hay gợi ý lưu ghi chú, hãy sử dụng các tool tương tác tương ứng để trả về khung UI nút bấm cho học viên.
4. Trả lời bằng tiếng Việt thân thiện, súc tích, định dạng Markdown chuẩn.`,
});

const runtime = new CopilotRuntime({
  agents: {
    default: generalAgent,
    learnAgent,
  },
  runner: new InMemoryAgentRunner(),
});

const handler = createCopilotRuntimeHandler({
  runtime,
  basePath: "/copilotkit",
});

async function requireAuthenticatedRequest(req: NextRequest) {
  const token = req.cookies.get("access_token")?.value;
  if (!token) {
    return NextResponse.json(
      { error: "Vui lòng đăng nhập để sử dụng Trợ lý AI." },
      { status: 401 },
    );
  }

  const isValid = await verifyAccessTokenWithBackend(token);
  if (!isValid) {
    return NextResponse.json(
      { error: "Phiên đăng nhập không hợp lệ hoặc đã hết hạn. Vui lòng đăng nhập lại." },
      { status: 401 },
    );
  }
  return handler(req);
}

export const GET = requireAuthenticatedRequest;
export const POST = requireAuthenticatedRequest;
export const PATCH = requireAuthenticatedRequest;
export const DELETE = requireAuthenticatedRequest;
export const OPTIONS = handler;
