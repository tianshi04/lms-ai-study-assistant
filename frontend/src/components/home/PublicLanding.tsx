import { Suspense } from "react";
import Link from "next/link";
import { ArrowRight, GraduationCap, Building2 } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { CourseGridSkeleton } from "@/components/course/CourseGridSkeleton";
import { HeroCourseSearchForm } from "@/components/home/HeroCourseSearchForm";
import { SubjectChipsBar } from "@/components/home/SubjectChipsBar";
import { LearningWorkspacePreview } from "@/components/home/LearningWorkspacePreview";
import { FeaturedCoursesSection } from "@/components/home/FeaturedCoursesSection";
import { EnrollmentComparisonSection } from "@/components/home/EnrollmentComparisonSection";

export function PublicLanding() {
  return (
    <main className="flex-1 w-full bg-surface text-on-surface">
      {/* 1. Focused Hero: Value prop + working search + direct CTAs + live subject chips */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-10 pb-10 sm:pt-14 sm:pb-12">
        <div className="max-w-3xl space-y-5">
          <h1 className="text-[clamp(2rem,1.4rem+2.2vw,3.25rem)] font-extrabold tracking-[-0.025em] text-on-surface leading-[1.12] text-balance">
            Học trực tuyến có lộ trình, thực hành rõ ràng và chứng chỉ xác minh
          </h1>

          <p className="text-base sm:text-lg text-on-surface-variant max-w-[62ch] leading-[1.65] text-pretty">
            Theo học từng tuần qua video kèm phụ đề tương tác, bài đọc, bài tập chấm điểm và trợ lý
            AI giải đáp theo bài giảng. Bạn có thể học thử miễn phí trước khi đăng ký nhận chứng
            chỉ.
          </p>

          <HeroCourseSearchForm />

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <Button
              variant="tonal"
              size="md"
              render={<Link href="/courses" />}
              trailingIcon={<ArrowRight className="w-4 h-4" aria-hidden="true" />}
              className="min-h-11 h-auto py-2.5 px-5"
            >
              Xem danh mục khóa học
            </Button>

            <Button
              variant="outlined"
              size="md"
              render={<Link href="/auth/register" />}
              className="min-h-11 h-auto py-2.5 px-5"
            >
              Tạo tài khoản miễn phí
            </Button>

            <Button
              variant="text"
              size="md"
              render={<Link href="/verify" />}
              className="min-h-11 h-auto py-2.5 px-4"
            >
              Tra cứu chứng chỉ
            </Button>
          </div>

          {/* Live Subject Filter Chips from CatalogService (omitted cleanly when empty) */}
          <Suspense fallback={null}>
            <SubjectChipsBar />
          </Suspense>
        </div>
      </section>

      {/* 2. Product-Led Interactive Showcase (4 real platform views) */}
      <section
        aria-label="Xem trước không gian học tập"
        className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pb-14 sm:pb-18"
      >
        <LearningWorkspacePreview />
      </section>

      {/* 3. Live Featured Courses from Catalog */}
      <Suspense
        fallback={
          <section className="border-t border-outline-variant">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14">
              <CourseGridSkeleton />
            </div>
          </section>
        }
      >
        <FeaturedCoursesSection />
      </Suspense>

      {/* 4. Enrollment Modes Comparison Table (Audit vs Paid vs Financial Aid vs Enterprise) */}
      <EnrollmentComparisonSection />

      {/* 5. For Instructors & Partner Organizations + Quiet Closing CTA */}
      <section aria-labelledby="ecosystem-heading" className="border-t border-outline-variant">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14 sm:py-16 space-y-12">
          <h2 id="ecosystem-heading" className="sr-only">
            Dành cho giảng viên và đối tác đào tạo
          </h2>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-8 lg:gap-12">
            <div className="space-y-3">
              <div className="inline-flex items-center gap-2 text-sm font-semibold text-primary">
                <GraduationCap className="w-4 h-4" aria-hidden="true" />
                <span>Dành cho Giảng viên</span>
              </div>
              <h3 className="text-xl font-bold text-on-surface">
                Xây dựng khóa học và giảng dạy trực tuyến
              </h3>
              <p className="text-sm text-on-surface-variant leading-relaxed max-w-[54ch]">
                Tạo cấu trúc tuần học, tải video kèm phụ đề, thiết lập ngân hàng câu hỏi, bộ tiêu
                chí chấm bài (Rubric) và theo dõi tiến độ lớp học trong không gian làm việc riêng.
              </p>
              <div className="pt-1">
                <Link
                  href="/become-an-instructor"
                  className="inline-flex items-center gap-1.5 text-sm font-semibold text-primary hover:underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 rounded-sm"
                >
                  <span>Đăng ký trở thành Giảng viên</span>
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </Link>
              </div>
            </div>

            <div className="space-y-3">
              <div className="inline-flex items-center gap-2 text-sm font-semibold text-primary">
                <Building2 className="w-4 h-4" aria-hidden="true" />
                <span>Dành cho Đối tác &amp; Tổ chức</span>
              </div>
              <h3 className="text-xl font-bold text-on-surface">
                Phát hành chương trình và quản lý suất học
              </h3>
              <p className="text-sm text-on-surface-variant leading-relaxed max-w-[54ch]">
                Trường đại học, viện nghiên cứu và doanh nghiệp có thể phát hành khóa học mang
                thương hiệu đối tác, cấp phát suất học cho thành viên và ký số chứng chỉ OpenBadges.
              </p>
              <div className="pt-1">
                <Link
                  href="/partners"
                  className="inline-flex items-center gap-1.5 text-sm font-semibold text-primary hover:underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 rounded-sm"
                >
                  <span>Xem danh sách đối tác đào tạo</span>
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </Link>
              </div>
            </div>
          </div>

          <div className="pt-10 border-t border-outline-variant flex flex-col sm:flex-row sm:items-center justify-between gap-6">
            <div className="space-y-1">
              <p className="text-lg font-bold text-on-surface">
                Bắt đầu từ một khóa học phù hợp với mục tiêu của bạn
              </p>
              <p className="text-sm text-on-surface-variant">
                Bạn có thể xem đề cương công khai ngay mà chưa cần đăng nhập.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3 shrink-0">
              <Button
                variant="filled"
                size="md"
                render={<Link href="/courses" />}
                trailingIcon={<ArrowRight className="w-4 h-4" aria-hidden="true" />}
                className="min-h-11 h-auto py-2.5 px-6"
              >
                Khám phá khóa học
              </Button>
              <Button
                variant="outlined"
                size="md"
                render={<Link href="/verify" />}
                className="min-h-11 h-auto py-2.5 px-5"
              >
                Tra cứu chứng chỉ
              </Button>
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}
