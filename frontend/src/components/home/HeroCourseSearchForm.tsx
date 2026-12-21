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
            startAdornment={<Search className="size-4" aria-hidden="true" />}
            className="h-11"
          />
        </div>
        <Button type="submit" variant="filled" size="md" className="h-11 px-5 shrink-0">
          Tìm khóa học
        </Button>
      </form>
    </search>
  );
}
