import Link from "next/link";
import { ArrowRight, Check, Minus } from "lucide-react";

interface ComparisonRow {
  feature: string;
  audit: string | boolean;
  paid: string | boolean;
  aid: string | boolean;
  enterprise: string | boolean;
}

const COMPARISON_ROWS: ComparisonRow[] = [
  {
    feature: "Xem toàn bộ video bài giảng, phụ đề & bài đọc",
    audit: true,
    paid: true,
    aid: true,
    enterprise: true,
  },
  {
    feature: "Lưu ghi chú cá nhân & thảo luận diễn đàn",
    audit: true,
    paid: true,
    aid: true,
    enterprise: true,
  },
  {
    feature: "Làm bài kiểm tra & bài thực hành tính điểm",
    audit: false,
    paid: true,
    aid: "Sau khi duyệt",
    enterprise: "Theo phạm vi gói",
  },
  {
    feature: "Nộp bài tự luận & nhận chấm điểm theo Rubric",
    audit: false,
    paid: true,
    aid: true,
    enterprise: true,
  },
  {
    feature: "Chứng chỉ xác minh OpenBadges 2.0 & xuất PDF",
    audit: false,
    paid: true,
    aid: true,
    enterprise: true,
  },
];

function AccessCell({ value }: { value: string | boolean }) {
  if (value === true) {
    return (
      <span className="inline-flex items-center gap-1.5 text-success font-medium">
        <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
        <span>Có</span>
      </span>
    );
  }
  if (value === false) {
    return (
      <span className="inline-flex items-center gap-1.5 text-on-surface-variant">
        <Minus className="w-4 h-4 shrink-0" aria-hidden="true" />
        <span>Không gồm</span>
      </span>
    );
  }
  return <span className="text-on-surface font-medium">{value}</span>;
}

export function EnrollmentComparisonSection() {
  return (
    <section
      aria-labelledby="enrollment-comparison-heading"
      className="border-t border-outline-variant bg-surface-container-low"
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14 sm:py-16 space-y-8">
        <div className="max-w-[65ch] space-y-2">
          <h2
            id="enrollment-comparison-heading"
            className="text-2xl sm:text-3xl font-bold tracking-tight text-on-surface"
          >
            So sánh 4 hình thức tham gia học
          </h2>
          <p className="text-sm sm:text-base text-on-surface-variant leading-relaxed">
            Bạn có thể bắt đầu bằng chế độ học thử miễn phí (Audit) để xem nội dung trước, sau đó
            chọn hình thức phù hợp nếu muốn làm bài đánh giá và nhận chứng chỉ.
          </p>
        </div>

        {/* Keyboard-scrollable semantic table region with sticky first column */}
        <div
          tabIndex={0}
          role="region"
          aria-labelledby="enrollment-comparison-heading"
          className="w-full overflow-x-auto rounded-2xl border border-outline-variant bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
        >
          <table className="w-full min-w-[680px] border-separate border-spacing-0 text-left text-sm">
            <caption className="sr-only">
              Bảng so sánh quyền lợi giữa bốn hình thức ghi danh khóa học
            </caption>
            <thead>
              <tr className="bg-surface-container/70 text-on-surface">
                <th
                  scope="col"
                  className="sticky left-0 z-10 bg-surface-container px-4 sm:px-5 py-4 font-bold border-b border-outline-variant min-w-[230px]"
                >
                  Quyền lợi học tập
                </th>
                <th scope="col" className="px-4 py-4 font-bold border-b border-outline-variant">
                  <span className="block">Học thử (Audit)</span>
                  <span className="block text-xs font-normal text-on-surface-variant mt-0.5">
                    Miễn phí
                  </span>
                </th>
                <th scope="col" className="px-4 py-4 font-bold border-b border-outline-variant">
                  <span className="block">Trọn khóa / Chuyên ngành</span>
                  <span className="block text-xs font-normal text-on-surface-variant mt-0.5">
                    Trả phí trực tiếp
                  </span>
                </th>
                <th scope="col" className="px-4 py-4 font-bold border-b border-outline-variant">
                  <span className="block">Hỗ trợ tài chính</span>
                  <span className="block text-xs font-normal text-on-surface-variant mt-0.5">
                    Xét duyệt học bổng
                  </span>
                </th>
                <th scope="col" className="px-4 py-4 font-bold border-b border-outline-variant">
                  <span className="block">Suất học Tổ chức</span>
                  <span className="block text-xs font-normal text-on-surface-variant mt-0.5">
                    Trường học / Doanh nghiệp
                  </span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-outline-variant">
              {COMPARISON_ROWS.map((row) => (
                <tr
                  key={row.feature}
                  className="hover:bg-surface-container-low/60 transition-colors"
                >
                  <th
                    scope="row"
                    className="sticky left-0 z-10 bg-surface px-4 sm:px-5 py-3.5 font-medium text-on-surface border-b border-outline-variant/60"
                  >
                    {row.feature}
                  </th>
                  <td className="px-4 py-3.5 text-xs sm:text-sm border-b border-outline-variant/60 whitespace-nowrap">
                    <AccessCell value={row.audit} />
                  </td>
                  <td className="px-4 py-3.5 text-xs sm:text-sm border-b border-outline-variant/60 whitespace-nowrap">
                    <AccessCell value={row.paid} />
                  </td>
                  <td className="px-4 py-3.5 text-xs sm:text-sm border-b border-outline-variant/60 whitespace-nowrap">
                    <AccessCell value={row.aid} />
                  </td>
                  <td className="px-4 py-3.5 text-xs sm:text-sm border-b border-outline-variant/60 whitespace-nowrap">
                    <AccessCell value={row.enterprise} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="flex flex-wrap items-center gap-x-8 gap-y-3 text-sm">
          <Link
            href="/billing?tab=financial-aid"
            className="inline-flex items-center gap-1.5 font-semibold text-primary hover:underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 rounded-sm"
          >
            <span>Tìm hiểu quy trình Hỗ trợ tài chính</span>
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </Link>
          <Link
            href="/partners"
            className="inline-flex items-center gap-1.5 font-semibold text-primary hover:underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 rounded-sm"
          >
            <span>Xem các trường học và doanh nghiệp đối tác</span>
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </Link>
        </div>
      </div>
    </section>
  );
}
