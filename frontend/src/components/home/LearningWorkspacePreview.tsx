"use client";

import { useState } from "react";
import Link from "next/link";
import {
  Play,
  Bookmark,
  CheckCircle2,
  FileCode2,
  ClipboardCheck,
  Award,
  QrCode,
  ArrowUpRight,
  CalendarClock,
  ShieldCheck,
  Bot,
  MessageSquare,
  FileText,
  HelpCircle,
} from "lucide-react";
import { Tabs } from "@/components/ui/Tabs";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { cn } from "@/lib/utils";

interface TranscriptLine {
  time: string;
  text: string;
  note?: string;
}

const TRANSCRIPT_LINES: TranscriptLine[] = [
  {
    time: "01:12",
    text: "Mỗi khóa học được tổ chức theo từng tuần học (Module) để bạn chủ động phân bổ thời gian.",
  },
  {
    time: "02:45",
    text: "Bấm vào bất kỳ dòng phụ đề nào để tua video tới đúng đoạn giải thích cần xem lại.",
    note: "Ghi chú cá nhân được gắn sẵn mốc 02:45",
  },
  {
    time: "04:08",
    text: "Hệ thống tự ghi nhớ mốc xem dở để lần quay lại tiếp tục đúng vị trí trước đó.",
  },
];

const QUIZ_OPTIONS = [
  {
    id: "a",
    label: "Giúp kiểm tra mức độ hiểu bài ngay tại mốc kiến thức vừa xem",
    correct: true,
  },
  {
    id: "b",
    label: "Khóa vĩnh viễn video nếu trả lời sai lần đầu",
    correct: false,
  },
];

export function LearningWorkspacePreview() {
  const [activeLineIndex, setActiveLineIndex] = useState(1);
  const [selectedQuizOption, setSelectedQuizOption] = useState<string | null>(null);

  const selectedOptionObj = QUIZ_OPTIONS.find((opt) => opt.id === selectedQuizOption);

  return (
    <div className="rounded-2xl bg-muted border border-border overflow-hidden text-left">
      {/* Showcase Header */}
      <div className="px-5 py-4 sm:px-6 border-b border-border flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-secondary/60">
        <div>
          <h2 className="text-base sm:text-lg font-bold text-foreground">
            Xem trước trải nghiệm học tập trên nền tảng
          </h2>
          <p className="text-xs sm:text-sm text-muted-foreground">
            Chọn từng mục bên dưới để xem cách bài giảng, đánh giá, hỗ trợ AI và chứng chỉ hoạt động
          </p>
        </div>
        <Badge variant="outlined" size="large" className="self-start sm:self-center">
          Minh họa giao diện
        </Badge>
      </div>

      {/* Interactive 4-Tab Workspace */}
      <Tabs.Root defaultValue="lesson" className="p-5 sm:p-6">
        <Tabs.List className="gap-1 sm:gap-3 overflow-x-auto scrollbar-none">
          <Tabs.Tab value="lesson" className="text-xs sm:text-sm whitespace-nowrap">
            Bài giảng &amp; Phụ đề
          </Tabs.Tab>
          <Tabs.Tab value="assessment" className="text-xs sm:text-sm whitespace-nowrap">
            Đánh giá năng lực
          </Tabs.Tab>
          <Tabs.Tab value="support" className="text-xs sm:text-sm whitespace-nowrap">
            Trợ lý AI &amp; Diễn đàn
          </Tabs.Tab>
          <Tabs.Tab value="certificate" className="text-xs sm:text-sm whitespace-nowrap">
            Chứng chỉ xác minh
          </Tabs.Tab>
        </Tabs.List>

        {/* Tab 1: Lesson Player, Interactive Transcript & In-Video Check */}
        <Tabs.Panel value="lesson" className="pt-5">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* Left: Syllabus + In-video check */}
            <div className="lg:col-span-5 space-y-4">
              <div className="rounded-xl bg-background border border-border p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-bold text-foreground">Tuần 1 · Kiến thức nền tảng</p>
                  <span className="text-xs font-medium text-muted-foreground">3 mục học liệu</span>
                </div>
                <ul className="space-y-2 text-xs">
                  <li className="flex items-center justify-between gap-2 rounded-lg bg-primary-soft/50 text-primary-soft-foreground px-3 py-2 font-medium">
                    <span className="flex items-center gap-2 min-w-0">
                      <Play className="size-3.5 text-primary shrink-0" aria-hidden="true" />
                      <span className="truncate">Video bài giảng kèm phụ đề</span>
                    </span>
                    <span className="font-mono tabular-nums text-xs shrink-0">08:30</span>
                  </li>
                  <li className="flex items-center justify-between gap-2 px-3 py-1.5 text-muted-foreground">
                    <span className="flex items-center gap-2 min-w-0">
                      <FileText className="size-3.5 shrink-0" aria-hidden="true" />
                      <span className="truncate">Bài đọc tóm tắt khái niệm</span>
                    </span>
                    <span className="text-xs shrink-0">5 phút</span>
                  </li>
                  <li className="flex items-center justify-between gap-2 px-3 py-1.5 text-muted-foreground">
                    <span className="flex items-center gap-2 min-w-0">
                      <HelpCircle className="size-3.5 shrink-0" aria-hidden="true" />
                      <span className="truncate">Bài tập ôn luyện (Practice Quiz)</span>
                    </span>
                    <span className="text-xs shrink-0">5 câu</span>
                  </li>
                </ul>
              </div>

              {/* Interactive In-video quiz sample */}
              <div className="rounded-xl bg-background border border-border p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-bold text-foreground">Câu hỏi kiểm tra trong video</p>
                  <span className="font-mono tabular-nums text-xs text-primary font-semibold">
                    02:45
                  </span>
                </div>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  Câu hỏi ngắt ngang video (In-video Quiz) được dùng để làm gì?
                </p>
                <div className="space-y-1.5">
                  {QUIZ_OPTIONS.map((option) => {
                    const isSelected = selectedQuizOption === option.id;
                    return (
                      <Button
                        key={option.id}
                        type="button"
                        variant="outlined"
                        size="sm"
                        shape="square"
                        onClick={() => setSelectedQuizOption(option.id)}
                        aria-pressed={isSelected}
                        className={cn(
                          "w-full h-auto min-h-9 justify-start text-left px-3 py-2 text-xs font-normal whitespace-normal rounded-lg before:hidden",
                          isSelected && option.correct
                            ? "border-success bg-success/10 text-foreground hover:bg-success/15"
                            : isSelected && !option.correct
                              ? "border-destructive bg-destructive/10 text-foreground hover:bg-destructive/15"
                              : "border-border text-muted-foreground hover:text-foreground",
                        )}
                      >
                        {option.label}
                      </Button>
                    );
                  })}
                </div>
                {selectedOptionObj && (
                  <p
                    className={cn(
                      "text-xs leading-relaxed font-medium",
                      selectedOptionObj.correct ? "text-success" : "text-destructive",
                    )}
                  >
                    {selectedOptionObj.correct
                      ? "Chính xác: video tự dừng ở mốc đã đặt để bạn củng cố kiến thức rồi tiếp tục xem."
                      : "Chưa đúng: câu hỏi trong video cho phép bạn xem giải thích và tiếp tục bài giảng ngay."}
                  </p>
                )}
              </div>
            </div>

            {/* Right: Interactive Transcript & Timestamped Notes */}
            <div className="lg:col-span-7 rounded-xl bg-background border border-border p-4 sm:p-5 space-y-4">
              <div className="flex items-center justify-between gap-2 pb-3 border-b border-border">
                <div className="flex items-center gap-2 text-xs font-bold text-foreground">
                  <Play className="size-3.5 text-primary fill-primary" aria-hidden="true" />
                  <span>Phụ đề cuộn tương tác &amp; Ghi chú gắn mốc thời gian</span>
                </div>
                <span className="font-mono tabular-nums text-xs text-muted-foreground">
                  {TRANSCRIPT_LINES[activeLineIndex]?.time} / 08:30
                </span>
              </div>

              <ul className="space-y-2" aria-label="Phụ đề tương tác mẫu">
                {TRANSCRIPT_LINES.map((line, index) => {
                  const isActive = index === activeLineIndex;
                  return (
                    <li key={line.time}>
                      <Button
                        type="button"
                        variant="text"
                        size="sm"
                        shape="square"
                        onClick={() => setActiveLineIndex(index)}
                        aria-pressed={isActive}
                        className={cn(
                          "w-full h-auto min-h-11 justify-start text-left rounded-lg px-3 py-2.5 font-normal whitespace-normal items-start gap-3 before:hidden",
                          isActive
                            ? "bg-primary-soft/70 text-primary-soft-foreground hover:bg-primary-soft/85"
                            : "text-muted-foreground hover:bg-secondary hover:text-foreground",
                        )}
                      >
                        <span
                          className={cn(
                            "font-mono tabular-nums text-xs shrink-0 pt-0.5",
                            isActive ? "font-bold text-primary" : "text-muted-foreground",
                          )}
                        >
                          {line.time}
                        </span>
                        <span className="text-xs sm:text-sm leading-relaxed">
                          <span className={cn(isActive && "font-medium text-foreground")}>
                            {line.text}
                          </span>
                          {line.note && isActive && (
                            <span className="mt-1.5 flex items-center gap-1.5 text-xs font-medium text-primary">
                              <Bookmark className="size-3.5 shrink-0" aria-hidden="true" />
                              <span>{line.note}</span>
                            </span>
                          )}
                        </span>
                      </Button>
                    </li>
                  );
                })}
              </ul>

              <p className="text-xs text-muted-foreground leading-relaxed pt-1">
                Thử bấm vào các mốc thời gian <span className="font-mono">01:12</span>,{" "}
                <span className="font-mono">02:45</span> hoặc{" "}
                <span className="font-mono">04:08</span> để xem cách phụ đề đồng bộ với vị trí phát
                video và ghi chú cá nhân.
              </p>
            </div>
          </div>
        </Tabs.Panel>

        {/* Tab 2: Assessments & Flexible Deadlines */}
        <Tabs.Panel value="assessment" className="pt-5">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            <div className="lg:col-span-7 rounded-xl bg-background border border-border divide-y divide-border">
              <div className="p-4 flex items-start gap-3.5">
                <CheckCircle2 className="size-5 text-primary shrink-0 mt-0.5" aria-hidden="true" />
                <div className="space-y-1">
                  <p className="text-sm font-bold text-foreground">
                    Bài kiểm tra tính điểm (Graded Quiz)
                  </p>
                  <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
                    Xáo trộn câu hỏi theo ngân hàng đề, tự động lưu nháp khi làm bài và áp dụng quy
                    tắc giữ điểm cao nhất giữa các lần thi.
                  </p>
                </div>
              </div>

              <div className="p-4 flex items-start gap-3.5">
                <FileCode2 className="size-5 text-primary shrink-0 mt-0.5" aria-hidden="true" />
                <div className="space-y-1">
                  <p className="text-sm font-bold text-foreground">
                    Bài thực hành chấm tự động (Auto-Graded Lab)
                  </p>
                  <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
                    Tải bài thực hành lên môi trường chấm tự động để chạy các bộ kiểm thử (test
                    cases) và xem kết quả đạt/chưa đạt ngay lập tức.
                  </p>
                </div>
              </div>

              <div className="p-4 flex items-start gap-3.5">
                <ClipboardCheck
                  className="size-5 text-primary shrink-0 mt-0.5"
                  aria-hidden="true"
                />
                <div className="space-y-1">
                  <p className="text-sm font-bold text-foreground">
                    Bài tập tự luận &amp; Chấm theo bộ tiêu chí (Rubric)
                  </p>
                  <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
                    Hỗ trợ chấm chéo ẩn danh cùng bạn học hoặc chấm trực tiếp từ giảng viên/trợ
                    giảng. Cho phép gửi phúc khảo điểm trong vòng 7 ngày nếu cần xem xét lại.
                  </p>
                </div>
              </div>
            </div>

            <div className="lg:col-span-5 space-y-4">
              <div className="rounded-xl bg-background border border-border p-4 space-y-2">
                <div className="flex items-center gap-2 text-sm font-bold text-foreground">
                  <CalendarClock className="size-4 text-primary shrink-0" aria-hidden="true" />
                  <span>Gia hạn lịch nộp bài linh hoạt</span>
                </div>
                <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
                  Mỗi tuần có hạn nộp gợi ý để giữ nhịp học. Nếu bận việc và quá hạn, bạn có thể bấm
                  gia hạn lịch nộp sang đợt mới mà không bị trừ điểm thi.
                </p>
              </div>

              <div className="rounded-xl bg-background border border-border p-4 space-y-2">
                <div className="flex items-center gap-2 text-sm font-bold text-foreground">
                  <ShieldCheck className="size-4 text-primary shrink-0" aria-hidden="true" />
                  <span>Cam kết Liêm chính Học thuật</span>
                </div>
                <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
                  Trước khi nộp các bài đánh giá tính điểm, học viên xác nhận cam kết tự hoàn thành
                  bài làm (Academic Honor Code) để đảm bảo giá trị chứng chỉ.
                </p>
              </div>
            </div>
          </div>
        </Tabs.Panel>

        {/* Tab 3: AI Study Assistant & Discussion Forum */}
        <Tabs.Panel value="support" className="pt-5">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            <div className="lg:col-span-7 rounded-xl bg-background border border-border p-4 sm:p-5 space-y-4">
              <div className="flex items-center gap-2 text-sm font-bold text-foreground pb-3 border-b border-border">
                <Bot className="size-4 text-primary shrink-0" aria-hidden="true" />
                <span>Trợ lý học tập AI theo ngữ cảnh bài giảng</span>
              </div>

              <div className="space-y-3 text-xs sm:text-sm">
                <div className="ml-auto max-w-[85%] rounded-2xl rounded-br-xs bg-primary text-primary-foreground px-3.5 py-2.5 leading-relaxed">
                  Đoạn 02:45 giải thích khác biệt giữa tập huấn luyện và tập kiểm thử, tóm tắt ngắn
                  giúp mình được không?
                </div>
                <div className="max-w-[92%] rounded-2xl rounded-bl-xs bg-secondary px-3.5 py-2.5 text-foreground leading-relaxed space-y-1.5">
                  <p>
                    <strong>Tập huấn luyện (Training set)</strong> dùng để mô hình học các quy luật
                    từ dữ liệu, còn <strong>tập kiểm thử (Test set)</strong> được giữ riêng để đo độ
                    chính xác trên dữ liệu chưa từng thấy.
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Gợi ý: bạn có thể mở lại bài đọc Tuần 1 để xem ví dụ chia tỷ lệ dữ liệu cụ thể.
                  </p>
                </div>
              </div>

              <p className="text-xs text-muted-foreground leading-relaxed pt-1">
                Trợ lý AI hỗ trợ giải thích khái niệm và gợi ý hướng tư duy trong lúc học, không làm
                thay bài kiểm tra tính điểm.
              </p>
            </div>

            <div className="lg:col-span-5 rounded-xl bg-background border border-border p-4 sm:p-5 space-y-3.5">
              <div className="flex items-center justify-between gap-2 pb-3 border-b border-border">
                <span className="flex items-center gap-2 text-sm font-bold text-foreground">
                  <MessageSquare className="size-4 text-primary shrink-0" aria-hidden="true" />
                  <span>Diễn đàn gắn từng bài học</span>
                </span>
                <Badge variant="success" size="sm">
                  Đã giải quyết
                </Badge>
              </div>

              <div className="space-y-2">
                <p className="text-xs sm:text-sm font-semibold text-foreground">
                  Lỗi định dạng dữ liệu đầu vào ở bài thực hành Tuần 2
                </p>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  Câu hỏi được gắn trực tiếp với bài học tương ứng. Câu trả lời chuẩn từ Giảng viên
                  hoặc Trợ giảng được ghim nổi bật để bạn học sau dễ tra cứu.
                </p>
              </div>

              <div className="rounded-lg bg-muted border border-border p-3 text-xs text-muted-foreground space-y-1">
                <p className="font-semibold text-foreground">Phản hồi từ Giảng viên / Trợ giảng</p>
                <p className="leading-relaxed">
                  Hỗ trợ tìm kiếm tiếng Việt có dấu lẫn không dấu và lọc nhanh theo chủ đề đã có lời
                  giải.
                </p>
              </div>
            </div>
          </div>
        </Tabs.Panel>

        {/* Tab 4: Verified Certificate */}
        <Tabs.Panel value="certificate" className="pt-5">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            <div className="lg:col-span-7 rounded-xl bg-background border border-border p-5 sm:p-6 space-y-5">
              <div className="flex items-start justify-between gap-4">
                <div className="flex items-center gap-3">
                  <div className="size-11 rounded-xl bg-primary-soft text-primary-soft-foreground flex items-center justify-center shrink-0">
                    <Award className="size-6" aria-hidden="true" />
                  </div>
                  <div>
                    <p className="text-xs font-medium text-muted-foreground">
                      Chứng chỉ hoàn thành khóa học (Mẫu minh họa)
                    </p>
                    <p className="text-base font-bold text-foreground mt-0.5">
                      Chứng chỉ xác minh chuẩn Open Badges 3.0
                    </p>
                  </div>
                </div>
                <div className="p-2 rounded-lg bg-secondary text-muted-foreground shrink-0">
                  <QrCode className="size-7" aria-hidden="true" />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-4 border-t border-border text-xs">
                <div>
                  <p className="text-muted-foreground">Đơn vị phát hành &amp; Ký số</p>
                  <p className="font-semibold text-foreground mt-0.5">
                    Logo tổ chức &amp; chữ ký giảng viên phụ trách
                  </p>
                </div>
                <div>
                  <p className="text-muted-foreground">Định dạng &amp; Xác thực</p>
                  <p className="font-semibold text-foreground mt-0.5">
                    PDF khổ A4 ngang · Mã tra cứu công khai
                  </p>
                </div>
              </div>
            </div>

            <div className="lg:col-span-5 rounded-xl bg-background border border-border p-4 sm:p-5 space-y-4">
              <p className="text-sm font-bold text-foreground">Điều kiện cấp chứng chỉ</p>
              <ul className="space-y-2.5 text-xs sm:text-sm text-muted-foreground">
                <li className="flex items-start gap-2.5">
                  <CheckCircle2
                    className="size-4 text-success shrink-0 mt-0.5"
                    aria-hidden="true"
                  />
                  <span>Hoàn thành 100% nội dung bài giảng và bài đọc trong khóa học.</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <CheckCircle2
                    className="size-4 text-success shrink-0 mt-0.5"
                    aria-hidden="true"
                  />
                  <span>Đạt tối thiểu 80% điểm ở tất cả các bài đánh giá tính điểm.</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <CheckCircle2
                    className="size-4 text-success shrink-0 mt-0.5"
                    aria-hidden="true"
                  />
                  <span>Ghi danh theo hình thức trả phí, học bổng hoặc suất học tổ chức.</span>
                </li>
              </ul>

              <Link
                href="/verify"
                className="inline-flex items-center gap-1.5 text-sm font-semibold text-primary hover:underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 rounded-sm"
              >
                <span>Mở cổng tra cứu chứng chỉ công khai</span>
                <ArrowUpRight className="size-4" aria-hidden="true" />
              </Link>
            </div>
          </div>
        </Tabs.Panel>
      </Tabs.Root>
    </div>
  );
}
