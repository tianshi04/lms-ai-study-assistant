"use client";

import { Search } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";

export function HeroCourseSearchForm() {
  return (
    <search aria-label="Tìm kiếm khóa học">
      <form
        action="/courses"
        method="GET"
        className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 max-w-xl pt-1"
      >
        <div className="flex-1">
          <Input
            type="search"
            name="q"
            aria-label="Từ khóa tìm kiếm khóa học"
            placeholder="Tìm chủ đề muốn học (Python, dữ liệu, AI…)"
            startAdornment={<Search className="w-4 h-4" aria-hidden="true" />}
            className="min-h-12"
          />
        </div>
        <Button
          type="submit"
          variant="filled"
          size="md"
          className="min-h-12 h-auto py-3 px-6 shrink-0"
        >
          Tìm khóa học
        </Button>
      </form>
    </search>
  );
}
