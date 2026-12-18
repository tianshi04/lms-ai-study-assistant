import { createHash } from "node:crypto";
import { createConnectTransport } from "@connectrpc/connect-web";
import { createClient } from "@connectrpc/connect";
import { IdentityService, UserRole } from "@/gen/identity/v1/identity_pb";
import { CatalogService } from "@/gen/catalog/v1/catalog_pb";
import { decodeJwtPayload } from "@/lib/jwt";
import { hasOrgTeachingRole } from "@/lib/org_permissions";
import { getInternalApiUrl } from "@/lib/server_connect_client";

interface VerifiedTokenEntry {
  expiresAt: number;
  canAccessStudio: boolean;
  canAccessOrg: boolean;
  canAccessAdmin: boolean;
}

export interface VerifiedAccessTokenResult {
  valid: boolean;
  canAccessStudio: boolean;
  canAccessOrg: boolean;
  canAccessAdmin: boolean;
}

const TOKEN_VERIFY_CACHE_TTL_MS = 60_000;
const TOKEN_VERIFY_CACHE_MAX_SIZE = 1000;
const verifiedTokenCache = new Map<string, VerifiedTokenEntry>();

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function pruneVerifiedTokenCache(now: number): void {
  if (verifiedTokenCache.size < TOKEN_VERIFY_CACHE_MAX_SIZE) return;
  for (const [key, entry] of verifiedTokenCache) {
    if (entry.expiresAt <= now) {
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
 * Uses a short-TTL SHA-256 in-memory cache so CopilotKit streaming, /api/ai/suggestions,
 * and /api/ai/chat-title do not hit the backend on every single sub-request.
 */
export async function verifyAccessTokenWithBackend(
  token: string,
): Promise<VerifiedAccessTokenResult> {
  const payload = decodeJwtPayload(token);
  if (!payload || !payload.sub) {
    return { valid: false, canAccessStudio: false, canAccessOrg: false, canAccessAdmin: false };
  }
  if (payload.type && payload.type !== "access") {
    return { valid: false, canAccessStudio: false, canAccessOrg: false, canAccessAdmin: false };
  }

  const now = Date.now();
  const jwtExpMs = payload.exp * 1000;
  if (jwtExpMs <= now) {
    return { valid: false, canAccessStudio: false, canAccessOrg: false, canAccessAdmin: false };
  }

  const cacheKey = hashToken(token);
  const cached = verifiedTokenCache.get(cacheKey);
  if (cached !== undefined && cached.expiresAt > now) {
    return {
      valid: true,
      canAccessStudio: cached.canAccessStudio,
      canAccessOrg: cached.canAccessOrg,
      canAccessAdmin: cached.canAccessAdmin,
    };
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
      return { valid: false, canAccessStudio: false, canAccessOrg: false, canAccessAdmin: false };
    }

    const canAccessAdmin = res.user.role === UserRole.ADMIN;
    let canAccessStudio =
      res.user.role !== UserRole.LEARNER && res.user.role !== UserRole.UNSPECIFIED;
    let canAccessOrg = canAccessAdmin;

    let secondaryCheckSucceeded = true;
    try {
      const [orgsRes, coursesRes] = await Promise.all([
        identityClient.listMyOrganizations({}),
        canAccessStudio
          ? Promise.resolve({ courses: [] })
          : createClient(CatalogService, transport).listInstructorCourses({ pageSize: 1 }),
      ]);
      const orgs = orgsRes.organizations ?? [];
      const realOrgs = orgs.filter(
        (org) => org.id !== "partner_community" && org.slug !== "partner_community",
      );
      const canTeachInOrg = hasOrgTeachingRole(orgs);
      if (!canAccessStudio) {
        canAccessStudio = canTeachInOrg || (coursesRes.courses?.length ?? 0) > 0;
      }
      if (!canAccessOrg) {
        canAccessOrg = realOrgs.length > 0;
      }
    } catch {
      secondaryCheckSucceeded = false;
    }

    if (secondaryCheckSucceeded) {
      pruneVerifiedTokenCache(now);
      verifiedTokenCache.set(cacheKey, {
        expiresAt: Math.min(jwtExpMs, now + TOKEN_VERIFY_CACHE_TTL_MS),
        canAccessStudio,
        canAccessOrg,
        canAccessAdmin,
      });
    }
    return { valid: true, canAccessStudio, canAccessOrg, canAccessAdmin };
  } catch {
    verifiedTokenCache.delete(cacheKey);
    return { valid: false, canAccessStudio: false, canAccessOrg: false, canAccessAdmin: false };
  }
}
