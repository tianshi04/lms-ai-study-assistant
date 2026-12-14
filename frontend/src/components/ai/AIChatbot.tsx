"use client";

import { useMemo, useCallback } from "react";
import { useAgentContext } from "@copilotkit/react-core/v2";
import { useRouter, usePathname } from "next/navigation";
import { AIChatbotShell } from "@/components/ai/AIChatbotShell";
import { useAskUserTool } from "@/components/ai/tools/useAskUserTool";
import { useScreenTools } from "@/components/ai/tools/useScreenTools";
import {
  useNavigationTools,
  type NavigationValidationResult,
} from "@/components/ai/tools/useNavigationTools";
import { useLmsDomainTools } from "@/components/ai/tools/useLmsDomainTools";
import { sanitizeRedirectPath } from "@/lib/safe_redirect";
import { useActivePageContext } from "@/lib/ai_page_context_store";
import { InvitationStatus } from "@/gen/identity/v1/identity_pb";
import { useAuth } from "@/components/providers/AuthProvider";
import {
  useInstructorCoursesQuery,
  useMyInvitationsQuery,
  useMyOrganizationsQuery,
} from "@/lib/query_hooks";
import { CopilotProvider } from "@/components/providers/CopilotProvider";

const WELCOME_SUGGESTIONS = [
  "Gợi ý khóa học phù hợp cho tôi",
  "Hướng dẫn nộp đơn Hỗ trợ tài chính",
  "Tìm khóa học về AI & Machine Learning",
] as const;

export function AIChatbot() {
  return (
    <CopilotProvider>
      <AIChatbotPanel />
    </CopilotProvider>
  );
}

function AIChatbotPanel() {
  const router = useRouter();
  const pathname = usePathname();
  const activePageContext = useActivePageContext();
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

  const isOrgTA = useMemo(
    () => myOrgs.some((org) => (org.roleInOrg || "").toUpperCase() === "TA"),
    [myOrgs],
  );

  const canAccessStudio = isInstructorOrAdmin || isOrgTA || teachingCourses.length > 0;
  const canAccessOrg = isSuperAdmin || realOrgs.length > 0 || pendingInvites.length > 0;
  const canAccessAdmin = isSuperAdmin;
  const primaryOrgPath = primaryOwnedOrg?.slug
    ? `/org/${primaryOwnedOrg.slug}`
    : canAccessOrg
      ? "/org"
      : null;

  const handleSafeNavigate = useCallback(
    (path: string) => {
      const safePath = sanitizeRedirectPath(path, "");
      if (!safePath) return;
      router.push(safePath);
    },
    [router],
  );

  const platformContext = useMemo(
    () => ({
      currentPath: pathname,
      role: (userRole || "USER_ROLE_LEARNER").replace(/^USER_ROLE_/, ""),
      workspaces: {
        studio: canAccessStudio,
        org: canAccessOrg,
        admin: canAccessAdmin,
      },
      primaryOrgPath,
      activePage: activePageContext,
    }),
    [
      pathname,
      userRole,
      canAccessStudio,
      canAccessOrg,
      canAccessAdmin,
      primaryOrgPath,
      activePageContext,
    ],
  );

  useAgentContext({
    description:
      "Ngữ cảnh động gồm đường dẫn hiện tại, vai trò, quyền truy cập không gian làm việc và dữ liệu trang chi tiết đang mở (nếu có)",
    value: platformContext,
  });

  const validateNavigationPath = useCallback(
    (path: string): NavigationValidationResult => {
      const safePath = sanitizeRedirectPath(path, "");
      const pathOnly = safePath.split(/[?#]/)[0];
      const matchesPrefix = (prefix: string) =>
        pathOnly === prefix || pathOnly.startsWith(`${prefix}/`);

      if (
        !safePath ||
        matchesPrefix("/api") ||
        matchesPrefix("/auth") ||
        matchesPrefix("/rpc") ||
        matchesPrefix("/copilotkit") ||
        matchesPrefix("/assessments") ||
        matchesPrefix("/payment") ||
        matchesPrefix("/invitations")
      ) {
        return {
          allowed: false,
          reason: "Đường dẫn không hợp lệ hoặc không được phép điều hướng.",
        };
      }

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

  // Layer 1: Domain-agnostic Composable Micro-Hooks (askUser, screen reader/actions, navigation)
  useAskUserTool();
  useScreenTools();
  useNavigationTools({
    onNavigate: handleSafeNavigate,
    validateNavigationPath,
  });

  // Layer 2: LMS-specific Domain Tools (findCourses, getMyLearningOverview)
  useLmsDomainTools({
    onNavigate: handleSafeNavigate,
  });

  return (
    <AIChatbotShell
      agentId="default"
      title="Trợ lý AI"
      welcomeTitle="Xin chào. Tôi có thể giúp gì?"
      welcomeDescription="Hỏi tôi bất kỳ điều gì về các khóa học, chứng chỉ hoặc hướng dẫn sử dụng hệ thống."
      suggestions={WELCOME_SUGGESTIONS}
    />
  );
}
