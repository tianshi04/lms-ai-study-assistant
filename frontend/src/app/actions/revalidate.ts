"use server";

import { updateTag } from "next/cache";

/**
 * Single source of truth for immediate Next.js Cache Components invalidation
 * of the course catalog, categories, and course detail metadata.
 *
 * Uses `updateTag` for Read-Your-Own-Writes semantics: immediately expires
 * the server cache and flushes the acting tab's Client Router Cache.
 */
export async function revalidateCoursesCache(courseId?: string) {
  try {
    updateTag("courses");
    updateTag("categories");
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
    updateTag("categories");
  } catch (err) {
    console.warn("Failed to invalidate category cache tags:", err);
  }
}
