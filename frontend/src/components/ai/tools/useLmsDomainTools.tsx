"use client";

import { useFrontendTool } from "@copilotkit/react-core/v2";
import { z } from "zod";
import { getRpcClient } from "@/lib/connect_client";
import { CatalogService, type Category, type Course } from "@/gen/catalog/v1/catalog_pb";
import { LearningService } from "@/gen/learning/v1/learning_pb";
import { CertificateService } from "@/gen/certificate/v1/certificate_pb";

const CATEGORY_CACHE_TTL_MS = 5 * 60_000;
let cachedCategories: {
  subjects: Category[];
  levels: Category[];
  expiresAt: number;
} | null = null;

async function getCatalogCategories(): Promise<{ subjects: Category[]; levels: Category[] }> {
  const now = Date.now();
  if (cachedCategories && cachedCategories.expiresAt > now) {
    return { subjects: cachedCategories.subjects, levels: cachedCategories.levels };
  }
  try {
    const client = getRpcClient(CatalogService);
    const [subjectsRes, levelsRes] = await Promise.all([
      client.listCategories({ type: "SUBJECT" }),
      client.listCategories({ type: "LEVEL" }),
    ]);
    cachedCategories = {
      subjects: subjectsRes.categories,
      levels: levelsRes.categories,
      expiresAt: now + CATEGORY_CACHE_TTL_MS,
    };
    return { subjects: subjectsRes.categories, levels: levelsRes.categories };
  } catch {
    return { subjects: [], levels: [] };
  }
}

const VIETNAMESE_LEVEL_ALIASES: Record<string, string[]> = {
  beginner: ["cơ bản", "nhập môn", "người mới", "beginner"],
  intermediate: ["trung bình", "trung cấp", "intermediate"],
  advanced: ["nâng cao", "chuyên sâu", "advanced"],
};

const VIETNAMESE_SUBJECT_ALIASES: Record<string, string[]> = {
  "computer science": ["khoa học máy tính", "lập trình", "computer science"],
  "data science": ["khoa học dữ liệu", "phân tích dữ liệu", "data science"],
  "artificial intelligence": [
    "trí tuệ nhân tạo",
    "machine learning",
    "ai",
    "deep learning",
    "artificial intelligence",
  ],
  business: ["kinh doanh", "kinh tế", "business"],
  "information technology": ["công nghệ thông tin", "đám mây", "cloud", "information technology"],
};

function resolveCategoryId(
  input: string | undefined,
  categories: Category[],
  aliases: Record<string, string[]>,
): string {
  const raw = (input || "").trim();
  if (!raw) return "";
  const lower = raw.toLowerCase();

  if (lower.includes("tất cả") || lower === "all") return "";

  const direct = categories.find(
    (c) => c.id.toLowerCase() === lower || c.name.toLowerCase() === lower,
  );
  if (direct) return direct.id;

  for (const [canonicalName, terms] of Object.entries(aliases)) {
    if (terms.some((term) => lower.includes(term))) {
      const matched = categories.find((c) => c.name.toLowerCase().includes(canonicalName));
      if (matched) return matched.id;
    }
  }

  const partial = categories.find(
    (c) => c.name.toLowerCase().includes(lower) || lower.includes(c.name.toLowerCase()),
  );
  return partial ? partial.id : "";
}

function toCourseSearchSummary(
  course: Course,
  subjectNameMap: Map<string, string>,
  levelNameMap: Map<string, string>,
) {
  return {
    id: course.id,
    slug: course.slug,
    url: `/courses/${encodeURIComponent(course.slug || course.id)}`,
    title: course.title,
    partnerName: course.partnerName,
    subject: subjectNameMap.get(course.subject) ?? course.subject,
    level: levelNameMap.get(course.level) ?? course.level,
    averageRating: course.averageRating,
    reviewCount: course.reviewCount,
    price: course.price,
  };
}

const findCoursesParameters = z.object({
  query: z.string().optional().describe("Từ khóa, tên khóa học hoặc kỹ năng muốn tìm"),
  category: z
    .string()
    .optional()
    .describe(
      "Chủ đề/lĩnh vực khóa học (ví dụ: Computer Science, Data Science, Artificial Intelligence, Business, Information Technology hoặc tên tiếng Việt tương ứng)",
    ),
  level: z
    .string()
    .optional()
    .describe(
      "Cấp độ khóa học (Beginner / Cơ bản, Intermediate / Trung bình, Advanced / Nâng cao)",
    ),
  sortBy: z
    .enum(["rating", "popular", "newest"])
    .optional()
    .describe(
      "Tiêu chí sắp xếp: 'rating' (đánh giá cao), 'popular' (phổ biến), 'newest' (mới nhất)",
    ),
});

type FindCoursesInput = z.infer<typeof findCoursesParameters>;

function buildSearchLabel(args: Partial<FindCoursesInput> | undefined): string {
  const parts: string[] = [];
  if (args?.query?.trim()) parts.push(`"${args.query.trim()}"`);
  if (args?.category?.trim()) parts.push(args.category.trim());
  if (args?.level?.trim() && !args.level.toLowerCase().includes("tất cả")) {
    parts.push(args.level.trim());
  }
  return parts.join(" · ");
}

/**
 * Registers consumer-workspace LMS data tools bound to ConnectRPC backend services:
 * 1. `findCourses`: queries `CatalogService.ListCourses` and returns structured JSON.
 * 2. `getMyLearningOverview`: queries `LearningService.ListMyEnrolledCourses` and
 *    `CertificateService.ListMyCertificates` and returns structured JSON.
 *
 * Results are rendered by the AI via Markdown links or inline `json-render` (`spec` blocks),
 * keeping the client free of bespoke domain-card UI components.
 */
export function useLmsDomainTools() {
  useFrontendTool(
    {
      name: "findCourses",
      description:
        "Tìm kiếm và lọc khóa học thực tế trong danh mục LMS theo từ khóa, chủ đề/lĩnh vực, cấp độ và sắp xếp; trả về danh sách dữ liệu khóa học kèm đường dẫn chi tiết.",
      parameters: findCoursesParameters,
      handler: async ({ query, category, level, sortBy }: FindCoursesInput) => {
        const cleanQuery = (query || "").trim();
        const cleanCategory = (category || "").trim();
        const cleanLevel = (level || "").trim();
        const label = buildSearchLabel({
          query: cleanQuery,
          category: cleanCategory,
          level: cleanLevel,
        });

        try {
          const client = getRpcClient(CatalogService);
          const { subjects, levels } = await getCatalogCategories();
          const subjectId = resolveCategoryId(cleanCategory, subjects, VIETNAMESE_SUBJECT_ALIASES);
          const levelId = resolveCategoryId(cleanLevel, levels, VIETNAMESE_LEVEL_ALIASES);

          const urlParams = new URLSearchParams();
          if (cleanQuery) urlParams.set("q", cleanQuery);
          if (subjectId) urlParams.set("category", subjectId);
          else if (cleanCategory) urlParams.set("q", cleanQuery || cleanCategory);
          if (levelId) urlParams.set("level", levelId);
          if (sortBy) urlParams.set("sort", sortBy);
          const searchUrl = urlParams.toString() ? `/courses?${urlParams.toString()}` : "/courses";

          const subjectNameMap = new Map(subjects.map((c) => [c.id, c.name]));
          const levelNameMap = new Map(levels.map((c) => [c.id, c.name]));

          let res = await client.listCourses({
            searchQuery: cleanQuery || (!subjectId ? cleanCategory : ""),
            subject: subjectId,
            level: levelId,
            sortBy: sortBy || "",
            pageSize: 5,
          });

          if (res.courses.length === 0 && levelId && (subjectId || cleanQuery)) {
            res = await client.listCourses({
              searchQuery: cleanQuery || (!subjectId ? cleanCategory : ""),
              subject: subjectId,
              sortBy: sortBy || "",
              pageSize: 5,
            });
          }

          if (res.courses.length === 0 && cleanCategory && !cleanQuery) {
            res = await client.listCourses({
              searchQuery: cleanCategory,
              sortBy: sortBy || "",
              pageSize: 5,
            });
          }

          return {
            label: label || "danh mục LMS",
            searchUrl,
            courses: res.courses
              .slice(0, 5)
              .map((course) => toCourseSearchSummary(course, subjectNameMap, levelNameMap)),
          };
        } catch {
          return {
            label: label || "danh mục LMS",
            searchUrl: "/courses",
            courses: [],
          };
        }
      },
    },
    [],
  );

  useFrontendTool(
    {
      name: "getMyLearningOverview",
      description:
        "Tra cứu các khóa học đang học, khóa đã hoàn thành, tiến độ phần trăm và chứng chỉ cá nhân của người dùng hiện tại.",
      parameters: z.object({
        filter: z
          .enum(["all", "in-progress", "completed", "certificates"])
          .optional()
          .describe(
            "Bộ lọc hiển thị: 'all' (tổng quan tất cả), 'in-progress' (đang học), 'completed' (đã hoàn thành), 'certificates' (chứng chỉ)",
          ),
      }),
      handler: async ({
        filter = "all",
      }: {
        filter?: "all" | "in-progress" | "completed" | "certificates";
      }) => {
        try {
          const learningClient = getRpcClient(LearningService);
          const certClient = getRpcClient(CertificateService);
          const [coursesRes, certsRes] = await Promise.all([
            learningClient.listMyEnrolledCourses({}),
            certClient.listMyCertificates({}),
          ]);

          const allCourses = coursesRes.courses ?? [];
          const allCerts = certsRes.certificates ?? [];

          const inProgress = allCourses.filter(
            (c) => c.progressPercent < 100 && c.status !== "COMPLETED",
          );
          const completed = allCourses.filter(
            (c) => c.progressPercent >= 100 || c.status === "COMPLETED",
          );

          const selectedCourses =
            filter === "certificates"
              ? []
              : filter === "in-progress"
                ? inProgress
                : filter === "completed"
                  ? completed
                  : [...inProgress, ...completed];

          const selectedCerts =
            filter === "certificates" || filter === "all" ? allCerts.slice(0, 3) : [];

          return {
            filter,
            totalInProgress: inProgress.length,
            totalCompleted: completed.length,
            totalCertificates: allCerts.length,
            courses: selectedCourses.slice(0, 4).map((c) => ({
              courseId: c.courseId,
              courseTitle: c.courseTitle,
              partnerName: c.partnerName,
              progressPercent: c.progressPercent,
              status: c.status,
              resumeUrl: c.lastAccessedItemId
                ? `/learn/${encodeURIComponent(c.courseId)}?itemId=${encodeURIComponent(c.lastAccessedItemId)}`
                : `/learn/${encodeURIComponent(c.courseId)}`,
            })),
            certificates: selectedCerts.map((cert) => ({
              certificateId: cert.certificateId,
              title: cert.courseTitle || "Chứng chỉ hoàn thành",
              partnerName: cert.partnerName,
              verifyUrl: `/verify/${encodeURIComponent(cert.certificateId)}`,
            })),
          };
        } catch {
          return {
            filter,
            totalInProgress: 0,
            totalCompleted: 0,
            totalCertificates: 0,
            courses: [],
            certificates: [],
          };
        }
      },
    },
    [],
  );
}
