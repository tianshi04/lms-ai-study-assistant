import type { Metadata } from "next";
import { PublicLanding } from "@/components/home/PublicLanding";

export const metadata: Metadata = {
  title: "Học trực tuyến có lộ trình và chứng chỉ xác minh",
  description:
    "Nền tảng học tập trực tuyến theo lộ trình từng tuần với video phụ đề tương tác, bài tập chấm điểm, trợ lý học tập AI và chứng chỉ xác minh Open Badges 3.0.",
};

export default function HomePage() {
  return <PublicLanding />;
}
