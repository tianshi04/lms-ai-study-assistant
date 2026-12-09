"use client";

import { useRef } from "react";
import Link from "next/link";
import { useQueryClient } from "@tanstack/react-query";
import { CatalogService } from "@/gen/catalog/v1/catalog_pb";
import { getRpcClient } from "@/lib/connect_client";
import { DEFAULT_COURSE_PAGE_SIZE } from "@/lib/catalog_constants";
import { useAuth } from "@/components/providers/AuthProvider";

interface SubjectChipLinkProps {
  queryValue: string;
  label: string;
}

export function SubjectChipLink({ queryValue, label }: SubjectChipLinkProps) {
  const queryClient = useQueryClient();
  const { isAuthenticated, userId } = useAuth();
  const prefetchedKeyRef = useRef<string | null>(null);

  const handleIntent = () => {
    const authScope = isAuthenticated ? userId || "authenticated" : "public";
    const prefetchKey = `${authScope}:${queryValue}`;
    if (prefetchedKeyRef.current === prefetchKey) return;
    prefetchedKeyRef.current = prefetchKey;
    const normalizedFilters = {
      searchQuery: "",
      subject: queryValue,
      level: "",
      sortBy: "",
      pageSize: DEFAULT_COURSE_PAGE_SIZE,
    };
    void queryClient.prefetchInfiniteQuery({
      queryKey: ["courses", authScope, "infinite", normalizedFilters],
      initialPageParam: "",
      queryFn: async ({ pageParam }) => {
        const client = getRpcClient(CatalogService);
        const res = await client.listCourses({
          ...normalizedFilters,
          pageToken: pageParam,
        });
        return {
          courses: res.courses,
          nextPageToken: res.nextPageToken || "",
        };
      },
    });
  };

  return (
    <Link
      href={`/courses?subject=${encodeURIComponent(queryValue)}`}
      onMouseEnter={handleIntent}
      onFocus={handleIntent}
      className="inline-flex items-center px-3 py-1.5 rounded-full text-xs font-medium bg-surface-container-low border border-outline-variant text-on-surface-variant hover:text-primary hover:border-primary/50 hover:bg-surface-container transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
    >
      {label}
    </Link>
  );
}
