"use client";

import React, { Suspense, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { getRpcClient } from "@/lib/connect_client";
import { CatalogService, type Category } from "@/gen/catalog/v1/catalog_pb";
import { IdentityService } from "@/gen/identity/v1/identity_pb";
import { useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/components/providers/AuthProvider";
import { useToast } from "@/components/ui/Toast";
import {
  invalidateCourseCatalogCaches,
  useCategoriesQuery,
  useMyOrganizationsQuery,
  usePartnersQuery,
} from "@/lib/query_hooks";
import { AlertTriangle, ArrowLeft, Building2, Check, Globe, Rocket } from "lucide-react";
import { Avatar } from "@/components/ui/Avatar";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { Input } from "@/components/ui/Input";
import { Textarea } from "@/components/ui/Textarea";
import { Switch } from "@/components/ui/Switch";
import { Field } from "@/components/ui/Field";
import { Select } from "@/components/ui/Select";
import { PartnerLogo } from "@/components/course/PartnerLogo";
import { Progress } from "@/components/ui/Progress";
import { parsePageActionPayload, usePageAction } from "@/lib/ai_page_actions";
import { canCreateCourseInOrg } from "@/lib/org_permissions";

const LEVEL_ALIAS_TERMS: Record<string, string[]> = {
  beginner: ["sơ cấp", "cơ bản", "nhập môn", "người mới", "beginner"],
  intermediate: ["trung cấp", "trung bình", "intermediate"],
  advanced: ["nâng cao", "chuyên sâu", "advanced"],
};

const SUBJECT_ALIAS_TERMS: Record<string, string[]> = {
  "computer-science": ["khoa học máy tính", "lập trình", "computer science"],
  "data-science": ["khoa học dữ liệu", "phân tích dữ liệu", "data science"],
  ai: ["trí tuệ nhân tạo", "machine learning", "deep learning", "artificial intelligence", "ai"],
  business: ["kinh doanh", "quản trị", "kinh tế", "business"],
  "information-technology": ["công nghệ thông tin", "information technology"],
};

function resolveCategoryByInput(
  categories: Category[],
  rawInput: string,
  aliases: Record<string, string[]>,
): Category | undefined {
  const lower = rawInput.trim().toLowerCase();
  if (!lower) return undefined;
  const direct = categories.find(
    (c) =>
      c.id.toLowerCase() === lower ||
      c.slug.toLowerCase() === lower ||
      c.name.toLowerCase() === lower ||
      c.name.toLowerCase().includes(lower),
  );
  if (direct) return direct;
  for (const [canonicalSlug, terms] of Object.entries(aliases)) {
    if (terms.some((term) => lower.includes(term))) {
      const matched = categories.find(
        (c) =>
          c.slug.toLowerCase() === canonicalSlug || c.slug.toLowerCase().includes(canonicalSlug),
      );
      if (matched) return matched;
    }
  }
  return undefined;
}

function NewCourseContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const requestedOrgParam = (searchParams.get("org") || "").trim();
  const toast = useToast();
  const queryClient = useQueryClient();
  const { isAuthenticated, isSuperAdmin, isInstructorOrAdmin } = useAuth();
  const canCreateCommunityCourse = isInstructorOrAdmin;

  // User details
  const [userName, setUserName] = useState("Giảng viên cá nhân");
  const [userTitle, setUserTitle] = useState("");
  const [userAvatar, setUserAvatar] = useState<string | undefined>(undefined);

  // Chỉ lấy các tổ chức mà giảng viên đang là thành viên có quyền tạo khóa học (OWNER / INSTRUCTOR);
  // Super Admin được quyền chọn toàn bộ đối tác trên hệ thống.
  const { data: myOrgs = [], isLoading: loadingMyOrgs } = useMyOrganizationsQuery({
    enabled: isAuthenticated && !isSuperAdmin,
  });
  const { data: allPartners = [], isLoading: loadingAllPartners } = usePartnersQuery({
    enabled: isAuthenticated && isSuperAdmin,
    staleTime: 60_000,
  });
  const loadingOrgs = isSuperAdmin ? loadingAllPartners : loadingMyOrgs;

  const eligibleOrganizations = useMemo(() => {
    if (isSuperAdmin) {
      return allPartners
        .filter((p) => p.id !== "partner_community")
        .map((p) => ({
          id: p.id,
          name: p.name,
          slug: p.slug,
          logoUrl: p.logoUrl || "",
        }));
    }
    return myOrgs
      .filter((o) => canCreateCourseInOrg(o))
      .map((o) => ({
        id: o.id,
        name: o.name,
        slug: o.slug,
        logoUrl: o.avatarUrl || "",
      }));
  }, [isSuperAdmin, allPartners, myOrgs]);

  const { data: subjectCategories = [], isLoading: loadingSubjects } =
    useCategoriesQuery("SUBJECT");
  const { data: levelCategories = [], isLoading: loadingLevels } = useCategoriesQuery("LEVEL");

  // Form State
  const [title, setTitle] = useState("");
  const [slug, setSlug] = useState("");
  const [description, setDescription] = useState("");
  const [selectedOrgId, setSelectedOrgId] = useState("");
  const [selectedSubjectId, setSelectedSubjectId] = useState("");
  const [selectedLevelId, setSelectedLevelId] = useState("");
  const [tags, setTags] = useState<string[]>(["Python", "Machine Learning"]);
  const [tagInput, setTagInput] = useState("");
  const [financialAidEnabled, setFinancialAidEnabled] = useState(true);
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
      } catch (err) {
        console.warn("Using default instructor profile:", err);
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

  const effectiveOrgId = useMemo(() => {
    if (selectedOrgId) {
      if (selectedOrgId === "partner_community" && canCreateCommunityCourse) {
        return selectedOrgId;
      }
      if (eligibleOrganizations.some((p) => p.id === selectedOrgId)) {
        return selectedOrgId;
      }
    }
    if (requestedOrgParam) {
      const matched = eligibleOrganizations.find(
        (p) => p.id === requestedOrgParam || p.slug === requestedOrgParam,
      );
      if (matched) return matched.id;
    }
    if (!canCreateCommunityCourse && eligibleOrganizations.length > 0) {
      return eligibleOrganizations[0].id;
    }
    return canCreateCommunityCourse ? "partner_community" : "";
  }, [selectedOrgId, requestedOrgParam, canCreateCommunityCourse, eligibleOrganizations]);

  const selectedPartner = eligibleOrganizations.find((p) => p.id === effectiveOrgId);
  const partnerDisplayName = selectedPartner
    ? selectedPartner.name
    : canCreateCommunityCourse
      ? "LMS AI Platform"
      : "Chưa có tổ chức bảo chứng";

  const effectiveSubjectId = useMemo(() => {
    if (selectedSubjectId && subjectCategories.some((c) => c.id === selectedSubjectId)) {
      return selectedSubjectId;
    }
    return (
      subjectCategories.find((c) => c.slug === "computer-science" || c.id === "cat-subj-cs")?.id ??
      subjectCategories[0]?.id ??
      ""
    );
  }, [selectedSubjectId, subjectCategories]);

  const effectiveLevelId = useMemo(() => {
    if (selectedLevelId && levelCategories.some((c) => c.id === selectedLevelId)) {
      return selectedLevelId;
    }
    return (
      levelCategories.find((c) => c.slug === "beginner" || c.id === "cat-lvl-beg")?.id ??
      levelCategories[0]?.id ??
      ""
    );
  }, [selectedLevelId, levelCategories]);

  const selectedSubjectCategory = subjectCategories.find((c) => c.id === effectiveSubjectId);
  const selectedLevelCategory = levelCategories.find((c) => c.id === effectiveLevelId);

  usePageAction({
    id: "fill-new-course-form",
    label: "Điền nháp thông tin khóa học mới vào biểu mẫu",
    policy: "confirm",
    risk: "write",
    paramsHint:
      "fields: [{ key: 'title', label: 'Tiêu đề' }, { key: 'description', label: 'Mô tả' }, { key: 'subject', label: 'Chủ đề' }, { key: 'level', label: 'Cấp độ' }]",
    run: (value) => {
      const parsed = parsePageActionPayload(value);
      const nextTitle = (parsed.fields.title ?? "").trim();
      const nextDesc = (parsed.fields.description ?? "").trim();
      const nextSubject = (parsed.fields.subject ?? "").trim();
      const nextLevel = (parsed.fields.level ?? "").trim();
      if (nextTitle) {
        setTitle(nextTitle);
        setSlug(
          nextTitle
            .toLowerCase()
            .normalize("NFD")
            .replace(/[\u0300-\u036f]/g, "")
            .replace(/đ/g, "d")
            .replace(/[^a-z0-9\s-]/g, "")
            .trim()
            .replace(/\s+/g, "-"),
        );
      }
      if (nextDesc) setDescription(nextDesc);
      if (nextSubject) {
        const matchedSubject = resolveCategoryByInput(
          subjectCategories,
          nextSubject,
          SUBJECT_ALIAS_TERMS,
        );
        if (matchedSubject) setSelectedSubjectId(matchedSubject.id);
      }
      if (nextLevel) {
        const matchedLevel = resolveCategoryByInput(levelCategories, nextLevel, LEVEL_ALIAS_TERMS);
        if (matchedLevel) setSelectedLevelId(matchedLevel.id);
      }
      return "Đã điền nháp thông tin khóa học vào biểu mẫu. Hãy rà lại và bấm Tạo khóa học khi sẵn sàng.";
    },
  });

  const handleSubmit = async (e?: React.FormEvent | React.MouseEvent) => {
    if (e?.preventDefault) {
      e.preventDefault();
    }
    if (loadingOrgs || loadingSubjects || loadingLevels) {
      return;
    }
    if (!title.trim()) {
      toast.error("Vui lòng nhập tên khóa học.");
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
      toast.error("Vui lòng nhập đường dẫn khóa học.");
      return;
    }

    if (!effectiveOrgId) {
      toast.error("Tài khoản chưa có tổ chức đối tác hoặc quyền giảng viên để tạo khóa học.");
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
        subject: effectiveSubjectId,
        level: effectiveLevelId,
        financialAidEnabled,
        organizationId: effectiveOrgId,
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
    <main className="min-h-dvh bg-background py-8 px-4 sm:px-6 lg:px-8 transition-colors">
      <div className="max-w-4xl mx-auto space-y-5">
        {/* Header Breadcrumbs & Title */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <Link
                href="/studio/courses"
                className="hover:text-foreground transition-colors rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                Khóa học giảng dạy
              </Link>
              <span aria-hidden="true">/</span>
              <span className="font-medium text-foreground">Tạo khóa học mới</span>
            </div>
            <h1 className="text-xl sm:text-2xl font-bold text-foreground tracking-tight text-balance">
              Khởi tạo khóa học mới
            </h1>
          </div>

          <Button
            variant="outlined"
            size="sm"
            render={<Link href="/studio/courses" />}
            className="self-start sm:self-auto gap-1.5"
          >
            <ArrowLeft className="size-3.5" aria-hidden="true" />
            <span>Quay lại danh sách</span>
          </Button>
        </div>

        {/* Live Preview Card */}
        <section className="rounded-2xl bg-card border border-border/80 p-5 space-y-3.5">
          <div className="flex items-center justify-between gap-2">
            <PartnerLogo partnerName={partnerDisplayName} logoUrl={selectedPartner?.logoUrl} />
            <div className="flex items-center gap-2 shrink-0">
              <span className="text-xs text-muted-foreground">Xem trước</span>
              <Badge variant="muted" size="sm">
                Bản nháp
              </Badge>
            </div>
          </div>

          <h2 className="text-lg sm:text-xl font-bold tracking-tight text-foreground">
            {title.trim() || "Tên khóa học của bạn sẽ hiển thị tại đây…"}
          </h2>

          <div className="pt-3 border-t border-border/70 flex items-center gap-2.5">
            <Avatar name={userName} src={userAvatar} size="sm" />
            <div className="min-w-0">
              <p className="text-xs text-muted-foreground">
                Giảng dạy bởi <strong className="font-semibold text-foreground">{userName}</strong>
                {userTitle ? ` · ${userTitle}` : ""}
              </p>
            </div>
          </div>
        </section>

        {/* Main Form */}
        <form
          onSubmit={handleSubmit}
          noValidate
          className="rounded-2xl bg-card border border-border/80 p-5 sm:p-6 space-y-5"
        >
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {/* Organization / Partner Scoping Selection */}
            <div className="md:col-span-2 space-y-1.5">
              <label htmlFor="orgSelect" className="block text-xs font-semibold text-foreground">
                Tổ chức / đối tác bảo chứng <span className="text-destructive">*</span>
              </label>
              {loadingOrgs ? (
                <div className="h-10 bg-muted rounded-xl animate-pulse" />
              ) : !canCreateCommunityCourse && eligibleOrganizations.length === 0 ? (
                <div
                  role="alert"
                  className="p-3.5 rounded-xl bg-warning/10 border border-warning/30 text-warning-text text-xs flex items-start gap-2.5"
                >
                  <AlertTriangle className="size-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <p className="leading-relaxed">
                    Tài khoản của bạn hiện chưa có quyền Giảng viên hệ thống và chưa giữ vai trò Chủ
                    sở hữu hoặc Giảng viên tại bất kỳ tổ chức đối tác nào để khởi tạo khóa học mới.
                  </p>
                </div>
              ) : (
                <Select
                  value={effectiveOrgId}
                  onValueChange={(val) => {
                    if (val) setSelectedOrgId(val as string);
                  }}
                >
                  <Select.Trigger
                    id="orgSelect"
                    aria-label="Tổ chức hoặc đối tác bảo chứng"
                    className="w-full"
                  >
                    <Select.Value placeholder="Chọn tổ chức hoặc đối tác">
                      {effectiveOrgId === "partner_community" ? (
                        <span className="inline-flex items-center gap-2">
                          <Globe className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
                          <span>LMS AI Platform (mặc định cho giảng viên tự do)</span>
                        </span>
                      ) : (
                        (() => {
                          const p = eligibleOrganizations.find(
                            (item) => item.id === effectiveOrgId,
                          );
                          return p ? (
                            <span className="inline-flex items-center gap-2">
                              <Building2
                                className="size-3.5 shrink-0 text-primary"
                                aria-hidden="true"
                              />
                              <span>{`${p.name} (${p.slug})`}</span>
                            </span>
                          ) : (
                            effectiveOrgId || "Chọn tổ chức hoặc đối tác"
                          );
                        })()
                      )}
                    </Select.Value>
                  </Select.Trigger>
                  <Select.Content>
                    {canCreateCommunityCourse && (
                      <Select.Item value="partner_community">
                        <span className="inline-flex items-center gap-2">
                          <Globe className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
                          <span>LMS AI Platform (mặc định cho giảng viên tự do)</span>
                        </span>
                      </Select.Item>
                    )}
                    {eligibleOrganizations.map((p) => (
                      <Select.Item key={p.id} value={p.id}>
                        <span className="inline-flex items-center gap-2">
                          <Building2
                            className="size-3.5 shrink-0 text-primary"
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
                {canCreateCommunityCourse ? (
                  <>
                    Mọi khóa học cần gắn với một tổ chức bảo chứng. Giảng viên tự do mặc định dùng{" "}
                    <strong className="font-medium text-foreground">LMS AI Platform</strong>.
                  </>
                ) : (
                  <>
                    Khóa học tạo mới sẽ thuộc tổ chức đối tác nơi bạn giữ vai trò{" "}
                    <strong className="font-medium text-foreground">Giảng viên</strong> hoặc{" "}
                    <strong className="font-medium text-foreground">Chủ sở hữu</strong>.
                  </>
                )}
              </p>
            </div>

            {/* Course Title */}
            <div className="space-y-1.5 md:col-span-2">
              <label htmlFor="courseTitle" className="block text-xs font-semibold text-foreground">
                Tên khóa học <span className="text-destructive">*</span>
              </label>
              <Input
                id="courseTitle"
                name="title"
                type="text"
                required
                value={title}
                onChange={handleTitleChange}
                placeholder="Ví dụ: Lập trình Python căn bản cho người mới bắt đầu"
              />
            </div>

            {/* Course Slug */}
            <div className="space-y-1.5 md:col-span-2">
              <label htmlFor="courseSlug" className="block text-xs font-semibold text-foreground">
                Đường dẫn tĩnh <span className="text-destructive">*</span>
              </label>
              <div className="flex items-center">
                <span className="px-3.5 py-2.5 text-xs text-muted-foreground bg-muted border border-r-0 border-input rounded-l-xl font-mono shrink-0">
                  /courses/
                </span>
                <Input
                  id="courseSlug"
                  required
                  value={slug}
                  onChange={(e) => setSlug(e.target.value)}
                  placeholder="lap-trinh-python-can-ban"
                  aria-label="Đường dẫn tĩnh"
                  spellCheck={false}
                  className="rounded-l-none"
                />
              </div>
            </div>

            {/* Subject */}
            <div className="space-y-1.5">
              <label
                htmlFor="courseSubject"
                className="block text-xs font-semibold text-foreground"
              >
                Lĩnh vực chuyên môn
              </label>
              {loadingSubjects ? (
                <div className="h-10 bg-muted rounded-xl animate-pulse" />
              ) : (
                <Select
                  value={effectiveSubjectId}
                  onValueChange={(val) => {
                    if (val) setSelectedSubjectId(val as string);
                  }}
                >
                  <Select.Trigger
                    id="courseSubject"
                    aria-label="Lĩnh vực chuyên môn"
                    className="w-full"
                  >
                    <Select.Value placeholder="Chọn lĩnh vực">
                      {selectedSubjectCategory?.name || "Chọn lĩnh vực"}
                    </Select.Value>
                  </Select.Trigger>
                  <Select.Content>
                    {subjectCategories.map((cat) => (
                      <Select.Item key={cat.id} value={cat.id}>
                        {cat.name}
                      </Select.Item>
                    ))}
                  </Select.Content>
                </Select>
              )}
            </div>

            {/* Level */}
            <div className="space-y-1.5">
              <label htmlFor="courseLevel" className="block text-xs font-semibold text-foreground">
                Trình độ yêu cầu
              </label>
              {loadingLevels ? (
                <div className="h-10 bg-muted rounded-xl animate-pulse" />
              ) : (
                <Select
                  value={effectiveLevelId}
                  onValueChange={(val) => {
                    if (val) setSelectedLevelId(val as string);
                  }}
                >
                  <Select.Trigger id="courseLevel" aria-label="Trình độ yêu cầu" className="w-full">
                    <Select.Value placeholder="Chọn trình độ">
                      {selectedLevelCategory?.name || "Chọn trình độ"}
                    </Select.Value>
                  </Select.Trigger>
                  <Select.Content>
                    {levelCategories.map((cat) => (
                      <Select.Item key={cat.id} value={cat.id}>
                        {cat.name}
                      </Select.Item>
                    ))}
                  </Select.Content>
                </Select>
              )}
            </div>

            {/* Course Skills & Tag Inputs */}
            <div className="space-y-1.5 md:col-span-2">
              <label
                htmlFor="courseTagInput"
                className="block text-xs font-semibold text-foreground"
              >
                Kỹ năng &amp; thẻ từ khóa
              </label>
              <div className="flex gap-2">
                <Input
                  id="courseTagInput"
                  type="text"
                  value={tagInput}
                  onChange={(e) => setTagInput(e.target.value)}
                  onKeyDown={handleAddTag}
                  placeholder="Nhập kỹ năng hoặc từ khóa rồi nhấn Enter…"
                  className="flex-1"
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
              {tags.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1.5">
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
              )}
            </div>

            {/* Description */}
            <div className="space-y-1.5 md:col-span-2">
              <label
                htmlFor="courseDescription"
                className="block text-xs font-semibold text-foreground"
              >
                Mô tả tổng quan khóa học
              </label>
              <Textarea
                id="courseDescription"
                rows={4}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Tóm tắt kiến thức trọng tâm và mục tiêu đạt được sau khóa học…"
              />
            </div>

            {/* Financial Aid Switch */}
            <div className="md:col-span-2 pt-4 border-t border-border/70">
              <Field.Root className="space-y-1">
                <div className="flex items-center justify-between gap-4">
                  <div className="space-y-0.5 min-w-0 flex-1">
                    <Field.Label
                      htmlFor="financialAidEnabled"
                      className="mb-0 text-sm font-medium text-foreground cursor-pointer select-none"
                    >
                      Cho phép học viên nộp đơn hỗ trợ tài chính
                    </Field.Label>
                    <Field.Description className="text-xs text-muted-foreground leading-normal mt-0.5">
                      Học viên có hoàn cảnh khó khăn có thể viết bài luận xin cấp học bổng theo học
                      khóa học này.
                    </Field.Description>
                  </div>
                  <Switch
                    id="financialAidEnabled"
                    checked={financialAidEnabled}
                    onCheckedChange={(checked) => setFinancialAidEnabled(Boolean(checked))}
                    checkedIcon={<Check className="size-4 stroke-[2.5]" aria-hidden="true" />}
                  />
                </div>
              </Field.Root>
            </div>
          </div>

          {/* Submit Actions */}
          <div className="pt-4 border-t border-border/70 flex items-center justify-end gap-2.5">
            <Button variant="outlined" size="sm" render={<Link href="/studio/courses" />}>
              Hủy bỏ
            </Button>
            <Button
              type="submit"
              variant="filled"
              size="sm"
              disabled={
                submitting || loadingOrgs || loadingSubjects || loadingLevels || !effectiveOrgId
              }
              className="gap-1.5"
            >
              <Rocket className="size-3.5 shrink-0" aria-hidden="true" />
              <span>{submitting ? "Đang khởi tạo…" : "Tạo khóa học"}</span>
            </Button>
          </div>
        </form>
      </div>
    </main>
  );
}

export default function NewCoursePage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-dvh bg-background flex items-center justify-center">
          <Progress.Circular size="md" />
        </div>
      }
    >
      <NewCourseContent />
    </Suspense>
  );
}
