import { Suspense } from "react";
import type { Metadata } from "next";
import { cacheLife, cacheTag } from "next/cache";
import { CourseGridSkeleton } from "@/components/course/CourseGridSkeleton";
import { getPublicRpcServerClient } from "@/lib/server_connect_client";
import {
  DEFAULT_CATALOG_SPECIALIZATION_PAGE_SIZE,
  DEFAULT_COURSE_PAGE_SIZE,
} from "@/lib/catalog_constants";
import {
  CatalogService,
  type Course,
  type Category,
  type Specialization,
} from "@/gen/catalog/v1/catalog_pb";
import { CourseCatalogClient } from "./CourseCatalogClient";

export const metadata: Metadata = {
  title: "Danh Sách Khóa Học",
  description: "Khám phá danh sách các khóa học chất lượng cao về AI và Công nghệ thông tin.",
};

interface CatalogFilterParams {
  searchQuery: string;
  subject: string;
  level: string;
  sortBy: string;
}

async function getCachedInitialCatalog(filters: CatalogFilterParams) {
  "use cache";
  cacheTag("courses", "categories", "specializations", "catalog", "courses-initial");

  let initialCourses: Course[] = [];
  let initialNextPageToken = "";
  let initialSubjects: Category[] = [];
  let initialLevels: Category[] = [];
  let initialSpecializations: Specialization[] | undefined = undefined;
  let serverFetchFailed = false;

  const shouldFetchSpecializations = !filters.subject && !filters.level;

  try {
    const client = getPublicRpcServerClient(CatalogService);
    const [coursesRes, subjectsRes, levelsRes, specializationsRes] = await Promise.all([
      client.listCourses({
        searchQuery: filters.searchQuery,
        subject: filters.subject,
        level: filters.level,
        sortBy: filters.sortBy,
        pageSize: DEFAULT_COURSE_PAGE_SIZE,
      }),
      client.listCategories({ type: "SUBJECT" }),
      client.listCategories({ type: "LEVEL" }),
      shouldFetchSpecializations
        ? client.listSpecializations({
            searchQuery: filters.searchQuery,
            pageSize: DEFAULT_CATALOG_SPECIALIZATION_PAGE_SIZE,
            pageToken: "",
          })
        : Promise.resolve(null),
    ]);
    initialCourses = coursesRes.courses;
    initialNextPageToken = coursesRes.nextPageToken || "";
    initialSubjects = subjectsRes.categories;
    initialLevels = levelsRes.categories;
    if (specializationsRes) {
      initialSpecializations = specializationsRes.specializations;
    }
    cacheLife("hours");
  } catch (err: unknown) {
    serverFetchFailed = true;
    // Avoid caching transient backend failures for hours (single cacheLife call per invocation)
    cacheLife({ stale: 5, revalidate: 5, expire: 10 });
    if (process.env.NODE_ENV !== "production") {
      console.warn(
        "Server catalog fetch fallback to client:",
        err instanceof Error ? err.message : err,
      );
    }
  }

  return {
    initialCourses,
    initialNextPageToken,
    initialSubjects,
    initialLevels,
    initialSpecializations,
    initialFetchedAt: Date.now(),
    serverFetchFailed,
  };
}

async function CourseCatalogWrapper({
  searchParamsPromise,
}: {
  searchParamsPromise: Promise<{
    q?: string;
    category?: string;
    subject?: string;
    level?: string;
    sort?: string;
  }>;
}) {
  const sp = await searchParamsPromise;
  const initialFilters: CatalogFilterParams = {
    searchQuery: typeof sp.q === "string" ? sp.q : "",
    subject:
      (typeof sp.category === "string" && sp.category) ||
      (typeof sp.subject === "string" ? sp.subject : ""),
    level: typeof sp.level === "string" ? sp.level : "",
    sortBy: typeof sp.sort === "string" ? sp.sort : "",
  };
  const filtersKey = `${initialFilters.searchQuery}|${initialFilters.subject}|${initialFilters.level}|${initialFilters.sortBy}`;

  const {
    initialCourses,
    initialNextPageToken,
    initialSubjects,
    initialLevels,
    initialSpecializations,
    initialFetchedAt,
    serverFetchFailed,
  } = await getCachedInitialCatalog(initialFilters);

  return (
    <CourseCatalogClient
      key={filtersKey}
      initialFilters={initialFilters}
      initialCourses={initialCourses}
      initialNextPageToken={initialNextPageToken}
      initialSubjects={initialSubjects}
      initialLevels={initialLevels}
      initialSpecializations={initialSpecializations}
      initialFetchedAt={initialFetchedAt}
      serverFetchFailed={serverFetchFailed}
    />
  );
}

export default function CoursesPage({
  searchParams,
}: {
  searchParams: Promise<{
    q?: string;
    category?: string;
    subject?: string;
    level?: string;
    sort?: string;
  }>;
}) {
  return (
    <main className="w-full max-w-7xl mx-auto px-4 sm:px-6 py-8 sm:py-10 min-h-[65vh] bg-background text-foreground">
      {/* 🟢 KHUNG TĨNH TẦNG 1: Render ngay lập tức 0ms */}
      <div className="mb-8 max-w-3xl space-y-2">
        <p className="text-xs font-semibold text-primary">
          Danh mục khóa học và lộ trình chuyên ngành
        </p>
        <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-foreground text-balance">
          Khám phá khóa học và lộ trình học tập
        </h1>
        <p className="text-sm text-muted-foreground leading-relaxed">
          Học tập với bài giảng video tương tác, phụ đề thông minh, bài tập thực hành và thảo luận
          cùng giảng viên.
        </p>
      </div>

      {/* 🔵 SUSPENSE BỌC KHU VỰC BỘ LỌC VÀ LƯỚI KHÓA HỌC ĐỘNG */}
      <Suspense fallback={<CourseGridSkeleton />}>
        <CourseCatalogWrapper searchParamsPromise={searchParams} />
      </Suspense>
    </main>
  );
}
