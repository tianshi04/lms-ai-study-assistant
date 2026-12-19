"use client";

import { useState, useEffect, useRef, useMemo } from "react";
import { useSearchParams } from "next/navigation";
import type { InfiniteData } from "@tanstack/react-query";
import { CourseCard } from "@/components/course/CourseCard";
import { SpecializationCard } from "@/components/course/SpecializationCard";
import { CourseGridSkeleton } from "@/components/course/CourseGridSkeleton";
import { cn } from "@/lib/utils";
import { Button, ButtonPrimitive } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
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
import { Award, BookOpen, Search, RotateCcw, X, MoreHorizontal, ChevronUp } from "lucide-react";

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
      {/* Controls Section: Search & Filters */}
      <section className="w-full mb-8 bg-card border border-border/80 rounded-2xl p-4 sm:p-5 space-y-4">
        {/* Top Toolbar: Search Bar + Controls */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 pb-4 border-b border-border/70">
          <div className="flex-1 min-w-0">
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
              placeholder="Tìm kiếm khóa học theo tên hoặc từ khóa…"
              startAdornment={<Search className="size-4" aria-hidden="true" />}
              endAdornment={
                searchQuery ? (
                  <IconButton
                    type="button"
                    variant="standard"
                    size="xs"
                    onClick={() => setSearchQuery("")}
                    aria-label="Xóa tìm kiếm"
                  >
                    <X className="size-3.5" aria-hidden="true" />
                  </IconButton>
                ) : undefined
              }
            />
          </div>

          {/* Action Controls: Reset Filters + Sort Dropdown */}
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {subject || level || searchQuery || sortBy ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setSubject("");
                  setLevel("");
                  setSearchQuery("");
                  setSortBy("");
                }}
                className="shrink-0"
              >
                <RotateCcw className="size-3.5" aria-hidden="true" />
                <span>Xóa bộ lọc</span>
              </Button>
            ) : null}

            {/* Sort Dropdown */}
            <div className="w-44 sm:w-48">
              <Select value={sortBy} onValueChange={(val) => setSortBy((val as string) || "")}>
                <Select.Trigger className="w-full" aria-label="Sắp xếp khóa học">
                  <Select.Value placeholder="Mặc định">
                    {sortBy === "rating"
                      ? "Đánh giá cao nhất"
                      : sortBy === "popular"
                        ? "Phổ biến nhất"
                        : sortBy === "newest"
                          ? "Mới nhất"
                          : "Mặc định"}
                  </Select.Value>
                </Select.Trigger>
                <Select.Content>
                  <Select.Item value="">Mặc định</Select.Item>
                  <Select.Item value="rating">Đánh giá cao nhất</Select.Item>
                  <Select.Item value="popular">Phổ biến nhất</Select.Item>
                  <Select.Item value="newest">Mới nhất</Select.Item>
                </Select.Content>
              </Select>
            </div>
          </div>
        </div>

        {/* Filter Chips Section */}
        <div className="space-y-3">
          {/* Subject Chips (Fill 2 full rows + compact ... / ^ toggle) */}
          <div className="flex items-start gap-2">
            <span className="text-xs font-semibold text-muted-foreground w-16 pt-1.5 shrink-0 hidden md:inline-block">
              Chủ đề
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
                    Tất cả chủ đề
                  </Chip>
                </div>
                {orderedCollapsedSubjects.map((s) => (
                  <div key={s.id} data-measure="subject" className="shrink-0">
                    <Chip variant="filter" tabIndex={-1} selected={isCategoryMatch(s, subject)}>
                      {getCategoryTranslation(s.slug, s.name)}
                    </Chip>
                  </div>
                ))}
                <ButtonPrimitive
                  type="button"
                  data-measure="toggle"
                  tabIndex={-1}
                  className="h-8 w-9 rounded-lg border border-border shrink-0 inline-flex items-center justify-center"
                >
                  <MoreHorizontal className="size-4" aria-hidden="true" />
                </ButtonPrimitive>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Chip variant="filter" selected={subject === ""} onClick={() => setSubject("")}>
                  Tất cả chủ đề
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
                  <ButtonPrimitive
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
                    className="h-8 w-9 rounded-lg border border-border bg-muted/40 text-muted-foreground hover:bg-muted hover:text-foreground transition-colors cursor-pointer shrink-0 inline-flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {isSubjectsExpanded ? (
                      <ChevronUp className="size-4" aria-hidden="true" />
                    ) : (
                      <MoreHorizontal className="size-4" aria-hidden="true" />
                    )}
                  </ButtonPrimitive>
                )}
              </div>
            </div>
          </div>

          {/* Level Chips */}
          <div className="flex items-start gap-2">
            <span className="text-xs font-semibold text-muted-foreground w-16 pt-1.5 shrink-0 hidden md:inline-block">
              Cấp độ
            </span>
            <div className="flex flex-1 flex-wrap items-center gap-2">
              <Chip variant="filter" selected={level === ""} onClick={() => setLevel("")}>
                Tất cả cấp độ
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
      </section>

      {/* Featured Specializations Section */}
      {!subject && !level && specializations.length > 0 && (
        <section aria-labelledby="catalog-specializations-heading" className="mb-10 space-y-4">
          <div className="flex items-center gap-2.5">
            <div className="size-9 rounded-xl bg-primary-container text-primary flex items-center justify-center shrink-0">
              <Award aria-hidden="true" className="size-4" />
            </div>
            <div>
              <h2
                id="catalog-specializations-heading"
                className="text-lg sm:text-xl font-bold text-foreground tracking-tight"
              >
                Lộ trình chuyên sâu
              </h2>
              <p className="text-xs text-muted-foreground">
                Học theo chuỗi khóa học liên kết bài bản, ưu đãi học phí trọn bộ và nhận chứng chỉ
                lộ trình.
              </p>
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
      <section aria-labelledby="catalog-courses-heading" className="space-y-4">
        <div className="flex items-center gap-2.5">
          <div className="size-9 rounded-xl bg-primary-container text-primary flex items-center justify-center shrink-0">
            <BookOpen aria-hidden="true" className="size-4" />
          </div>
          <div>
            <h2
              id="catalog-courses-heading"
              className="text-lg sm:text-xl font-bold text-foreground tracking-tight"
            >
              Danh mục khóa học
            </h2>
            <p className="text-xs text-muted-foreground">
              Lựa chọn từng khóa học phù hợp với lĩnh vực, trình độ và mục tiêu kỹ năng của bạn.
            </p>
          </div>
        </div>

        {loading && courses.length === 0 ? (
          <CourseGridSkeleton />
        ) : error && courses.length === 0 ? (
          <ErrorState
            title={error}
            description="Vui lòng kiểm tra kết nối mạng hoặc thử lại sau."
          />
        ) : courses.length === 0 ? (
          <div className="bg-card border border-border/80 rounded-2xl p-8">
            <EmptyState
              icon={<Search className="size-6 text-muted-foreground" aria-hidden="true" />}
              title="Không tìm thấy khóa học phù hợp"
              description="Không có kết quả nào khớp với từ khóa hoặc bộ lọc hiện tại. Thử thay đổi điều kiện tìm kiếm."
              action={
                subject || level || searchQuery || sortBy ? (
                  <Button
                    type="button"
                    variant="tonal"
                    size="sm"
                    onClick={() => {
                      setSubject("");
                      setLevel("");
                      setSearchQuery("");
                      setSortBy("");
                    }}
                  >
                    <RotateCcw className="size-3.5" aria-hidden="true" />
                    <span>Xóa bộ lọc</span>
                  </Button>
                ) : undefined
              }
            />
          </div>
        ) : (
          <>
            <div
              className={cn(
                "w-full grid grid-cols-1 @min-[640px]/main:grid-cols-2 @min-[960px]/main:grid-cols-3 gap-6 transition-opacity duration-[200ms] ease-m3-emphasized",
                isFetching && !isFetchingNextPage
                  ? "opacity-60 pointer-events-none"
                  : "opacity-100",
              )}
            >
              {courses.map((course) => (
                <CourseCard key={course.id} course={course} />
              ))}
            </div>
            {isFetchNextPageError ? (
              <div className="mt-8 bg-surface-container-low border border-border border-s-2 border-s-destructive p-4 rounded-xl flex flex-col sm:flex-row items-center justify-between gap-3">
                <p className="text-sm font-medium text-foreground">
                  {error || "Không thể tải thêm khóa học. Vui lòng thử lại."}
                </p>
                <Button
                  type="button"
                  variant="outlined"
                  size="sm"
                  disabled={isFetchingNextPage}
                  onClick={() => void fetchNextPage()}
                  className="shrink-0"
                >
                  Thử lại
                </Button>
              </div>
            ) : hasNextPage ? (
              <div className="mt-8 flex justify-center">
                <Button
                  type="button"
                  variant="outlined"
                  size="md"
                  disabled={isFetchingNextPage || isPlaceholderData}
                  onClick={() => void fetchNextPage()}
                >
                  {isFetchingNextPage ? "Đang tải thêm…" : "Xem thêm khóa học"}
                </Button>
              </div>
            ) : null}
          </>
        )}
      </section>
    </>
  );
}
