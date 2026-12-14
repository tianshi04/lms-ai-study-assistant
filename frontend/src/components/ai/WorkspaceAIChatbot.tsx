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

export type OpsWorkspaceKind = "org" | "admin";

const WORKSPACE_CONFIG: Record<
  OpsWorkspaceKind,
  {
    agentId: string;
    pathPrefix: string;
    title: string;
    tooltipLabel: string;
    welcomeTitle: string;
    welcomeDescription: string;
    placeholder: string;
    defaultChip: string;
    suggestions: readonly string[];
  }
> = {
  org: {
    agentId: "orgAgent",
    pathPrefix: "/org",
    title: "Trợ lý Tổ chức",
    tooltipLabel: "Trợ lý AI Đối tác B2B",
    welcomeTitle: "Trợ lý Quản trị Tổ chức B2B",
    welcomeDescription:
      "Hỗ trợ đọc và phân tích dữ liệu suất học Enterprise, thành viên, chứng chỉ và cấu hình thương hiệu tổ chức.",
    placeholder: "Hỏi về suất học, thành viên, chứng chỉ tổ chức…",
    defaultChip: "LMS Partner · Tổ chức B2B",
    suggestions: [
      "Tóm tắt thông tin đang hiển thị trên trang tổ chức này",
      "Giải thích cách cấp và quản lý mã suất học Enterprise",
      "Hướng dẫn cấu hình thương hiệu & khóa ký số ECDSA",
    ],
  },
  admin: {
    agentId: "adminAgent",
    pathPrefix: "/admin",
    title: "Trợ lý Điều hành",
    tooltipLabel: "Trợ lý AI Super Admin",
    welcomeTitle: "Trợ lý Điều hành Hệ thống",
    welcomeDescription:
      "Hỗ trợ tóm tắt hàng đợi kiểm duyệt, phân tích số liệu hệ thống và điều hướng nhanh các khu vực quản trị.",
    placeholder: "Hỏi về hàng đợi kiểm duyệt, báo cáo, quản trị…",
    defaultChip: "LMS Admin · Điều hành toàn sàn",
    suggestions: [
      "Tóm tắt các mục đang hiển thị trên trang quản trị này",
      "Mở hàng đợi kiểm duyệt khóa học chờ duyệt",
      "Mở trang quản lý danh mục & chuyên ngành (Taxonomy)",
    ],
  },
};

export function WorkspaceAIChatbot({ workspace }: { workspace: OpsWorkspaceKind }) {
  return (
    <CopilotProvider>
      <WorkspaceAIChatbotPanel workspace={workspace} />
    </CopilotProvider>
  );
}

function WorkspaceAIChatbotPanel({ workspace }: { workspace: OpsWorkspaceKind }) {
  const cfg = WORKSPACE_CONFIG[workspace];
  const router = useRouter();
  const pathname = usePathname() || cfg.pathPrefix;
  const { userRole } = useAuth();

  const handleSafeNavigate = useCallback(
    (path: string) => {
      const safePath = sanitizeRedirectPath(path, "");
      if (!safePath) return;
      router.push(safePath);
    },
    [router],
  );

  const validateNavigationPath = useCallback(
    (path: string): NavigationValidationResult => {
      const safePath = sanitizeRedirectPath(path, "");
      const pathOnly = safePath.split(/[?#]/)[0];
      const matchesPrefix = (prefix: string) =>
        pathOnly === prefix || pathOnly.startsWith(`${prefix}/`);

      if (!safePath || !matchesPrefix(cfg.pathPrefix)) {
        return {
          allowed: false,
          reason: `Trợ lý này chỉ hỗ trợ điều hướng bên trong không gian ${cfg.pathPrefix}.`,
        };
      }
      return { allowed: true, safePath };
    },
    [cfg.pathPrefix],
  );

  const contextValue = useMemo(
    () => ({
      currentPath: pathname,
      workspace,
      role: (userRole || "USER_ROLE_LEARNER").replace(/^USER_ROLE_/, ""),
    }),
    [pathname, workspace, userRole],
  );

  useAgentContext({
    description: `Ngữ cảnh không gian quản trị ${cfg.pathPrefix} gồm đường dẫn hiện tại và vai trò người dùng`,
    value: contextValue,
  });

  useAskUserTool({ agentId: cfg.agentId });
  useScreenTools({ agentId: cfg.agentId });
  useNavigationTools({
    agentId: cfg.agentId,
    onNavigate: handleSafeNavigate,
    validateNavigationPath,
  });

  return (
    <AIChatbotShell
      agentId={cfg.agentId}
      title={cfg.title}
      tooltipLabel={cfg.tooltipLabel}
      contextChip={cfg.defaultChip}
      welcomeTitle={cfg.welcomeTitle}
      welcomeDescription={cfg.welcomeDescription}
      suggestions={cfg.suggestions}
      placeholder={cfg.placeholder}
    />
  );
}
