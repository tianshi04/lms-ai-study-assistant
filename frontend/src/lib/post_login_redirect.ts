import { getRpcClient } from "@/lib/connect_client";
import { IdentityService } from "@/gen/identity/v1/identity_pb";
import { CatalogService } from "@/gen/catalog/v1/catalog_pb";
import { normalizeUserRole } from "@/lib/jwt";
import { hasOrgTeachingRole } from "@/lib/org_permissions";
import { sanitizeRedirectPath } from "@/lib/safe_redirect";

/**
 * Resolves the post-login landing destination consistently for both
 * Email/Password login and Google OAuth2 callback.
 */
export async function resolvePostLoginDestination(
  role: string | null | undefined,
  explicitRedirect?: string | null,
): Promise<string> {
  if (explicitRedirect) {
    const safe = sanitizeRedirectPath(explicitRedirect, "");
    if (safe && safe !== "/" && !safe.startsWith("/auth")) {
      return safe;
    }
  }

  const normalized = normalizeUserRole(role);
  if (normalized === "USER_ROLE_ADMIN" || normalized === "USER_ROLE_SUPER_ADMIN") {
    return "/admin";
  }
  if (normalized === "USER_ROLE_INSTRUCTOR") {
    return "/studio";
  }

  // For USER_ROLE_LEARNER, check Organization Owner/Admin, Org TA, or Course TA assignments
  try {
    const [orgsRes, teachingRes] = await Promise.all([
      getRpcClient(IdentityService)
        .listMyOrganizations({})
        .catch(() => ({ organizations: [] })),
      getRpcClient(CatalogService)
        .listInstructorCourses({ pageSize: 5 })
        .catch(() => ({ courses: [] })),
    ]);

    const realOrgs = (orgsRes.organizations || []).filter(
      (o) => o.id !== "partner_community" && o.slug !== "partner_community",
    );

    const ownedOrg = realOrgs.find((o) => {
      const r = (o.roleInOrg || "").toUpperCase();
      return r.includes("OWNER") || r.includes("ADMIN");
    });
    if (ownedOrg) {
      return ownedOrg.slug ? `/org/${ownedOrg.slug}` : "/org";
    }

    const hasOrgTeaching = hasOrgTeachingRole(orgsRes.organizations || []);
    if (hasOrgTeaching || (teachingRes.courses && teachingRes.courses.length > 0)) {
      return "/studio";
    }
  } catch {
    // Fallback cleanly to learner hub
  }

  return "/my-learning";
}
