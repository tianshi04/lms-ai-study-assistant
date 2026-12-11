"use server";

import { updateTag } from "next/cache";
import { cookies } from "next/headers";
import { decodeJwtPayload } from "@/lib/jwt";

async function hasAuthenticatedSession(): Promise<boolean> {
  const cookieStore = await cookies();
  const token = cookieStore.get("access_token")?.value;
  if (!token) {
    return false;
  }
  return Boolean(decodeJwtPayload(token));
}

/**
 * Single source of truth for immediate Next.js Cache Components invalidation
 * of the course catalog, categories, and course detail metadata.
 *
 * Uses `updateTag` for Read-Your-Own-Writes semantics: immediately expires
 * the server cache and flushes the acting tab's Client Router Cache.
 */
export async function revalidateCoursesCache(courseId?: string) {
  try {
    if (!(await hasAuthenticatedSession())) {
      return;
    }
    updateTag("courses");
    updateTag("categories");
    updateTag("specializations");
    if (courseId) {
      updateTag(`course-${courseId}`);
    }
  } catch (err) {
    console.warn("Failed to invalidate course cache tags:", err);
  }
}

/**
 * Immediate invalidation for category/taxonomy cache tags.
 */
export async function revalidateCategoriesCache() {
  try {
    if (!(await hasAuthenticatedSession())) {
      return;
    }
    updateTag("categories");
  } catch (err) {
    console.warn("Failed to invalidate category cache tags:", err);
  }
}

/**
 * Immediate invalidation for a specific verified certificate cache entry
 * (triggered when an administrator revokes a certificate).
 */
export async function revalidateCertificateCache(certificateId: string) {
  try {
    if (!certificateId || !(await hasAuthenticatedSession())) {
      return;
    }
    updateTag(`cert-${certificateId}`);
  } catch (err) {
    console.warn("Failed to invalidate certificate cache tag:", err);
  }
}

/**
 * Immediate invalidation for specialization catalog and detail cache tags.
 */
export async function revalidateSpecializationsCache(specializationId?: string) {
  try {
    if (!(await hasAuthenticatedSession())) {
      return;
    }
    updateTag("specializations");
    if (specializationId) {
      updateTag(`specialization-${specializationId}`);
    }
  } catch (err) {
    console.warn("Failed to invalidate specialization cache tags:", err);
  }
}

/**
 * Immediate invalidation for public partner catalog cache tags.
 */
export async function revalidatePartnersCache() {
  try {
    if (!(await hasAuthenticatedSession())) {
      return;
    }
    updateTag("partners");
  } catch (err) {
    console.warn("Failed to invalidate partner cache tag:", err);
  }
}
