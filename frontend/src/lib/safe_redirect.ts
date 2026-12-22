const PARSE_BASE = "http://redirect.invalid";

function hasUnsafeCharacter(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    // Backslash is normalised to "/" by browsers ("/\evil.com" -> "//evil.com");
    // control characters (tab/CR/LF) are stripped by URL parsers and can hide a "//".
    if (code === 0x5c || code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

/**
 * Returns `raw` only when it is a same-origin absolute path ("/foo?bar#baz"), else `fallback`.
 *
 * A plain `startsWith("/") && !startsWith("//")` check is bypassable with `/\evil.com`
 * (browsers treat the backslash as a slash), so the value is also parsed against a
 * dummy origin and must stay on it.
 */
export function sanitizeRedirectPath(raw: string | null | undefined, fallback = "/"): string {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//") || hasUnsafeCharacter(raw)) {
    return fallback;
  }
  try {
    const url = new URL(raw, PARSE_BASE);
    if (url.origin !== PARSE_BASE) return fallback;
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return fallback;
  }
}

const AI_BLOCKED_NAV_PREFIXES = [
  "/api",
  "/auth",
  "/rpc",
  "/copilotkit",
  "/assessments",
  "/payment",
  "/invitations",
] as const;

/** Pages the assistant may open. `safe_redirect.test.ts` keeps this in step with `src/app`. */
export const AI_NAVIGABLE_ROUTES = [
  "/",
  "/admin",
  "/admin/announcements",
  "/admin/certificates",
  "/admin/courses",
  "/admin/emails",
  "/admin/enterprise-seats",
  "/admin/partners",
  "/admin/reviews/alerts",
  "/admin/reviews/courses",
  "/admin/reviews/financial-aid",
  "/admin/reviews/instructors",
  "/admin/taxonomy",
  "/become-an-instructor",
  "/billing",
  "/courses",
  "/courses/[courseId]",
  "/forum",
  "/learn/[courseId]",
  "/my-learning",
  "/notifications",
  "/org",
  "/org/[slug]",
  "/org/[slug]/certificates",
  "/org/[slug]/courses",
  "/org/[slug]/members",
  "/org/[slug]/seats",
  "/org/[slug]/settings",
  "/partners",
  "/partners/[slug]",
  "/privacy",
  "/settings",
  "/specializations/[id]",
  "/studio",
  "/studio/courses",
  "/studio/courses/[courseId]",
  "/studio/courses/[courseId]/announcements",
  "/studio/courses/[courseId]/curriculum",
  "/studio/courses/[courseId]/gradebook",
  "/studio/courses/[courseId]/grading",
  "/studio/courses/[courseId]/learners",
  "/studio/courses/[courseId]/qna",
  "/studio/courses/[courseId]/question-bank",
  "/studio/courses/[courseId]/question-bank/import",
  "/studio/courses/[courseId]/settings",
  "/studio/courses/new",
  "/studio/financial-aid",
  "/studio/grading",
  "/studio/grading/[submissionId]",
  "/studio/qna",
  "/studio/settings",
  "/studio/specializations",
  "/terms",
  "/verify",
  "/verify/[certId]",
] as const;

const AI_ROUTE_PATTERN = new RegExp(
  `^(?:${AI_NAVIGABLE_ROUTES.map((route) => route.replace(/\[\w+\]/g, "[^/\\[\\]]+")).join("|")})/?$`,
);

/**
 * Sanitizes an AI-generated navigation path (from tools or json-render links).
 * Prevents external open redirects, sensitive internal routes and pages that do not exist.
 */
export function sanitizeAiNavigationPath(raw: string | null | undefined): string {
  const safePath = sanitizeRedirectPath(raw, "");
  if (!safePath) return "";
  const pathOnly = safePath.split(/[?#]/)[0];
  const isBlocked = AI_BLOCKED_NAV_PREFIXES.some(
    (prefix) => pathOnly === prefix || pathOnly.startsWith(`${prefix}/`),
  );
  return isBlocked || !AI_ROUTE_PATTERN.test(pathOnly) ? "" : safePath;
}
