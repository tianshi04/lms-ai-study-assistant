"use client";

import React, { useEffect, useState, useSyncExternalStore } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { getRpcClient } from "@/lib/connect_client";
import { CatalogService, type Course } from "@/gen/catalog/v1/catalog_pb";
import { FoundationalCoursePickerModal } from "../components/modals/FoundationalCoursePickerModal";
import { IdentityService } from "@/gen/identity/v1/identity_pb";
import { PartnerService, type Partner } from "@/gen/partner/v1/partner_pb";
import { useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/components/ui/Toast";
import { invalidateCourseCatalogCaches } from "@/lib/query_hooks";
import { Building2, Check, BookOpen, Trash2, Globe, Rocket } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import { Chip } from "@/components/ui/Chip";
import { Input } from "@/components/ui/Input";
import { Textarea } from "@/components/ui/Textarea";
import { Surface } from "@/components/ui/Surface";
import { Switch } from "@/components/ui/Switch";
import { Field } from "@/components/ui/Field";
import { Select } from "@/components/ui/Select";

const emptySubscribe = () => () => {};

export default function NewCoursePage() {
  const router = useRouter();
  const toast = useToast();
  const queryClient = useQueryClient();
  const _isMounted = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false,
  );

  // User details
  const [userName, setUserName] = useState("Giảng viên Cá nhân");
  const [userTitle, setUserTitle] = useState("");
  const [userAvatar, setUserAvatar] = useState(
    "https://api.dicebear.com/7.x/avataaars/svg?seed=instructor",
  );
  const [partners, setPartners] = useState<Partner[]>([]);
  const [loadingOrgs, setLoadingOrgs] = useState(true);

  // Form State
  const [title, setTitle] = useState("");
  const [slug, setSlug] = useState("");
  const [description, setDescription] = useState("");
  const [selectedOrgId, setSelectedOrgId] = useState("partner_community");
  const [subject, setSubject] = useState("Khoa học Máy tính");
  const [level, setLevel] = useState("Sơ cấp");
  const [tags, setTags] = useState<string[]>(["Python", "Machine Learning"]);
  const [tagInput, setTagInput] = useState("");
  const [financialAidEnabled, setFinancialAidEnabled] = useState(true);
  const [foundationalCourses, setFoundationalCourses] = useState<Course[]>([]);
  const [showFoundationalPicker, setShowFoundationalPicker] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const handleAddTag = (e: React.KeyboardEvent | React.MouseEvent) => {
    if ("key" in e && e.key !== "Enter") return;
    e.preventDefault();
    if (tagInput.trim() && !tags.includes(tagInput.trim())) {
      setTags([...tags, tagInput.trim()]);
      setTagInput("");
    }
  };

  useEffect(() => {
    let ignore = false;
    async function loadUserData() {
      try {
        const idClient = getRpcClient(IdentityService);
        const userRes = await idClient.getUserProfile({});
        if (!ignore && userRes.user) {
          if (userRes.user.fullName) setUserName(userRes.user.fullName);
          if (userRes.user.title) setUserTitle(userRes.user.title);
          if (userRes.user.avatarUrl) setUserAvatar(userRes.user.avatarUrl);
        }

        // Fetch partners
        const partnerClient = getRpcClient(PartnerService);
        const partnersRes = await partnerClient.listPartners({});
        if (!ignore) {
          setPartners(partnersRes.partners || []);
          setLoadingOrgs(false);
        }
      } catch (err) {
        console.warn("Using default organization setup:", err);
        if (!ignore) setLoadingOrgs(false);
      }
    }
    loadUserData();
    return () => {
      ignore = true;
    };
  }, []);

  // Auto generate slug from title
  const handleTitleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    setTitle(val);
    const generatedSlug = val
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/đ/g, "d")
      .replace(/[^a-z0-9\s-]/g, "")
      .trim()
      .replace(/\s+/g, "-");
    setSlug(generatedSlug);
  };

  const selectedPartner = partners.find((p) => p.id === selectedOrgId);
  const partnerDisplayName = selectedPartner ? selectedPartner.name : "Coursera Project Network";

  const handleSubmit = async (e?: React.FormEvent | React.MouseEvent) => {
    if (e?.preventDefault) {
      e.preventDefault();
    }
    if (!title.trim()) {
      toast.error("Vui lòng nhập Tiêu đề khóa học.");
      return;
    }
    const computedSlug =
      slug.trim() ||
      title
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/đ/g, "d")
        .replace(/[^a-z0-9\s-]/g, "")
        .trim()
        .replace(/\s+/g, "-");

    if (!computedSlug) {
      toast.error("Vui lòng nhập Slug khóa học.");
      return;
    }

    try {
      setSubmitting(true);
      const catalogClient = getRpcClient(CatalogService);
      const res = await catalogClient.createCourse({
        title: title.trim(),
        slug: computedSlug,
        description: description.trim(),
        partnerName: partnerDisplayName,
        partnerLogoUrl: selectedPartner?.logoUrl || "",
        subject,
        level,
        financialAidEnabled,
        organizationId: selectedOrgId,
        foundationalCourseIds: foundationalCourses.map((fc) => fc.id),
      });

      toast.success("Khởi tạo khóa học mới thành công!");
      await invalidateCourseCatalogCaches(queryClient, res.course?.id);
      if (res.course?.id) {
        router.push(`/studio/courses/${res.course.id}`);
      } else {
        router.push("/studio/courses");
      }
    } catch (err: unknown) {
      console.error("Create course failed:", err);
      const msg = err instanceof Error ? err.message : "Khởi tạo khóa học thất bại.";
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="min-h-screen bg-background py-10 px-4 sm:px-6 lg:px-8 transition-colors">
      <div className="max-w-4xl mx-auto space-y-8">
        {/* Header Breadcrumbs & Title */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-xs text-muted-foreground mb-1">
              <Link href="/studio/courses" className="hover:underline">
                Giao diện Giảng viên
              </Link>
              <span>/</span>
              <span className="font-semibold text-foreground">Soạn khóa học mới</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-foreground tracking-tight text-balance">
              Khởi Tạo Khóa Học Mới
            </h1>
          </div>

          <Link
            href="/studio/courses"
            className="self-start sm:self-auto px-4 py-2 rounded-xl bg-card border border-border text-xs font-semibold text-foreground hover:bg-muted transition-colors"
          >
            ← Quay lại Danh sách
          </Link>
        </div>

        {/* Live Preview Card */}
        <Surface
          variant="low"
          shape="3xl"
          padding="lg"
          className="relative overflow-hidden space-y-4"
        >
          <div className="absolute top-0 right-0 w-64 h-64 bg-primary/10 rounded-full blur-3xl pointer-events-none" />
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center rounded-full bg-primary/10 text-primary border border-primary/20 px-3 py-1 text-xs font-bold uppercase tracking-wider">
              Xem trước thẻ khóa học
            </span>
            <span className="text-xs text-muted-foreground font-mono">Bản nháp</span>
          </div>

          <div className="space-y-2">
            {/* Offered by Partner Badge */}
            <div className="flex items-center gap-2 text-xs text-primary font-semibold">
              <Building2 className="w-4 h-4 text-primary" aria-hidden="true" />
              <span>
                Cung cấp bởi{" "}
                <strong className="text-foreground underline decoration-primary decoration-2">
                  {partnerDisplayName}
                </strong>
              </span>
            </div>

            <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-foreground">
              {title.trim() || "Tiêu đề Khóa học của bạn sẽ hiển thị ở đây…"}
            </h2>
          </div>

          {/* Taught by Instructor */}
          <div className="pt-4 border-t border-border flex items-center gap-3">
            <Image
              src={userAvatar}
              alt={userName}
              width={40}
              height={40}
              unoptimized
              className="w-10 h-10 rounded-full border border-border bg-muted object-cover"
            />
            <div>
              <p className="text-xs text-muted-foreground font-medium">Giảng dạy bởi</p>
              <p className="text-sm font-bold text-foreground">
                {userName}
                {userTitle ? (
                  <span className="text-xs font-normal text-muted-foreground"> ({userTitle})</span>
                ) : null}
              </p>
            </div>
          </div>
        </Surface>

        {/* Main Form */}
        <Surface
          variant="container"
          shape="3xl"
          padding="lg"
          render={<form onSubmit={handleSubmit} noValidate />}
          className="space-y-6"
        >
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* Organization / Partner Scoping Selection */}
            {/* Organization / Partner Scoping Selection */}
            <div className="md:col-span-2 space-y-2">
              <label
                htmlFor="orgSelect"
                className="block text-xs font-bold text-foreground uppercase tracking-wider"
              >
                Partner / Tổ Chức Đại Diện Bảo Chứng <span className="text-destructive">*</span>
              </label>
              {loadingOrgs ? (
                <div className="h-10 bg-muted rounded-xl animate-pulse" />
              ) : (
                <Select
                  value={selectedOrgId}
                  onValueChange={(val) => {
                    if (val) setSelectedOrgId(val as string);
                  }}
                >
                  <Select.Trigger
                    id="orgSelect"
                    aria-label="Partner / Tổ Chức Đại Diện Bảo Chứng"
                    className="w-full"
                  >
                    <Select.Value placeholder="Chọn Partner / Tổ chức">
                      {selectedOrgId === "partner_community" ? (
                        <span className="inline-flex items-center gap-2">
                          <Globe className="w-3.5 h-3.5 shrink-0 text-primary" aria-hidden="true" />
                          <span>
                            Coursera Project Network (Mặc định dành cho Giảng viên cá nhân tự do)
                          </span>
                        </span>
                      ) : (
                        (() => {
                          const p = partners.find((p) => p.id === selectedOrgId);
                          return p ? (
                            <span className="inline-flex items-center gap-2">
                              <Building2
                                className="w-3.5 h-3.5 shrink-0 text-primary"
                                aria-hidden="true"
                              />
                              <span>{`${p.name} (${p.slug})`}</span>
                            </span>
                          ) : (
                            selectedOrgId
                          );
                        })()
                      )}
                    </Select.Value>
                  </Select.Trigger>
                  <Select.Content>
                    <Select.Item value="partner_community">
                      <span className="inline-flex items-center gap-2">
                        <Globe className="w-3.5 h-3.5 shrink-0 text-primary" aria-hidden="true" />
                        <span>
                          Coursera Project Network (Mặc định dành cho Giảng viên cá nhân tự do)
                        </span>
                      </span>
                    </Select.Item>
                    {partners
                      .filter((p) => p.id !== "partner_community")
                      .map((p) => (
                        <Select.Item key={p.id} value={p.id}>
                          <span className="inline-flex items-center gap-2">
                            <Building2
                              className="w-3.5 h-3.5 shrink-0 text-primary"
                              aria-hidden="true"
                            />
                            <span>{`${p.name} (${p.slug})`}</span>
                          </span>
                        </Select.Item>
                      ))}
                  </Select.Content>
                </Select>
              )}
              <p className="text-xs text-muted-foreground">
                100% khóa học bắt buộc phải gắn liền với 1 Partner Organization đại diện bảo chứng.
                Nếu bạn là giảng viên tự do, hệ thống tự động gán dưới tên bảo chứng{" "}
                <strong>Coursera Project Network</strong>.
              </p>
            </div>

            {/* Course Title */}
            <div className="space-y-2 md:col-span-2">
              <label
                htmlFor="courseTitle"
                className="block text-xs font-bold text-foreground uppercase tracking-wider"
              >
                Tên Khóa Học <span className="text-destructive">*</span>
              </label>
              <Input
                id="courseTitle"
                name="title"
                type="text"
                required
                value={title}
                onChange={handleTitleChange}
                placeholder="Ví dụ: Lập trình Python Căn Bản Cho Người Mới Bắt Đầu"
                className="py-3 rounded-xl font-semibold bg-card"
              />
            </div>

            {/* Course Slug */}
            <div className="space-y-2 md:col-span-2">
              <label
                htmlFor="courseSlug"
                className="block text-xs font-bold text-foreground uppercase tracking-wider"
              >
                Đường dẫn tĩnh (Slug) <span className="text-destructive">*</span>
              </label>
              <div className="flex items-center rounded-xl overflow-hidden">
                <span className="px-4 py-2.5 text-xs text-muted-foreground bg-muted border border-r-0 border-input rounded-l-xl font-mono shrink-0">
                  /courses/
                </span>
                <Input
                  id="courseSlug"
                  required
                  value={slug}
                  onChange={(e) => setSlug(e.target.value)}
                  placeholder="lap-trinh-python-can-ban"
                  aria-label="Đường dẫn tĩnh (Slug)"
                  spellCheck={false}
                  className="rounded-l-none font-mono text-sm"
                />
              </div>
            </div>

            {/* Subject */}
            <div className="space-y-2">
              <label
                htmlFor="courseSubject"
                className="block text-xs font-bold text-foreground uppercase tracking-wider"
              >
                Lĩnh Vực Chuyên Môn
              </label>
              <Select
                value={subject}
                onValueChange={(val) => {
                  if (val) setSubject(val as string);
                }}
              >
                <Select.Trigger
                  id="courseSubject"
                  aria-label="Lĩnh Vực Chuyên Môn"
                  className="w-full"
                >
                  <Select.Value placeholder="Chọn lĩnh vực">{subject}</Select.Value>
                </Select.Trigger>
                <Select.Content>
                  <Select.Item value="Khoa học Máy tính">{"Khoa học Máy tính"}</Select.Item>
                  <Select.Item value="Trí tuệ Nhân tạo & AI">{"Trí tuệ Nhân tạo & AI"}</Select.Item>
                  <Select.Item value="Khoa học Dữ liệu">{"Khoa học Dữ liệu"}</Select.Item>
                  <Select.Item value="Kinh doanh & Quản trị">{"Kinh doanh & Quản trị"}</Select.Item>
                  <Select.Item value="Thiết kế & Đồ họa">{"Thiết kế & Đồ họa"}</Select.Item>
                </Select.Content>
              </Select>
            </div>

            {/* Level */}
            <div className="space-y-2">
              <label
                htmlFor="courseLevel"
                className="block text-xs font-bold text-foreground uppercase tracking-wider"
              >
                Trình Độ Yêu Cầu
              </label>
              <Select
                value={level}
                onValueChange={(val) => {
                  if (val) setLevel(val as string);
                }}
              >
                <Select.Trigger id="courseLevel" aria-label="Trình Độ Yêu Cầu" className="w-full">
                  <Select.Value placeholder="Chọn trình độ">
                    {level === "Sơ cấp"
                      ? "Sơ cấp (Beginner)"
                      : level === "Trung cấp"
                        ? "Trung cấp (Intermediate)"
                        : level === "Nâng cao"
                          ? "Nâng cao (Advanced)"
                          : level}
                  </Select.Value>
                </Select.Trigger>
                <Select.Content>
                  <Select.Item value="Sơ cấp">{"Sơ cấp (Beginner)"}</Select.Item>
                  <Select.Item value="Trung cấp">{"Trung cấp (Intermediate)"}</Select.Item>
                  <Select.Item value="Nâng cao">{"Nâng cao (Advanced)"}</Select.Item>
                </Select.Content>
              </Select>
            </div>

            {/* Course Skills & Tag Inputs */}
            <div className="space-y-2 md:col-span-2">
              <label
                htmlFor="courseTagInput"
                className="block text-xs font-bold text-foreground uppercase tracking-wider"
              >
                Kỹ Năng & Thẻ Khóa Học (Skills & Tags)
              </label>
              <div className="flex gap-2">
                <Input
                  id="courseTagInput"
                  type="text"
                  value={tagInput}
                  onChange={(e) => setTagInput(e.target.value)}
                  onKeyDown={handleAddTag}
                  placeholder="Nhập kỹ năng/thẻ (ví dụ: Python, React, Data Science) rồi nhấn Enter…"
                  className="flex-1 font-medium bg-card"
                />
                <Button
                  type="button"
                  variant="outlined"
                  onClick={handleAddTag}
                  className="whitespace-nowrap shrink-0"
                >
                  Thêm thẻ
                </Button>
              </div>
              <div className="flex flex-wrap gap-2 pt-2">
                {tags.map((tag) => (
                  <Chip
                    key={tag}
                    variant="input"
                    onRemove={() => setTags(tags.filter((t) => t !== tag))}
                  >
                    {tag}
                  </Chip>
                ))}
              </div>
            </div>

            {/* Description */}
            <div className="space-y-2 md:col-span-2">
              <label
                htmlFor="courseDescription"
                className="block text-xs font-bold text-foreground uppercase tracking-wider"
              >
                Mô Tả Tổng Quan Khóa Học
              </label>
              <Textarea
                id="courseDescription"
                rows={4}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Tóm tắt những kiến thức trọng tâm, mục tiêu đạt được sau khóa học…"
                className="p-3 rounded-xl bg-card"
              />
            </div>

            {/* Foundational Course Picker */}
            <div className="space-y-2 md:col-span-2">
              <div className="flex items-center justify-between">
                <span className="block text-xs font-bold text-foreground uppercase tracking-wider">
                  Khóa Học Nền Tảng Khuyến Nghị (Tùy chọn)
                </span>
                {foundationalCourses.length > 0 && (
                  <Button
                    type="button"
                    variant="tonal"
                    size="sm"
                    onClick={() => setShowFoundationalPicker(true)}
                    className="gap-1.5 text-xs h-7"
                  >
                    <BookOpen className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Quản lý ({foundationalCourses.length})</span>
                  </Button>
                )}
              </div>
              {foundationalCourses.length > 0 ? (
                <div className="space-y-2">
                  {foundationalCourses.map((fc) => (
                    <Surface
                      key={fc.id}
                      variant="container"
                      className="p-3 rounded-2xl border border-border flex items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        <div className="w-9 h-9 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
                          <BookOpen className="w-4 h-4" aria-hidden="true" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-semibold text-foreground truncate">
                            {fc.title}
                          </p>
                          <p className="text-xs text-muted-foreground truncate">{fc.partnerName}</p>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <IconButton
                          type="button"
                          variant="standard"
                          size="sm"
                          aria-label={`Gỡ bỏ môn ${fc.title}`}
                          onClick={() =>
                            setFoundationalCourses((prev) => prev.filter((c) => c.id !== fc.id))
                          }
                          className="text-destructive hover:bg-destructive/10"
                        >
                          <Trash2 className="w-4 h-4" aria-hidden="true" />
                        </IconButton>
                      </div>
                    </Surface>
                  ))}
                </div>
              ) : (
                <div className="rounded-2xl border border-dashed border-border/80 p-5 text-center bg-card/50">
                  <p className="text-xs text-muted-foreground mb-3">
                    Chưa thiết lập môn nền tảng (Học viên có thể học ngay mà không cần hoàn thành
                    môn tiên quyết)
                  </p>
                  <Button
                    type="button"
                    variant="tonal"
                    size="sm"
                    onClick={() => setShowFoundationalPicker(true)}
                    className="gap-2 text-xs font-semibold"
                  >
                    <BookOpen className="w-4 h-4" aria-hidden="true" />
                    <span>＋ Chọn môn học nền tảng</span>
                  </Button>
                </div>
              )}
            </div>

            {/* Financial Aid Switch */}
            <div className="md:col-span-2 p-4 rounded-2xl bg-card border border-border">
              <Field.Root className="space-y-1">
                <div className="flex items-center justify-between gap-4">
                  <div className="space-y-0.5 min-w-0 flex-1">
                    <Field.Label
                      htmlFor="financialAidEnabled"
                      className="mb-0 text-sm font-medium text-on-surface cursor-pointer select-none"
                    >
                      Cho phép Học viên Nộp Đơn Hỗ Trợ Tài Chính (Financial Aid)
                    </Field.Label>
                    <Field.Description className="text-xs text-on-surface-variant leading-normal mt-0.5">
                      Học viên có hoàn cảnh khó khăn có thể viết bài luận xin cấp học bổng theo học
                      khóa học này.
                    </Field.Description>
                  </div>
                  <Switch
                    id="financialAidEnabled"
                    checked={financialAidEnabled}
                    onCheckedChange={(checked) => setFinancialAidEnabled(Boolean(checked))}
                    checkedIcon={<Check className="w-4 h-4 stroke-[2.5]" aria-hidden="true" />}
                  />
                </div>
              </Field.Root>
            </div>
          </div>

          {/* Submit Actions */}
          <div className="pt-4 border-t border-border flex items-center justify-end gap-3">
            <Link
              href="/studio/courses"
              className="px-5 py-2.5 rounded-xl bg-muted text-xs font-bold text-foreground hover:bg-muted/80 transition-colors"
            >
              Hủy bỏ
            </Link>
            <Button
              type="submit"
              variant="filled"
              disabled={submitting}
              className="px-6 py-2.5 rounded-xl text-xs font-bold gap-1.5"
            >
              <Rocket className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>Bắt Đầu Tạo Khóa Học</span>
            </Button>
          </div>
        </Surface>
      </div>

      <FoundationalCoursePickerModal
        open={showFoundationalPicker}
        onOpenChange={setShowFoundationalPicker}
        selectedCourses={foundationalCourses}
        onSave={(courses) => setFoundationalCourses(courses)}
      />
    </main>
  );
}
