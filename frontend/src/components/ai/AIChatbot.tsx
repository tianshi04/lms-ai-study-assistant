"use client";

import { useMemo, useCallback, useState } from "react";
import { useAgentContext } from "@copilotkit/react-core/v2";
import { usePathname, useRouter } from "next/navigation";
import { AIChatbotShell } from "@/components/ai/AIChatbotShell";
import { DYNAMIC_UI_DESIGN_SKILL } from "@/components/ai/dynamic_ui_design_skill";
import { WORKSPACE_SYSTEM_PROMPTS, type ActiveWorkspace } from "@/components/ai/workspace_prompts";
import { useAskUserTool } from "@/components/ai/tools/useAskUserTool";
import { useVfsTools } from "@/components/ai/tools/useVfsTools";
import { useScreenTools } from "@/components/ai/tools/useScreenTools";
import {
  useNavigationTools,
  type NavigationValidationResult,
} from "@/components/ai/tools/useNavigationTools";
import { VfsRouter } from "@/lib/ai/vfs/router";
import { createScreenMountProvider } from "@/lib/ai/vfs/providers/screen_provider";
import { createMeMountProvider } from "@/lib/ai/vfs/providers/me_provider";
import { createCatalogMountProvider } from "@/lib/ai/vfs/providers/catalog_provider";
import { createGuideMountProvider } from "@/lib/ai/vfs/providers/guide_provider";
import { sanitizeAiNavigationPath } from "@/lib/safe_redirect";
import { useActivePageContext } from "@/lib/ai_page_context_store";
import { useStudioActiveContext } from "@/lib/studio_ai_context_store";
import { InvitationStatus } from "@/gen/identity/v1/identity_pb";
import { hasOrgTeachingRole } from "@/lib/org_permissions";
import { useAuth } from "@/components/providers/AuthProvider";
import {
  useInstructorCoursesQuery,
  useMyInvitationsQuery,
  useMyOrganizationsQuery,
} from "@/lib/query_hooks";
import { CopilotProvider } from "@/components/providers/CopilotProvider";

type FloatingWorkspace = Exclude<ActiveWorkspace, "learn">;

function resolveFloatingWorkspace(pathname: string): FloatingWorkspace {
  if (pathname === "/studio" || pathname.startsWith("/studio/")) return "studio";
  if (pathname === "/org" || pathname.startsWith("/org/")) return "org";
  if (pathname === "/admin" || pathname.startsWith("/admin/")) return "admin";
  return "consumer";
}

function getWorkspaceSuggestions(
  workspace: FloatingWorkspace,
  pathname: string,
): readonly string[] {
  if (workspace === "studio") {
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

  if (workspace === "org") {
    return [
      "Tóm tắt thông tin đang hiển thị trên trang tổ chức này",
      "Giải thích cách cấp và quản lý mã suất học Enterprise",
      "Hướng dẫn cấu hình thương hiệu & khóa ký số ECDSA",
    ];
  }

  if (workspace === "admin") {
    return [
      "Tóm tắt các mục đang hiển thị trên trang quản trị này",
      "Mở hàng đợi kiểm duyệt khóa học chờ duyệt",
      "Mở trang quản lý danh mục & chuyên ngành (Taxonomy)",
    ];
  }

  return [
    "Gợi ý khóa học phù hợp cho tôi",
    "Hướng dẫn nộp đơn Hỗ trợ tài chính",
    "Tìm khóa học về AI & Machine Learning",
  ];
}

function getWorkspaceContextChip(
  workspace: FloatingWorkspace,
  pathname: string,
  studioContext: ReturnType<typeof useStudioActiveContext>,
): string | null {
  if (workspace === "studio") {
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
  if (workspace === "org") return "LMS Partner · Tổ chức B2B";
  if (workspace === "admin") return "LMS Admin · Điều hành toàn sàn";
  return null;
}

const WORKSPACE_COPY: Record<
  FloatingWorkspace,
  {
    welcomeTitle: string;
    welcomeDescription: string;
    placeholder: string;
  }
> = {
  consumer: {
    welcomeTitle: "Xin chào. Tôi có thể giúp gì?",
    welcomeDescription:
      "Hỏi tôi bất kỳ điều gì về các khóa học, chứng chỉ hoặc hướng dẫn sử dụng hệ thống.",
    placeholder: "Hỏi tôi bất cứ điều gì...",
  },
  studio: {
    welcomeTitle: "Trợ lý Giảng dạy & Thiết kế Giáo trình",
    welcomeDescription:
      "Hỗ trợ rà soát giáo trình, phân tích bảng điểm lớp học, soạn câu hỏi và điều khiển nhanh không gian Studio.",
    placeholder: "Hỏi về giáo trình, bảng điểm, chấm bài…",
  },
  org: {
    welcomeTitle: "Trợ lý Quản trị Tổ chức B2B",
    welcomeDescription:
      "Hỗ trợ đọc và phân tích dữ liệu suất học Enterprise, thành viên, chứng chỉ và cấu hình thương hiệu tổ chức.",
    placeholder: "Hỏi về suất học, thành viên, chứng chỉ tổ chức…",
  },
  admin: {
    welcomeTitle: "Trợ lý Điều hành Hệ thống",
    welcomeDescription:
      "Hỗ trợ tóm tắt hàng đợi kiểm duyệt, phân tích số liệu hệ thống và điều hướng nhanh các khu vực quản trị.",
    placeholder: "Hỏi về hàng đợi kiểm duyệt, báo cáo, quản trị…",
  },
};

export function AIChatbot() {
  return (
    <CopilotProvider openGenerativeUI={{ designSkill: DYNAMIC_UI_DESIGN_SKILL }}>
      <AIChatbotPanel />
    </CopilotProvider>
  );
}

function AIChatbotPanel() {
  const router = useRouter();
  const pathname = usePathname() || "/";
  const activeWorkspace = resolveFloatingWorkspace(pathname);
  const activePageContext = useActivePageContext();
  const studioContext = useStudioActiveContext();
  const { isAuthenticated, userRole, isInstructorOrAdmin, isSuperAdmin } = useAuth();

  const { data: myOrgs = [] } = useMyOrganizationsQuery({ enabled: isAuthenticated });
  const { data: pendingInvites = [] } = useMyInvitationsQuery(InvitationStatus.PENDING, {
    enabled: isAuthenticated,
    staleTime: 60_000,
  });
  const { data: teachingCourses = [] } = useInstructorCoursesQuery(20, {
    enabled: isAuthenticated,
    staleTime: 60_000,
    retry: false,
  });

  const realOrgs = useMemo(
    () =>
      myOrgs.filter((org) => org.id !== "partner_community" && org.slug !== "partner_community"),
    [myOrgs],
  );

  const primaryOwnedOrg = useMemo(
    () =>
      realOrgs.find((org) => {
        const r = (org.roleInOrg || "").toUpperCase();
        return r.includes("OWNER") || r.includes("ADMIN");
      }) ?? realOrgs[0],
    [realOrgs],
  );

  const canTeachInOrg = useMemo(() => hasOrgTeachingRole(myOrgs), [myOrgs]);

  const canAccessStudio = isInstructorOrAdmin || canTeachInOrg || teachingCourses.length > 0;
  const canAccessOrg = isSuperAdmin || realOrgs.length > 0 || pendingInvites.length > 0;
  const canAccessAdmin = isSuperAdmin;
  const primaryOrgPath = primaryOwnedOrg?.slug
    ? `/org/${primaryOwnedOrg.slug}`
    : canAccessOrg
      ? "/org"
      : null;

  const handleSafeNavigate = useCallback(
    (path: string) => {
      const safePath = sanitizeAiNavigationPath(path);
      if (!safePath) return;
      router.push(safePath);
    },
    [router],
  );

  const [vfsRouter] = useState(
    () =>
      new VfsRouter([
        createScreenMountProvider(),
        createGuideMountProvider(),
        createMeMountProvider(),
        createCatalogMountProvider(),
      ]),
  );

  // Layer 1b: Static user session permissions + L0 mounted VFS roots (stable across page transitions)
  const platformContext = useMemo(
    () => ({
      role: (userRole || "USER_ROLE_LEARNER").replace(/^USER_ROLE_/, ""),
      activeWorkspace,
      workspaces: {
        studio: canAccessStudio,
        org: canAccessOrg,
        admin: canAccessAdmin,
      },
      primaryOrgPath,
      mountedVirtualRoots: vfsRouter.getMountedRootsSummary(),
    }),
    [
      userRole,
      activeWorkspace,
      canAccessStudio,
      canAccessOrg,
      canAccessAdmin,
      primaryOrgPath,
      vfsRouter,
    ],
  );

  useAgentContext({
    description:
      "Ngữ cảnh phiên người dùng gồm vai trò, không gian làm việc hiện tại và quyền truy cập",
    value: platformContext,
  });

  // Layer 2: Workspace-scoped System Prompt (changes only on workspace switch -> 100% KV-Cache hit within a workspace)
  const workspacePrompt = useMemo(() => {
    if (activeWorkspace === "studio" && !canAccessStudio) return WORKSPACE_SYSTEM_PROMPTS.consumer;
    if (activeWorkspace === "org" && !canAccessOrg) return WORKSPACE_SYSTEM_PROMPTS.consumer;
    if (activeWorkspace === "admin" && !canAccessAdmin) return WORKSPACE_SYSTEM_PROMPTS.consumer;
    return WORKSPACE_SYSTEM_PROMPTS[activeWorkspace];
  }, [activeWorkspace, canAccessStudio, canAccessOrg, canAccessAdmin]);

  useAgentContext({
    description:
      "Hướng dẫn nghiệp vụ và công cụ đặc thù của không gian làm việc hiện tại (Workspace System Prompt)",
    value: workspacePrompt,
  });

  const validateNavigationPath = useCallback(
    (path: string): NavigationValidationResult => {
      const safePath = sanitizeAiNavigationPath(path);
      if (!safePath) {
        return {
          allowed: false,
          reason: "Đường dẫn không hợp lệ hoặc không được phép điều hướng.",
        };
      }

      const pathOnly = safePath.split(/[?#]/)[0];
      const matchesPrefix = (prefix: string) =>
        pathOnly === prefix || pathOnly.startsWith(`${prefix}/`);

      if (matchesPrefix("/admin") && !canAccessAdmin) {
        return {
          allowed: false,
          reason:
            "Bạn không có quyền truy cập Trung tâm Điều hành Hệ thống (chỉ dành cho Quản trị viên).",
        };
      }

      if (matchesPrefix("/studio") && !canAccessStudio) {
        return {
          allowed: false,
          reason:
            "Tài khoản chưa có quyền truy cập LMS Studio. Bạn có thể nộp đơn đăng ký Giảng viên tại /become-an-instructor.",
        };
      }

      if (matchesPrefix("/org") && !canAccessOrg) {
        return {
          allowed: false,
          reason: "Bạn chưa thuộc tổ chức B2B nào và chưa có lời mời tham gia tổ chức.",
        };
      }

      return { allowed: true, safePath };
    },
    [canAccessAdmin, canAccessStudio, canAccessOrg],
  );

  // Layer 1: General cross-workspace tools (Unified VFS + HITL + Page Actions + Navigation)
  useAskUserTool();
  useVfsTools({ router: vfsRouter });
  useScreenTools();
  useNavigationTools({
    onNavigate: handleSafeNavigate,
    validateNavigationPath,
  });

  const suggestions = useMemo(
    () => getWorkspaceSuggestions(activeWorkspace, pathname),
    [activeWorkspace, pathname],
  );
  const contextChip = useMemo(
    () => getWorkspaceContextChip(activeWorkspace, pathname, studioContext),
    [activeWorkspace, pathname, studioContext],
  );
  const dynamicPageContext = activeWorkspace === "studio" ? studioContext : activePageContext;
  const copy = WORKSPACE_COPY[activeWorkspace];

  return (
    <AIChatbotShell
      agentId="default"
      title="Trợ lý AI"
      contextChip={contextChip}
      welcomeTitle={copy.welcomeTitle}
      welcomeDescription={copy.welcomeDescription}
      placeholder={copy.placeholder}
      suggestions={suggestions}
      dynamicPageContext={dynamicPageContext}
    />
  );
}
