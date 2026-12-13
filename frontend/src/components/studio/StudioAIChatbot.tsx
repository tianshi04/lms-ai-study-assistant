"use client";

import { useCallback, useMemo } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useAgentContext } from "@copilotkit/react-core/v2";
import { CopilotProvider } from "@/components/providers/CopilotProvider";
import { useAuth } from "@/components/providers/AuthProvider";
import { AIChatbotShell } from "@/components/ai/AIChatbotShell";
import { useAskUserTool } from "@/components/ai/tools/useAskUserTool";
import { useScreenTools } from "@/components/ai/tools/useScreenTools";
import {
  useNavigationTools,
  type NavigationValidationResult,
} from "@/components/ai/tools/useNavigationTools";
import { sanitizeRedirectPath } from "@/lib/safe_redirect";
import { useStudioActiveContext } from "@/lib/studio_ai_context_store";

const STUDIO_AGENT_ID = "studioAgent";

const STUDIO_VISUALIZATION_DESIGN_SKILL = `Bạn đang thiết kế biểu đồ hoặc bảng trực quan tương tác cho Giảng viên trong LMS Studio (được hiển thị bên trong khung sidebar rộng ~360-440px và có thể phóng to toàn màn hình).
- Bố cục fluid 100% width, font sans-serif rõ ràng, nhãn hoàn toàn bằng tiếng Việt, màu sắc tương phản cao dễ đọc.
- Ưu tiên SVG / Canvas nhẹ tự chạy (hoặc Chart.js gọn), tránh phụ thuộc ảnh ngoài.
- Phù hợp cho: biểu đồ phân bố điểm lớp học, so sánh tỉ lệ hoàn thành giữa các tuần/bài, biểu đồ cân đối loại học liệu (Video/Reading/Quiz/Assignment).`;

function getStudioSuggestions(pathname: string): readonly string[] {
  if (pathname.includes("/curriculum")) {
    return [
      "Rà soát cấu trúc giáo trình khóa học này",
      "Kiểm tra xem tuần nào đang thiếu bài kiểm tra",
      "Gợi ý mục tiêu học tập theo Bloom's Taxonomy",
    ];
  }
  if (pathname.includes("/gradebook")) {
    return [
      "Phân tích tổng quan điểm và tiến độ lớp học",
      "Lọc nhanh nhóm học viên đang học hoặc chưa hoàn thành",
      "Xuất bảng điểm hiện tại ra file CSV",
    ];
  }
  if (pathname.includes("/question-bank")) {
    return [
      "Đánh giá phân bổ số lượng câu hỏi trong các ngân hàng",
      "Gợi ý 3 câu hỏi trắc nghiệm theo mức Vận dụng (Bloom)",
      "Mở form tạo bộ câu hỏi mới",
    ];
  }
  if (pathname.includes("/grading")) {
    return [
      "Tóm tắt tình hình hàng đợi chấm bài hiện tại",
      "Chuyển sang tab bài cần ưu tiên hoặc phúc khảo",
      "Gợi ý mẫu nhận xét phản hồi mang tính xây dựng",
    ];
  }
  return [
    "Tóm tắt những gì đang hiển thị trên trang Studio này",
    "Gợi ý cấu trúc khóa học mới theo Backward Design",
    "Mở danh sách khóa học của tôi",
  ];
}

function getStudioContextChip(
  pathname: string,
  studioContext: ReturnType<typeof useStudioActiveContext>,
): string | null {
  if (!studioContext) {
    if (pathname.includes("/courses/new")) return "Studio · Tạo khóa học mới";
    if (pathname.includes("/grading")) return "Studio · Chấm bài & Phúc khảo";
    if (pathname.includes("/financial-aid")) return "Studio · Duyệt Học bổng";
    if (pathname.includes("/qna")) return "Studio · Hỏi đáp lớp học";
    return "LMS Studio";
  }

  switch (studioContext.pageType) {
    case "studio_curriculum":
      return `${studioContext.courseTitle} · Giáo trình (${studioContext.weekCount} tuần)`;
    case "studio_gradebook":
      return `${studioContext.courseTitle} · Bảng điểm (${studioContext.totalEnrolled} HV)`;
    case "studio_question_bank":
      return studioContext.selectedBankTitle
        ? `Ngân hàng: ${studioContext.selectedBankTitle} (${studioContext.selectedBankQuestionCount} câu)`
        : `Ngân hàng câu hỏi (${studioContext.bankCount} bộ)`;
    case "studio_grading":
      return `${studioContext.courseTitle} · Chấm bài (${studioContext.totalItems} bài)`;
  }
}

export function StudioAIChatbot() {
  return (
    <CopilotProvider openGenerativeUI={{ designSkill: STUDIO_VISUALIZATION_DESIGN_SKILL }}>
      <StudioAIChatbotPanel />
    </CopilotProvider>
  );
}

function StudioAIChatbotPanel() {
  const router = useRouter();
  const pathname = usePathname() || "/studio";
  const { userRole } = useAuth();
  const studioContext = useStudioActiveContext();

  const handleSafeNavigate = useCallback(
    (path: string) => {
      const safePath = sanitizeRedirectPath(path, "");
      if (!safePath) return;
      router.push(safePath);
    },
    [router],
  );

  const validateNavigationPath = useCallback((path: string): NavigationValidationResult => {
    const safePath = sanitizeRedirectPath(path, "");
    const pathOnly = safePath.split(/[?#]/)[0];
    const matchesPrefix = (prefix: string) =>
      pathOnly === prefix || pathOnly.startsWith(`${prefix}/`);

    if (!safePath || !matchesPrefix("/studio")) {
      return {
        allowed: false,
        reason: "Trợ lý Studio chỉ hỗ trợ điều hướng bên trong không gian /studio.",
      };
    }

    return { allowed: true, safePath };
  }, []);

  const agentContextValue = useMemo(
    () => ({
      currentPath: pathname,
      role: (userRole || "USER_ROLE_INSTRUCTOR").replace(/^USER_ROLE_/, ""),
      studioContext,
    }),
    [pathname, userRole, studioContext],
  );

  useAgentContext({
    description:
      "Ngữ cảnh LMS Studio gồm đường dẫn hiện tại, vai trò giảng viên/quản trị và dữ liệu cấu trúc trang Studio đang mở (giáo trình, bảng điểm, ngân hàng câu hỏi, chấm bài)",
    value: agentContextValue,
  });

  useAskUserTool({ agentId: STUDIO_AGENT_ID });
  useScreenTools({ agentId: STUDIO_AGENT_ID });
  useNavigationTools({
    agentId: STUDIO_AGENT_ID,
    onNavigate: handleSafeNavigate,
    validateNavigationPath,
  });

  const suggestions = useMemo(() => getStudioSuggestions(pathname), [pathname]);
  const contextChip = useMemo(
    () => getStudioContextChip(pathname, studioContext),
    [pathname, studioContext],
  );

  return (
    <AIChatbotShell
      agentId={STUDIO_AGENT_ID}
      title="Trợ lý Studio"
      tooltipLabel="Trợ lý AI Studio"
      contextChip={contextChip}
      welcomeTitle="Trợ lý Giảng dạy & Thiết kế Giáo trình"
      welcomeDescription="Hỗ trợ rà soát giáo trình, phân tích bảng điểm lớp học, soạn câu hỏi và điều khiển nhanh không gian Studio."
      suggestions={suggestions}
      placeholder="Hỏi về giáo trình, bảng điểm, câu hỏi…"
    />
  );
}
