"use client";

import { useState, useEffect, useRef, useMemo } from "react";
import { useSearchParams } from "next/navigation";
import type { InfiniteData } from "@tanstack/react-query";
import { CourseCard } from "@/components/course/CourseCard";
import { SpecializationCard } from "@/components/course/SpecializationCard";
import { CourseGridSkeleton } from "@/components/course/CourseGridSkeleton";
import { Button } from "@/components/ui/Button";
import { Surface } from "@/components/ui/Surface";
import { Chip } from "@/components/ui/Chip";
import { IconButton } from "@/components/ui/IconButton";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import {
  useInfiniteCoursesQuery,
  useCategoriesQuery,
  usePublicSpecializationsQuery,
  useRecordCourseSearchMutation,
  type CoursesPageResult,
} from "@/lib/query_hooks";
import {
  DEFAULT_CATALOG_SPECIALIZATION_PAGE_SIZE,
  DEFAULT_COURSE_PAGE_SIZE,
} from "@/lib/catalog_constants";
import { useAuth } from "@/components/providers/AuthProvider";
import { usePageAction } from "@/lib/ai_page_actions";
import { Award, Search, RotateCcw, X, MoreHorizontal, ChevronUp } from "lucide-react";

import type { Course, Category, Specialization } from "@/gen/catalog/v1/catalog_pb";

const DEFAULT_TWO_ROW_SUBJECT_LIMIT = 8;

const LEVEL_ALIAS_TERMS: Record<string, string[]> = {
  beginner: ["cơ bản", "nhập môn", "người mới", "beginner"],
  intermediate: ["trung bình", "trung cấp", "intermediate"],
  advanced: ["nâng cao", "chuyên sâu", "advanced"],
};

const SUBJECT_ALIAS_TERMS: Record<string, string[]> = {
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

function findCategoryByInput(
  categories: Category[],
  rawInput: string,
  aliases: Record<string, string[]>,
): Category | undefined {
  const lower = rawInput.toLowerCase();
  const direct = categories.find(
    (c) =>
      c.id.toLowerCase() === lower ||
      c.slug.toLowerCase() === lower ||
      c.name.toLowerCase() === lower ||
      c.name.toLowerCase().includes(lower),
  );
  if (direct) return direct;
  for (const [canonical, terms] of Object.entries(aliases)) {
    if (terms.some((term) => lower.includes(term))) {
      const matched = categories.find(
        (c) => c.name.toLowerCase().includes(canonical) || c.slug.toLowerCase().includes(canonical),
      );
      if (matched) return matched;
    }
  }
  return undefined;
}

function isCategoryMatch(category: Category, selected: string): boolean {
  return Boolean(
    selected &&
    (selected === category.id || selected === category.slug || selected === category.name),
  );
}

function fitsWithinTwoRows(itemWidths: number[], containerWidth: number, gapPx: number): boolean {
  if (containerWidth <= 0) return true;
  let rows = 1;
  let rowWidth = 0;
  for (const width of itemWidths) {
    if (rowWidth === 0) {
      rowWidth = width;
    } else if (rowWidth + gapPx + width <= containerWidth) {
      rowWidth += gapPx + width;
    } else {
      rows += 1;
      rowWidth = width;
      if (rows > 2) return false;
    }
  }
  return true;
}

function computeTwoRowSubjectCount(
  containerWidth: number,
  allChipWidth: number,
  subjectWidths: number[],
  toggleWidth: number,
  gapPx = 8,
): number {
  if (subjectWidths.length === 0 || containerWidth <= 0) {
    return subjectWidths.length;
  }
  if (fitsWithinTwoRows([allChipWidth, ...subjectWidths], containerWidth, gapPx)) {
    return subjectWidths.length;
  }
  for (let count = subjectWidths.length - 1; count >= 1; count -= 1) {
    if (
      fitsWithinTwoRows(
        [allChipWidth, ...subjectWidths.slice(0, count), toggleWidth],
        containerWidth,
        gapPx,
      )
    ) {
      return count;
    }
  }
  return 1;
}

interface CourseCatalogClientProps {
  initialFilters?: {
    searchQuery: string;
    subject: string;
    level: string;
    sortBy: string;
  };
  initialCourses?: Course[];
  initialNextPageToken?: string;
  initialSubjects?: Category[];
  initialLevels?: Category[];
  initialSpecializations?: Specialization[];
  initialFetchedAt?: number;
  serverFetchFailed?: boolean;
}

export function CourseCatalogClient({
  initialFilters,
  initialCourses,
  initialNextPageToken = "",
  initialSubjects,
  initialLevels,
  initialSpecializations,
  initialFetchedAt,
  serverFetchFailed = false,
}: CourseCatalogClientProps) {
  const searchParams = useSearchParams();
  const initialQ = searchParams.get("q") || initialFilters?.searchQuery || "";
  const initialCategory =
    searchParams.get("category") || searchParams.get("subject") || initialFilters?.subject || "";

  const [searchQuery, setSearchQuery] = useState(initialQ);
  const [debouncedSearch, setDebouncedSearch] = useState(initialQ);
  const [subject, setSubject] = useState<string>(initialCategory);
  const [level, setLevel] = useState<string>(
    searchParams.get("level") || initialFilters?.level || "",
  );
  const [sortBy, setSortBy] = useState(searchParams.get("sort") || initialFilters?.sortBy || "");
  const [isSubjectsExpanded, setIsSubjectsExpanded] = useState(false);
  const [twoRowLimit, setTwoRowLimit] = useState(DEFAULT_TWO_ROW_SUBJECT_LIMIT);
  const subjectContainerRef = useRef<HTMLDivElement>(null);
  const measureContainerRef = useRef<HTMLDivElement>(null);
  const { isAuthenticated } = useAuth();
  const showSpecializations = !subject && !level;
  const hasServerInitialSpecializations = Boolean(
    showSpecializations &&
    debouncedSearch === (initialFilters?.searchQuery ?? "") &&
    !serverFetchFailed &&
    initialSpecializations !== undefined,
  );
  const { data: specializations = [] } = usePublicSpecializationsQuery(
    {
      searchQuery: debouncedSearch,
      pageSize: DEFAULT_CATALOG_SPECIALIZATION_PAGE_SIZE,
    },
    {
      enabled: showSpecializations,
      ...(hasServerInitialSpecializations
        ? isAuthenticated
          ? {
              placeholderData: (prev) => prev ?? initialSpecializations,
            }
          : {
              initialData: initialSpecializations,
              initialDataUpdatedAt: initialFetchedAt,
            }
        : {}),
    },
  );
  const { mutate: recordSearch } = useRecordCourseSearchMutation();
  const lastRecordedKeyRef = useRef<string>("");

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(searchQuery), 200);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  const matchesServerFilters =
    debouncedSearch === (initialFilters?.searchQuery ?? "") &&
    subject === (initialFilters?.subject ?? "") &&
    level === (initialFilters?.level ?? "") &&
    sortBy === (initialFilters?.sortBy ?? "");
  const hasServerInitialCatalog = Boolean(
    matchesServerFilters && !serverFetchFailed && initialCourses !== undefined,
  );

  const initialInfiniteData: InfiniteData<CoursesPageResult, string> | undefined =
    hasServerInitialCatalog
      ? {
          pages: [
            {
              courses: initialCourses ?? [],
              nextPageToken: initialNextPageToken,
            },
          ],
          pageParams: [""],
        }
      : undefined;

  const {
    data: infiniteData,
    isPending: loading,
    isFetching,
    isPlaceholderData,
    isFetchingNextPage,
    isFetchNextPageError,
    hasNextPage,
    fetchNextPage,
    error: queryError,
  } = useInfiniteCoursesQuery(
    {
      searchQuery: debouncedSearch,
      subject,
      level,
      sortBy,
      pageSize: DEFAULT_COURSE_PAGE_SIZE,
    },
    initialInfiniteData
      ? isAuthenticated
        ? {
            // Keep previous authenticated results during filter changes; only fall back
            // to the public B2C server snapshot on initial mount so B2B courses stay intact.
            placeholderData: (prev) => prev ?? initialInfiniteData,
          }
        : {
            initialData: initialInfiniteData,
            initialDataUpdatedAt: initialFetchedAt,
          }
      : undefined,
  );

  const courses = useMemo(() => {
    const pages = infiniteData?.pages ?? [];
    const seen = new Set<string>();
    const deduped: Course[] = [];
    for (const page of pages) {
      for (const course of page.courses) {
        if (!seen.has(course.id)) {
          seen.add(course.id);
          deduped.push(course);
        }
      }
    }
    return deduped;
  }, [infiniteData]);

  const firstPageCount = infiniteData?.pages[0]?.courses.length ?? 0;

  const { data: subjects = [] } = useCategoriesQuery(
    "SUBJECT",
    !serverFetchFailed && initialSubjects && initialSubjects.length > 0
      ? { initialData: initialSubjects, initialDataUpdatedAt: initialFetchedAt }
      : undefined,
  );
  const { data: levels = [] } = useCategoriesQuery(
    "LEVEL",
    !serverFetchFailed && initialLevels && initialLevels.length > 0
      ? { initialData: initialLevels, initialDataUpdatedAt: initialFetchedAt }
      : undefined,
  );

  useEffect(() => {
    const q = debouncedSearch.trim();
    if (!isAuthenticated || q.length < 2 || loading || isFetching) {
      return;
    }

    const currentKey = `${q}|${subject}|${level}|${sortBy}|${firstPageCount}`;
    if (lastRecordedKeyRef.current === currentKey) {
      return;
    }

    lastRecordedKeyRef.current = currentKey;
    const filtersJson = JSON.stringify({
      subject: subject || undefined,
      level: level || undefined,
      sortBy: sortBy || undefined,
    });

    recordSearch({
      searchQuery: q,
      filtersJson,
      resultCount: firstPageCount,
    });
  }, [
    debouncedSearch,
    subject,
    level,
    sortBy,
    loading,
    isFetching,
    firstPageCount,
    isAuthenticated,
    recordSearch,
  ]);
  const orderedCollapsedSubjects = useMemo(() => {
    if (!subject) return subjects;
    const idx = subjects.findIndex((s) => isCategoryMatch(s, subject));
    if (idx < 0 || idx < 5) return subjects;
    return [subjects[idx], ...subjects.slice(0, idx), ...subjects.slice(idx + 1)];
  }, [subjects, subject]);

  useEffect(() => {
    const container = subjectContainerRef.current;
    const measureEl = measureContainerRef.current;
    if (!container || !measureEl) return;

    const recalc = () => {
      const containerWidth = Math.floor(container.getBoundingClientRect().width);
      if (containerWidth <= 0) return;
      const allEl = measureEl.querySelector<HTMLElement>("[data-measure='all']");
      const toggleEl = measureEl.querySelector<HTMLElement>("[data-measure='toggle']");
      const itemEls = measureEl.querySelectorAll<HTMLElement>("[data-measure='subject']");
      if (!allEl || !toggleEl || itemEls.length === 0) return;

      const allWidth = Math.ceil(allEl.getBoundingClientRect().width);
      const toggleWidth = Math.ceil(toggleEl.getBoundingClientRect().width);
      const itemWidths = Array.from(itemEls).map((el) =>
        Math.ceil(el.getBoundingClientRect().width),
      );
      const nextCount = computeTwoRowSubjectCount(
        containerWidth - 2,
        allWidth,
        itemWidths,
        toggleWidth,
      );
      setTwoRowLimit(nextCount);
    };

    const observer = new ResizeObserver(recalc);
    observer.observe(container);
    observer.observe(measureEl);
    return () => observer.disconnect();
  }, [orderedCollapsedSubjects]);

  const effectiveLimit = Math.min(twoRowLimit, orderedCollapsedSubjects.length);
  const hasOverflowSubjects = effectiveLimit < orderedCollapsedSubjects.length;
  const hiddenSubjectsCount = Math.max(0, orderedCollapsedSubjects.length - effectiveLimit);

  const visibleSubjects = useMemo(() => {
    if (isSubjectsExpanded || !hasOverflowSubjects) {
      return orderedCollapsedSubjects;
    }
    return orderedCollapsedSubjects.slice(0, effectiveLimit);
  }, [isSubjectsExpanded, hasOverflowSubjects, orderedCollapsedSubjects, effectiveLimit]);

  const error = queryError ? queryError.message : null;

  usePageAction({
    id: "search-catalog-courses",
    label: "Tìm kiếm khóa học theo từ khóa trên trang Danh mục",
    policy: "auto",
    paramsHint: "Từ khóa tìm kiếm (để trống để xóa từ khóa)",
    run: (value) => {
      const q = (value ?? "").trim();
      setSearchQuery(q);
      return q ? `Đã tìm kiếm khóa học với từ khóa "${q}".` : "Đã xóa từ khóa tìm kiếm.";
    },
  });

  usePageAction({
    id: "filter-catalog-subject",
    label: "Lọc danh mục khóa học theo chủ đề",
    policy: "auto",
    paramsHint:
      subjects.length > 0
        ? `Tên/slug chủ đề (${subjects
            .slice(0, 6)
            .map((s) => s.name)
            .join(", ")}) hoặc 'all' để xem tất cả`
        : "Tên chủ đề hoặc 'all'",
    run: (value) => {
      const raw = (value ?? "").trim();
      if (!raw || raw.toLowerCase() === "all" || raw.toLowerCase() === "tất cả") {
        setSubject("");
        return "Đã bỏ lọc chủ đề (hiển thị tất cả chủ đề).";
      }
      const matched = findCategoryByInput(subjects, raw, SUBJECT_ALIAS_TERMS);
      if (!matched) {
        return `Không tìm thấy chủ đề khớp "${raw}".`;
      }
      setSubject(matched.id);
      return `Đã lọc theo chủ đề "${matched.name}".`;
    },
  });

  usePageAction({
    id: "filter-catalog-level",
    label: "Lọc danh mục khóa học theo cấp độ",
    policy: "auto",
    paramsHint:
      levels.length > 0
        ? `Tên/slug cấp độ (${levels.map((l) => l.name).join(", ")}) hoặc 'all'`
        : "Tên cấp độ hoặc 'all'",
    run: (value) => {
      const raw = (value ?? "").trim();
      if (!raw || raw.toLowerCase() === "all" || raw.toLowerCase() === "tất cả") {
        setLevel("");
        return "Đã bỏ lọc cấp độ (hiển thị tất cả cấp độ).";
      }
      const matched = findCategoryByInput(levels, raw, LEVEL_ALIAS_TERMS);
      if (!matched) {
        return `Không tìm thấy cấp độ khớp "${raw}".`;
      }
      setLevel(matched.id);
      return `Đã lọc theo cấp độ "${matched.name}".`;
    },
  });

  usePageAction({
    id: "sort-catalog-courses",
    label: "Sắp xếp danh sách khóa học",
    policy: "auto",
    paramsHint: "default | rating | popular | newest",
    run: (value) => {
      const normalized = (value ?? "").trim().toLowerCase();
      const next =
        normalized === "rating" || normalized === "popular" || normalized === "newest"
          ? normalized
          : "";
      setSortBy(next);
      return next ? `Đã sắp xếp khóa học theo "${next}".` : "Đã đặt lại thứ tự sắp xếp mặc định.";
    },
  });

  usePageAction({
    id: "reset-catalog-filters",
    label: "Xóa toàn bộ bộ lọc, từ khóa tìm kiếm và đặt lại sắp xếp mặc định",
    policy: "auto",
    run: () => {
      setSubject("");
      setLevel("");
      setSearchQuery("");
      setSortBy("");
      return "Đã xóa toàn bộ bộ lọc, từ khóa tìm kiếm và đặt lại sắp xếp mặc định.";
    },
  });

  const getCategoryTranslation = (slug: string, fallback: string) => fallback;

  return (
    <>
      {/* Controls Section: Search & Filters (MD3 Surface Container) */}
      <Surface variant="container" shape="3xl" className="w-full mb-10 p-5 md:p-6 space-y-5">
        {/* Top Toolbar: Search Bar + Controls */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-4 pb-4 border-b border-outline-variant">
          {/* Search Bar (MD3 Pill Input) */}
          <div className="relative flex-1">
            <Search
              className="size-4.5 absolute left-4 top-1/2 -translate-y-1/2 text-on-surface-variant pointer-events-none z-10"
              aria-hidden="true"
            />
            <Input
              type="search"
              name="search"
              inputMode="search"
              enterKeyHint="search"
              autoComplete="off"
              spellCheck={false}
              aria-label="Tìm kiếm khóa học"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={"Tìm kiếm khóa học theo tên hoặc từ khóa…"}
              className="w-full pl-11 pr-9 py-2.5 text-xs sm:text-sm bg-surface-container-lowest border border-outline-variant rounded-full text-on-surface placeholder:text-on-surface-variant/70 focus:border-primary focus:ring-1 focus:ring-primary [&::-webkit-search-cancel-button]:appearance-none"
            />
            {searchQuery && (
              <IconButton
                type="button"
                variant="standard"
                size="xs"
                onClick={() => setSearchQuery("")}
                aria-label="Xóa tìm kiếm"
                className="absolute right-2 top-1/2 -translate-y-1/2 text-on-surface-variant hover:text-on-surface hover:bg-surface-variant"
              >
                <X className="size-3.5" aria-hidden="true" />
              </IconButton>
            )}
          </div>

          {/* Action Controls: Reset Filters + Sort Dropdown */}
          <div className="flex flex-wrap items-center gap-3 shrink-0">
            {subject || level || searchQuery || sortBy ? (
              <Button
                type="button"
                variant="text"
                size="sm"
                onClick={() => {
                  setSubject("");
                  setLevel("");
                  setSearchQuery("");
                  setSortBy("");
                }}
                className="h-10 px-4 text-xs font-bold text-error bg-error-container/30 hover:bg-error-container/60 rounded-full border border-error/20 whitespace-nowrap shrink-0"
              >
                <RotateCcw className="size-3.5 mr-1.5" aria-hidden="true" />
                <span>{"Xóa bộ lọc"}</span>
              </Button>
            ) : null}

            {/* Sort Dropdown */}
            <div className="w-44 sm:w-48">
              <Select value={sortBy} onValueChange={(val) => setSortBy((val as string) || "")}>
                <Select.Trigger className="w-full h-10 text-xs font-bold bg-surface-container-lowest border border-outline-variant rounded-full px-4 text-on-surface">
                  <Select.Value placeholder={"Mặc định"}>
                    {sortBy === "rating"
                      ? "Đánh giá cao nhất"
                      : sortBy === "popular"
                        ? "Phổ biến nhất"
                        : sortBy === "newest"
                          ? "Mới nhất"
                          : "Mặc định"}
                  </Select.Value>
                </Select.Trigger>
                <Select.Content className="bg-surface-container-high border border-outline-variant rounded-2xl shadow-lg">
                  <Select.Item value="">{"Mặc định"}</Select.Item>
                  <Select.Item value="rating">{"Đánh giá cao nhất"}</Select.Item>
                  <Select.Item value="popular">{"Phổ biến nhất"}</Select.Item>
                  <Select.Item value="newest">{"Mới nhất"}</Select.Item>
                </Select.Content>
              </Select>
            </div>
          </div>
        </div>

        {/* Filter Chips Section (MD3 Filter Chips) */}
        <div className="space-y-3">
          {/* Subject Chips (Fill 2 full rows + compact ... / ^ toggle) */}
          <div className="flex items-start gap-2">
            <span className="text-xs font-bold text-on-surface-variant uppercase tracking-wider w-16 pt-1.5 shrink-0 hidden md:inline-block">
              {"Chủ đề"}
            </span>
            <div ref={subjectContainerRef} className="relative flex-1 min-w-0">
              {/* Hidden measurement row to pack exact 2 rows for any viewport width */}
              <div
                ref={measureContainerRef}
                aria-hidden="true"
                className="pointer-events-none invisible absolute left-0 top-0 flex items-center gap-2 h-0 overflow-hidden -z-10"
              >
                <div data-measure="all" className="shrink-0">
                  <Chip variant="filter" tabIndex={-1} selected={subject === ""}>
                    {"Tất cả chủ đề"}
                  </Chip>
                </div>
                {orderedCollapsedSubjects.map((s) => (
                  <div key={s.id} data-measure="subject" className="shrink-0">
                    <Chip variant="filter" tabIndex={-1} selected={isCategoryMatch(s, subject)}>
                      {getCategoryTranslation(s.slug, s.name)}
                    </Chip>
                  </div>
                ))}
                <button
                  type="button"
                  data-measure="toggle"
                  tabIndex={-1}
                  className="h-8 w-9 rounded-lg border border-outline-variant shrink-0 inline-flex items-center justify-center"
                >
                  <MoreHorizontal className="size-4" aria-hidden="true" />
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Chip variant="filter" selected={subject === ""} onClick={() => setSubject("")}>
                  {"Tất cả chủ đề"}
                </Chip>
                {visibleSubjects.map((s) => {
                  const isSelected = isCategoryMatch(s, subject);
                  return (
                    <Chip
                      key={s.id}
                      variant="filter"
                      selected={isSelected}
                      onClick={() => setSubject(isSelected ? "" : s.id)}
                    >
                      {getCategoryTranslation(s.slug, s.name)}
                    </Chip>
                  );
                })}
                {hasOverflowSubjects && (
                  <button
                    type="button"
                    aria-expanded={isSubjectsExpanded}
                    aria-label={
                      isSubjectsExpanded
                        ? "Thu gọn chủ đề"
                        : `Xem thêm ${hiddenSubjectsCount} chủ đề`
                    }
                    title={
                      isSubjectsExpanded
                        ? "Thu gọn chủ đề"
                        : `Xem thêm ${hiddenSubjectsCount} chủ đề`
                    }
                    onClick={() => setIsSubjectsExpanded((prev) => !prev)}
                    className="h-8 w-9 rounded-lg border border-outline-variant bg-surface-container-low text-on-surface-variant hover:bg-surface-container-high hover:text-primary hover:border-primary/40 active:scale-[0.98] transition cursor-pointer shrink-0 inline-flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 focus-visible:ring-offset-2"
                  >
                    {isSubjectsExpanded ? (
                      <ChevronUp className="size-4" aria-hidden="true" />
                    ) : (
                      <MoreHorizontal className="size-4" aria-hidden="true" />
                    )}
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Level Chips */}
          <div className="flex items-start gap-2">
            <span className="text-xs font-bold text-on-surface-variant uppercase tracking-wider w-16 pt-1.5 shrink-0 hidden md:inline-block">
              {"Cấp độ"}
            </span>
            <div className="flex flex-1 flex-wrap items-center gap-2">
              <Chip variant="filter" selected={level === ""} onClick={() => setLevel("")}>
                {"Tất cả cấp độ"}
              </Chip>
              {levels.map((l) => (
                <Chip
                  key={l.id}
                  variant="filter"
                  selected={level === l.id}
                  onClick={() => setLevel(level === l.id ? "" : l.id)}
                >
                  {getCategoryTranslation(l.slug, l.name)}
                </Chip>
              ))}
            </div>
          </div>
        </div>
      </Surface>

      {/* Featured Specializations Section */}
      {!subject && !level && specializations.length > 0 && (
        <section aria-labelledby="catalog-specializations-heading" className="mb-10 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded-xl bg-warning/15 text-warning-text">
                <Award aria-hidden="true" className="size-5" />
              </div>
              <div>
                <h2
                  id="catalog-specializations-heading"
                  className="text-lg sm:text-xl font-extrabold text-foreground tracking-tight"
                >
                  {"Chương trình Chuyên ngành"}
                </h2>
                <p className="text-xs text-muted-foreground">
                  {
                    "Học theo lộ trình bài bản, tiết kiệm học phí combo và nhận Chứng chỉ Chuyên ngành."
                  }
                </p>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 @min-[640px]/main:grid-cols-2 @min-[960px]/main:grid-cols-3 gap-6">
            {specializations.map((spec) => (
              <SpecializationCard key={spec.id} specialization={spec} />
            ))}
          </div>
        </section>
      )}

      {/* Content Section: Course Cards Grid */}
      {loading && courses.length === 0 ? (
        <CourseGridSkeleton />
      ) : error && courses.length === 0 ? (
        <div className="bg-error-container text-on-error-container border border-error/20 p-6 rounded-3xl text-center">
          <p className="font-bold">{error}</p>
          <p className="text-xs opacity-80 mt-2">
            {"Vui lòng kiểm tra kết nối mạng hoặc thử lại sau."}
          </p>
        </div>
      ) : courses.length === 0 ? (
        <div className="w-full min-h-90 flex flex-col items-center justify-center text-center p-8 bg-surface-container-low rounded-3xl border border-dashed border-outline-variant">
          <div className="size-16 rounded-full bg-surface-variant text-on-surface-variant flex items-center justify-center mb-4">
            <Search className="size-8" aria-hidden="true" />
          </div>
          <h3 className="text-lg font-bold text-on-surface mb-1">
            {"Không tìm thấy khóa học phù hợp"}
          </h3>
          <p className="text-sm text-on-surface-variant max-w-md mb-6 leading-relaxed">
            {
              "Chúng tôi không tìm thấy kết quả nào khớp với từ khóa tìm kiếm của bạn. Vui lòng thử từ khóa khác."
            }
          </p>
          {(subject || level || searchQuery || sortBy) && (
            <Button
              variant="filled"
              size="sm"
              onClick={() => {
                setSubject("");
                setLevel("");
                setSearchQuery("");
                setSortBy("");
              }}
              className="rounded-full px-6 shadow-xs flex items-center gap-2 font-bold"
            >
              <RotateCcw className="size-3.5" aria-hidden="true" />
              <span>{"Xóa bộ lọc"}</span>
            </Button>
          )}
        </div>
      ) : (
        <>
          <div
            className={`w-full grid grid-cols-1 @min-[640px]/main:grid-cols-2 @min-[960px]/main:grid-cols-3 gap-8 transition-opacity duration-[200ms] ease-m3-emphasized ${isFetching && !isFetchingNextPage ? "opacity-60 pointer-events-none" : "opacity-100"}`}
          >
            {courses.map((course) => (
              <CourseCard key={course.id} course={course} />
            ))}
          </div>
          {isFetchNextPageError ? (
            <div className="mt-8 bg-error-container text-on-error-container border border-error/20 p-4 rounded-2xl flex flex-col sm:flex-row items-center justify-between gap-3">
              <p className="text-sm font-semibold">
                {error || "Không thể tải thêm khóa học. Vui lòng thử lại."}
              </p>
              <Button
                type="button"
                variant="outlined"
                size="sm"
                disabled={isFetchingNextPage}
                onClick={() => void fetchNextPage()}
                className="rounded-full px-5 font-bold shrink-0"
              >
                {"Thử lại"}
              </Button>
            </div>
          ) : hasNextPage ? (
            <div className="mt-10 flex justify-center">
              <Button
                type="button"
                variant="outlined"
                size="md"
                disabled={isFetchingNextPage || isPlaceholderData}
                onClick={() => void fetchNextPage()}
                className="rounded-full px-8 font-bold"
              >
                {isFetchingNextPage ? "Đang tải thêm…" : "Xem thêm khóa học"}
              </Button>
            </div>
          ) : null}
        </>
      )}
    </>
  );
}
