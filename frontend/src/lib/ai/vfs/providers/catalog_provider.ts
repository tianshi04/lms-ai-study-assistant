"use client";

import { getRpcClient } from "@/lib/connect_client";
import { CatalogService, type Category } from "@/gen/catalog/v1/catalog_pb";
import type { VfsEntry, VfsMountProvider, VfsSearchFile } from "../types";

const CATALOG_CACHE_TTL_MS = 60_000;

interface CachedCatalogData {
  categoryLines: string[];
  courseLines: string[];
  expiresAt: number;
}

function formatPriceVnd(price: number): string {
  if (!Number.isFinite(price) || price <= 0) return "Miễn phí";
  return `${Math.round(price).toLocaleString("vi-VN")}đ`;
}

function escapeTableCell(value: string | undefined): string {
  return (value ?? "")
    .replace(/[\r\n]+/g, " ")
    .replace(/\|/g, "\\|")
    .trim();
}

/**
 * Mounts `/catalog` for discovering published LMS courses & taxonomy categories
 * (replaces bespoke `findCourses` tool via standard `read_file` + `grep_search`).
 */
export function createCatalogMountProvider(): VfsMountProvider {
  let cache: CachedCatalogData | null = null;

  async function ensureLoaded(): Promise<CachedCatalogData> {
    const now = Date.now();
    if (cache && cache.expiresAt > now) {
      return cache;
    }

    const client = getRpcClient(CatalogService);
    const [subjectsRes, levelsRes, coursesRes] = await Promise.all([
      client.listCategories({ type: "SUBJECT" }).catch(() => null),
      client.listCategories({ type: "LEVEL" }).catch(() => null),
      client.listCourses({ pageSize: 100 }).catch(() => null),
    ]);

    const subjects: Category[] = subjectsRes?.categories ?? [];
    const levels: Category[] = levelsRes?.categories ?? [];
    const subjectMap = new Map(subjects.map((c) => [c.id, c.name]));
    const levelMap = new Map(levels.map((c) => [c.id, c.name]));

    const categoryLines: string[] = [
      "# Danh mục Chủ đề (Subjects)",
      ...subjects.map((s) => `- ${s.name} (id: ${s.id})`),
      "",
      "# Cấp độ (Levels)",
      ...levels.map((l) => `- ${l.name} (id: ${l.id})`),
    ];

    const courses = coursesRes?.courses ?? [];
    const courseLines: string[] = [
      `# Danh sách Khóa học Công khai (${courses.length} khóa)`,
      "| Khóa học | Chủ đề | Cấp độ | Tổ chức | Đánh giá | Giá | Đường dẫn |",
      "| :--- | :--- | :--- | :--- | :--- | :--- | :--- |",
      ...courses.map((c) => {
        const slugOrId = c.slug || c.id;
        const url = `/courses/${encodeURIComponent(slugOrId)}`;
        const subject = subjectMap.get(c.subject) ?? c.subject ?? "";
        const level = levelMap.get(c.level) ?? c.level ?? "";
        const rating =
          c.averageRating > 0
            ? `${c.averageRating.toFixed(1)}★ (${c.reviewCount})`
            : "Chưa có đánh giá";
        return `| ${escapeTableCell(c.title)} | ${escapeTableCell(subject)} | ${escapeTableCell(level)} | ${escapeTableCell(c.partnerName)} | ${rating} | ${formatPriceVnd(c.price)} | ${url} |`;
      }),
    ];

    const result: CachedCatalogData = {
      categoryLines,
      courseLines,
      expiresAt: now + CATALOG_CACHE_TTL_MS,
    };
    // Avoid negative caching on transient RPC failures
    if (subjectsRes !== null && levelsRes !== null && coursesRes !== null) {
      cache = result;
    }
    return result;
  }

  return {
    mountPoint: "/catalog",
    tier: "remote",
    description:
      "Published course catalog (`/catalog/courses.md`) & taxonomy (`/catalog/categories.md`)",
    listEntries(relativePath: string): VfsEntry[] | null {
      if (relativePath) return null;
      return [
        {
          path: "courses.md",
          kind: "file",
          description:
            "Published courses table with subject, level, rating, price, and /courses/[slug] URLs",
        },
        {
          path: "categories.md",
          kind: "file",
          description: "Standard LMS course subjects and difficulty levels",
        },
      ];
    },
    async readLines(relativePath: string): Promise<string[] | null> {
      if (relativePath !== "courses.md" && relativePath !== "categories.md") {
        return null;
      }
      const data = await ensureLoaded();
      return relativePath === "courses.md" ? data.courseLines : data.categoryLines;
    },
    async getSearchableFiles(relativeScope: string): Promise<VfsSearchFile[]> {
      const data = await ensureLoaded();
      const files: VfsSearchFile[] = [];
      if (!relativeScope || relativeScope === "courses.md") {
        files.push({ path: "/catalog/courses.md", lines: data.courseLines });
      }
      if (!relativeScope || relativeScope === "categories.md") {
        files.push({ path: "/catalog/categories.md", lines: data.categoryLines });
      }
      return files;
    },
  };
}
