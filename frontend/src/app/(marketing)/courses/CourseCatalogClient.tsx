"use client";

import { useState, useEffect, useRef, useMemo } from "react";
import { useSearchParams } from "next/navigation";
import type { InfiniteData } from "@tanstack/react-query";
import { CourseCard } from "@/components/course/CourseCard";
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
  useRecordCourseSearchMutation,
  type CoursesPageResult,
} from "@/lib/query_hooks";
import { DEFAULT_COURSE_PAGE_SIZE } from "@/lib/catalog_constants";
import { useAuth } from "@/components/providers/AuthProvider";
import { Search, RotateCcw, X, ChevronDown, ChevronUp } from "lucide-react";

import type { Course, Category } from "@/gen/catalog/v1/catalog_pb";

const COLLAPSED_SUBJECT_LIMIT = 6;

interface CourseCatalogClientProps {
  initialCourses?: Course[];
  initialNextPageToken?: string;
  initialSubjects?: Category[];
  initialLevels?: Category[];
  initialFetchedAt?: number;
  serverFetchFailed?: boolean;
}

export function CourseCatalogClient({
  initialCourses,
  initialNextPageToken = "",
  initialSubjects,
  initialLevels,
  initialFetchedAt,
  serverFetchFailed = false,
}: CourseCatalogClientProps) {
  const searchParams = useSearchParams();
  const initialQ = searchParams.get("q") || "";
  const initialCategory = searchParams.get("category") || searchParams.get("subject") || "";

  const [searchQuery, setSearchQuery] = useState(initialQ);
  const [debouncedSearch, setDebouncedSearch] = useState(initialQ);
  const [subject, setSubject] = useState<string>(initialCategory);
  const [level, setLevel] = useState<string>(searchParams.get("level") || "");
  const [sortBy, setSortBy] = useState(searchParams.get("sort") || "");
  const [isSubjectsExpanded, setIsSubjectsExpanded] = useState(false);
  const { isAuthenticated } = useAuth();
  const { mutate: recordSearch } = useRecordCourseSearchMutation();
  const lastRecordedKeyRef = useRef<string>("");

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(searchQuery), 200);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  const hasActiveFilters = Boolean(debouncedSearch || subject || level || sortBy);
  const hasServerInitialCatalog = Boolean(
    !hasActiveFilters && !serverFetchFailed && initialCourses !== undefined,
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
  const isSubjectMatch = (s: Category) =>
    Boolean(subject) && (subject === s.id || subject === s.slug || subject === s.name);

  const visibleSubjects = useMemo(() => {
    if (isSubjectsExpanded || subjects.length <= COLLAPSED_SUBJECT_LIMIT) {
      return subjects;
    }
    const topSubjects = subjects.slice(0, COLLAPSED_SUBJECT_LIMIT);
    if (
      !subject ||
      topSubjects.some((s) => subject === s.id || subject === s.slug || subject === s.name)
    ) {
      return topSubjects;
    }
    const activeSubject = subjects.find(
      (s) => subject === s.id || subject === s.slug || subject === s.name,
    );
    if (!activeSubject) {
      return topSubjects;
    }
    return [activeSubject, ...subjects.slice(0, COLLAPSED_SUBJECT_LIMIT - 1)];
  }, [isSubjectsExpanded, subjects, subject]);

  const hiddenSubjectsCount = Math.max(0, subjects.length - COLLAPSED_SUBJECT_LIMIT);

  const error = queryError ? queryError.message : null;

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
              className="w-4.5 h-4.5 absolute left-4 top-1/2 -translate-y-1/2 text-on-surface-variant pointer-events-none z-10"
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
                <X className="w-3.5 h-3.5" aria-hidden="true" />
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
                <RotateCcw className="w-3.5 h-3.5 mr-1.5" aria-hidden="true" />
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
          {/* Subject Chips (Show 6 featured + active pinning + expand toggle) */}
          <div className="flex items-start gap-2">
            <span className="text-xs font-bold text-on-surface-variant uppercase tracking-wider w-16 pt-1.5 shrink-0 hidden md:inline-block">
              {"Chủ đề"}
            </span>
            <div className="flex flex-1 flex-wrap items-center gap-2">
              <Chip variant="filter" selected={subject === ""} onClick={() => setSubject("")}>
                {"Tất cả chủ đề"}
              </Chip>
              {visibleSubjects.map((s) => {
                const isSelected = isSubjectMatch(s);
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
              {hiddenSubjectsCount > 0 && (
                <Chip
                  variant="assist"
                  aria-expanded={isSubjectsExpanded}
                  trailingIcon={
                    isSubjectsExpanded ? (
                      <ChevronUp className="w-4 h-4" aria-hidden="true" />
                    ) : (
                      <ChevronDown className="w-4 h-4" aria-hidden="true" />
                    )
                  }
                  onClick={() => setIsSubjectsExpanded((prev) => !prev)}
                  className="border-primary/30 bg-primary-container/35 text-primary hover:bg-primary-container/60 font-semibold"
                >
                  {isSubjectsExpanded ? "Thu gọn" : `+${hiddenSubjectsCount} chủ đề khác`}
                </Chip>
              )}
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
        <div className="w-full min-h-[360px] flex flex-col items-center justify-center text-center p-8 bg-surface-container-low rounded-3xl border border-dashed border-outline-variant">
          <div className="w-16 h-16 rounded-full bg-surface-variant text-on-surface-variant flex items-center justify-center mb-4">
            <Search className="w-8 h-8" aria-hidden="true" />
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
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{"Xóa bộ lọc"}</span>
            </Button>
          )}
        </div>
      ) : (
        <>
          <div
            className={`w-full grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8 transition-opacity duration-m3-short-4 ease-m3-emphasized ${isFetching && !isFetchingNextPage ? "opacity-60 pointer-events-none" : "opacity-100"}`}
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
