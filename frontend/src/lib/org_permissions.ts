export interface OrgMembershipLike {
  id?: string;
  slug?: string;
  roleInOrg?: string;
  status?: string;
}

function getOrgRoleTokens(roleInOrg?: string): Set<string> {
  const normalized = (roleInOrg || "").trim().toUpperCase().replace(/-/g, "_");
  return new Set(normalized.split("_").filter(Boolean));
}

function isActiveRealOrg(org: OrgMembershipLike): boolean {
  if (org.id === "partner_community" || org.slug === "partner_community") return false;
  const status = (org.status || "ACTIVE").trim().toUpperCase();
  return status === "ACTIVE";
}

/**
 * Matches backend `ROLE_PERMISSIONS` (`OrgPermission.CREATE_COURSE`):
 * active `OWNER` and `INSTRUCTOR` members of a partner organization.
 */
export function canCreateCourseInOrg(org: OrgMembershipLike | undefined): boolean {
  if (!org || !isActiveRealOrg(org)) return false;
  const tokens = getOrgRoleTokens(org.roleInOrg);
  return tokens.has("OWNER") || tokens.has("INSTRUCTOR");
}

/** True if the user can create courses in at least one active partner organization. */
export function isOrgCourseCreator(orgs: readonly OrgMembershipLike[]): boolean {
  return orgs.some((org) => canCreateCourseInOrg(org));
}

/** True if the user holds an active `INSTRUCTOR` role in at least one partner organization. */
export function isOrgInstructor(orgs: readonly OrgMembershipLike[]): boolean {
  return orgs.some((org) => {
    if (!isActiveRealOrg(org)) return false;
    return getOrgRoleTokens(org.roleInOrg).has("INSTRUCTOR");
  });
}

/** True if the user holds an active `TA` role in at least one partner organization. */
export function isOrgTA(orgs: readonly OrgMembershipLike[]): boolean {
  return orgs.some((org) => {
    if (!isActiveRealOrg(org)) return false;
    return getOrgRoleTokens(org.roleInOrg).has("TA");
  });
}

/**
 * True if the user has any active teaching/authoring role in a partner organization
 * (`OWNER`, `INSTRUCTOR`, or `TA`) and therefore should have access to Studio.
 */
export function hasOrgTeachingRole(orgs: readonly OrgMembershipLike[]): boolean {
  return isOrgCourseCreator(orgs) || isOrgTA(orgs);
}
