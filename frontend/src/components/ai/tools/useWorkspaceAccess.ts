"use client";

import { useCallback, useMemo } from "react";
import type { NavigationValidationResult } from "@/components/ai/tools/useNavigationTools";
import { useAuth } from "@/components/providers/AuthProvider";
import { InvitationStatus } from "@/gen/identity/v1/identity_pb";
import { hasOrgTeachingRole } from "@/lib/org_permissions";
import {
  useInstructorCoursesQuery,
  useMyInvitationsQuery,
  useMyOrganizationsQuery,
} from "@/lib/query_hooks";
import { sanitizeAiNavigationPath } from "@/lib/safe_redirect";

/** Which workspaces the user may open, shared by both assistant surfaces. */
export function useWorkspaceAccess() {
  const { isAuthenticated, isInstructorOrAdmin, isSuperAdmin } = useAuth();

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

  const validateNavigationPath = useCallback(
    (path: string): NavigationValidationResult => {
      const safePath = sanitizeAiNavigationPath(path);
      if (!safePath) {
        return {
          allowed: false,
          reason:
            "Trang này không tồn tại hoặc không được phép mở. Hãy chọn đúng đường dẫn trong bản đồ trang.",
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

  return { canAccessStudio, canAccessOrg, canAccessAdmin, primaryOrgPath, validateNavigationPath };
}
