"use client";

import type { VfsEntry, VfsMountProvider, VfsSearchFile } from "../types";

const LMS_POLICIES_LINES: string[] = [
  "# Chính sách & Quy định Nền tảng LMS AI Platform",
  "",
  "## 1. Bốn chế độ học (Study Modes)",
  "- **Audit Mode**: Miễn phí xem Video, Bài đọc và Practice Quiz; không nộp bài tính điểm và không cấp chứng chỉ.",
  "- **Mua lẻ (Paid Mode)**: Thanh toán 1 lần, sở hữu quyền học đầy đủ vĩnh viễn cho khóa học đó.",
  "- **Gói Plus**: Theo Tháng (30 ngày) hoặc Năm (365 ngày) cho các khóa đủ điều kiện; khi hết hạn quay về Audit Mode nhưng vẫn bảo lưu 100% tiến độ.",
  "- **Suất học Doanh nghiệp (Enterprise Seat)**: Kích hoạt tại `/billing?tab=redeem`; nếu bị thu hồi vẫn bảo lưu 100% tiến độ.",
  "",
  "## 2. Hỗ trợ tài chính (Financial Aid)",
  "- Nộp đơn tại `/billing?tab=financial-aid` cho khóa học đã xuất bản có bật hỗ trợ tài chính.",
  "- Yêu cầu bài luận: tối thiểu **150 từ** và tối thiểu **40 từ phân biệt**.",
  "- Giới hạn: tối đa **3 đơn đang chờ duyệt** cùng lúc.",
  "- Thời gian duyệt: tối đa **15 ngày** (quá hạn hệ thống tự động phê duyệt).",
  "- Hiệu lực học bổng: **180 ngày** kể từ khi được duyệt.",
  "- Nếu bị từ chối: cần chờ **14 ngày** trước khi nộp lại cho cùng khóa học.",
  "",
  "## 3. Đánh giá, Hạn nộp & Chứng chỉ (Assessments & Certificates)",
  "- **Academic Honor Code**: Bắt buộc xác nhận trước khi làm bài đánh giá tính điểm.",
  "- **Reset my deadlines**: Cho phép dời lịch học không phạt điểm (thời gian chờ giữa 2 lần reset là **180 ngày**).",
  "- **Practice Quiz**: Làm lại không giới hạn số lần.",
  "- **Graded Quiz**: Điểm đạt **≥ 80%**, tối đa **3 lượt/đợt**, sau đó chờ **8 giờ** (cooldown); chỉ mở xem đáp án sau khi đã Pass.",
  "- **Auto-Graded Lab**: Chạy chấm tự động trong môi trường sandbox.",
  "- **Bài tập tự luận (Essay / Peer Review)**: Chấm theo Rubric (chấm chéo **3 bài** hoặc Giảng viên chấm trực tiếp); hỗ trợ gửi phúc khảo trong vòng **7 ngày**.",
  "- **Chứng chỉ**: Tải PDF tại `/my-learning?tab=certificates` và xác thực công khai tại `/verify` (hoặc `/verify/[certId]`).",
  "",
  "## 4. Đăng ký Giảng viên (Become an Instructor)",
  "- Nộp hồ sơ tại `/become-an-instructor`.",
  "- Tối đa **1 đơn chờ duyệt** tại một thời điểm; nếu bị từ chối cần chờ **14 ngày** để nộp lại.",
];

/**
 * Mounts `/guide` for on-demand LMS policies & operational rules (0 RPC, 0ms local read),
 * keeping Layer 2 Workspace System Prompts lean while making verified policies available
 * across ALL workspaces (including `/learn`).
 */
export function createGuideMountProvider(): VfsMountProvider {
  return {
    mountPoint: "/guide",
    tier: "session",
    description:
      "Verified LMS policies: study modes, financial aid, graded quiz rules, deadlines, certificates (`/guide/policies.md`)",
    listEntries(relativePath: string): VfsEntry[] | null {
      if (relativePath) return null;
      return [
        {
          path: "policies.md",
          kind: "file",
          description: "Official LMS rules, numeric limits, cooldowns, and policy links",
        },
      ];
    },
    readLines(relativePath: string): string[] | null {
      if (relativePath !== "policies.md") return null;
      return LMS_POLICIES_LINES;
    },
    getSearchableFiles(relativeScope: string): VfsSearchFile[] {
      if (relativeScope && relativeScope !== "policies.md") return [];
      return [{ path: "/guide/policies.md", lines: LMS_POLICIES_LINES }];
    },
  };
}
