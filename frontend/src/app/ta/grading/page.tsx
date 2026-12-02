"use client";

import { useState } from "react";
import Link from "next/link";
import { getRpcClient } from "@/lib/connect_client";
import { AssessmentService } from "@/gen/assessment/v1/assessment_pb";
import { useToast } from "@/components/ui/Toast";
import { Dialog } from "@/components/ui/Dialog";

import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Textarea } from "@/components/ui/Textarea";
import { Table } from "@/components/ui/Table";
import { useIsMobile } from "@/lib/hooks/useIsMobile";

interface DemoSubmission {
  id: string;
  studentName: string;
  studentEmail: string;
  courseTitle: string;
  itemTitle: string;
  submittedAt: string;
  textContent: string;
  peerScore: number;
  taScore: number | null;
  status: "PENDING" | "APPEALED" | "GRADED";
}

const INITIAL_SUBMISSIONS: DemoSubmission[] = [
  {
    id: "sub-101",
    studentName: "Nguyễn Văn An",
    studentEmail: "an.nguyen@example.com",
    courseTitle: "Lập trình Web Fullstack với Next.js & Python",
    itemTitle: "Bài luận: Phân tích Kiến trúc Microservices vs Modular Monolith",
    submittedAt: "31/07/2026 14:30",
    textContent:
      "Bài luận phân tích ưu nhược điểm của Modular Monolith. Đã trình bày chi tiết về DDD layer boundaries (domain, application, infrastructure, presentation) và SQL scope pushdown…",
    peerScore: 78,
    taScore: null,
    status: "PENDING",
  },
  {
    id: "sub-102",
    studentName: "Trần Thị Mai",
    studentEmail: "mai.tran@example.com",
    courseTitle: "Trí Tuệ Nhân Tạo & Deep Learning",
    itemTitle: "Báo cáo thực hành: Xây dựng mô hình Convolutional Neural Network (CNN)",
    submittedAt: "31/07/2026 11:15",
    textContent:
      "Kết quả huấn luyện mô hình CNN nhận diện ảnh cifar-10 đạt độ chính xác 91.2%. Các lớp Conv2D, BatchNorm, Dropout và Adam Optimizer…",
    peerScore: 65,
    taScore: null,
    status: "APPEALED",
  },
  {
    id: "sub-103",
    studentName: "Lê Hoàng Nam",
    studentEmail: "nam.le@example.com",
    courseTitle: "Quản trị Cơ sở Dữ liệu PostgreSQL Nâng cao",
    itemTitle: "Bài thu hoạch: Tối ưu hóa truy vấn SQL & Cấu hình PgBouncer",
    submittedAt: "30/07/2026 18:45",
    textContent:
      "Phân tích Execution Plan giải thích chỉ mục B-Tree và BRIN index. Đã cấu hình PgBouncer transaction pooling…",
    peerScore: 85,
    taScore: 92,
    status: "GRADED",
  },
];

export default function TAGradingPage() {
  const toast = useToast();
  const isMobile = useIsMobile();
  const [submissions, setSubmissions] = useState<DemoSubmission[]>(INITIAL_SUBMISSIONS);
  const [filterStatus, setFilterStatus] = useState<"ALL" | "PENDING" | "APPEALED" | "GRADED">(
    "ALL",
  );

  const [selectedSubmission, setSelectedSubmission] = useState<DemoSubmission | null>(null);
  const [inputScore, setInputScore] = useState<number>(85);
  const [feedback, setFeedback] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const filteredSubmissions = submissions.filter((s) => {
    if (filterStatus === "ALL") return true;
    return s.status === filterStatus;
  });

  const handleOpenGradeModal = (sub: DemoSubmission) => {
    setSelectedSubmission(sub);
    setInputScore(sub.taScore !== null ? sub.taScore : sub.peerScore);
    setFeedback("");
  };

  const handleGradingSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSubmission) return;

    setSubmitting(true);
    try {
      const client = getRpcClient(AssessmentService);
      const res = await client.regradePeerSubmissionByStaff({
        submissionId: selectedSubmission.id,
        taScore: inputScore,
      });

      if (res.success) {
        toast.success(res.message || "Đã cập nhật điểm trợ giảng thành công!");
        setSubmissions((prev) =>
          prev.map((item) =>
            item.id === selectedSubmission.id
              ? { ...item, taScore: inputScore, status: "GRADED" }
              : item,
          ),
        );
        setSelectedSubmission(null);
      } else {
        toast.error(res.message || "Chấm điểm thất bại.");
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Chấm điểm thất bại. Vui lòng thử lại.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="w-full flex-1 bg-background min-h-screen">
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-8">
        {/* Header Navigation */}
        <div className="flex items-center gap-3 text-xs font-semibold text-muted-foreground">
          <Link href="/" className="hover:text-foreground transition-colors">
            Trang chủ
          </Link>
          <span>/</span>
          <span className="text-primary">Trợ giảng - Chấm bài</span>
        </div>

        {/* Title Banner */}
        <div className="bg-gradient-to-r from-primary to-primary-hover rounded-3xl p-8 text-primary-foreground shadow-xl flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-bold uppercase tracking-wider bg-primary-foreground/20 text-primary-foreground border border-primary-foreground/30">
              Hàng Chờ Chấm Bài Tự Luận (TA Grading Queue)
            </div>
            <h1 className="text-2xl md:text-3xl font-extrabold tracking-tight text-balance">
              Quản Lý Chấm Điểm & Kháng Nghị Bài Tập
            </h1>
            <p className="text-sm text-primary-foreground/80 max-w-2xl">
              Chấm điểm bài luận, đánh giá thực hành và xem xét lại các đơn kháng nghị điểm số từ
              học viên.
            </p>
          </div>
        </div>

        {/* Filter Tabs & Stats */}
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 bg-card p-4 rounded-2xl border border-border shadow-sm">
          <div className="flex flex-wrap items-center gap-2">
            {[
              { id: "ALL", label: "Tất cả bài nộp" },
              { id: "PENDING", label: "Chờ trợ giảng chấm" },
              { id: "APPEALED", label: "Có đơn kháng nghị" },
              { id: "GRADED", label: "Đã hoàn thành" },
            ].map((tab) => (
              <Button
                key={tab.id}
                variant={filterStatus === tab.id ? "filled" : "tonal"}
                size="sm"
                onClick={() => setFilterStatus(tab.id as typeof filterStatus)}
              >
                {tab.label}
              </Button>
            ))}
          </div>

          <span className="text-xs font-mono text-muted-foreground">
            Hiển thị: <strong>{filteredSubmissions.length}</strong> bài nộp
          </span>
        </div>

        {/* Submissions Table */}
        <div className="bg-card border border-border rounded-3xl p-6 shadow-sm">
          {filteredSubmissions.length === 0 ? (
            <div className="py-16 text-center text-muted-foreground space-y-2">
              <p className="text-sm font-semibold">Không có bài nộp nào trong mục này</p>
            </div>
          ) : isMobile ? (
            <div className="divide-y divide-border">
              {filteredSubmissions.map((sub) => (
                <div key={sub.id} className="p-4 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-bold text-foreground">{sub.studentName}</div>
                      <div className="text-[11px] text-muted-foreground font-mono truncate">
                        {sub.studentEmail}
                      </div>
                    </div>
                    <span
                      className={`inline-block px-2.5 py-1 rounded-full text-[10px] font-black uppercase tracking-wider shrink-0 ${
                        sub.status === "GRADED"
                          ? "bg-success/10 text-success"
                          : sub.status === "APPEALED"
                            ? "bg-warning/10 text-warning animate-pulse"
                            : "bg-info/10 text-info"
                      }`}
                    >
                      {sub.status === "GRADED"
                        ? "Đã chấm"
                        : sub.status === "APPEALED"
                          ? "Có kháng nghị"
                          : "Chờ trợ giảng"}
                    </span>
                  </div>
                  <div className="space-y-0.5">
                    <div className="text-sm font-bold text-foreground">{sub.itemTitle}</div>
                    <div className="text-xs text-muted-foreground font-medium">
                      {sub.courseTitle}
                    </div>
                    <div className="text-[11px] font-mono text-muted-foreground">
                      {sub.submittedAt}
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2 pt-1">
                    <div className="flex items-center gap-3 text-xs font-mono">
                      <span className="text-muted-foreground">
                        Peer: <strong className="text-foreground">{sub.peerScore}/100</strong>
                      </span>
                      <span className="text-muted-foreground">
                        TA:{" "}
                        <strong className="text-primary">
                          {sub.taScore !== null ? `${sub.taScore}/100` : "--"}
                        </strong>
                      </span>
                    </div>
                    <Button size="sm" variant="tonal" onClick={() => handleOpenGradeModal(sub)}>
                      {sub.status === "GRADED" ? "Xem & Sửa điểm" : "Chấm điểm ngay"}
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <Table.Header>
                  <Table.Row>
                    <Table.Head className="px-3 py-3 whitespace-nowrap">Học viên</Table.Head>
                    <Table.Head className="px-3 py-3">Bài tập / Khóa học</Table.Head>
                    <Table.Head className="px-3 py-3 whitespace-nowrap">Thời gian nộp</Table.Head>
                    <Table.Head className="px-3 py-3 whitespace-nowrap">Điểm Peer</Table.Head>
                    <Table.Head className="px-3 py-3 whitespace-nowrap">Điểm TA</Table.Head>
                    <Table.Head className="px-3 py-3 whitespace-nowrap">Trạng thái</Table.Head>
                    <Table.Head className="px-3 py-3 text-right whitespace-nowrap">
                      Thao tác
                    </Table.Head>
                  </Table.Row>
                </Table.Header>
                <Table.Body>
                  {filteredSubmissions.map((sub) => (
                    <Table.Row key={sub.id}>
                      <Table.Cell className="px-3 py-3.5">
                        <div className="font-bold text-foreground whitespace-nowrap">
                          {sub.studentName}
                        </div>
                        <div className="text-[10px] text-muted-foreground font-mono max-w-[160px] truncate">
                          {sub.studentEmail}
                        </div>
                      </Table.Cell>
                      <Table.Cell className="px-3 py-3.5 max-w-[220px] xl:max-w-xs">
                        <div
                          className="font-bold text-foreground max-w-[210px] xl:max-w-[290px] truncate"
                          title={sub.itemTitle}
                        >
                          {sub.itemTitle}
                        </div>
                        <div
                          className="text-xs text-muted-foreground max-w-[210px] xl:max-w-[290px] truncate font-medium"
                          title={sub.courseTitle}
                        >
                          {sub.courseTitle}
                        </div>
                      </Table.Cell>
                      <Table.Cell className="px-3 py-3.5 text-xs font-mono text-muted-foreground whitespace-nowrap">
                        {sub.submittedAt}
                      </Table.Cell>
                      <Table.Cell className="px-3 py-3.5 font-mono text-xs font-bold text-foreground whitespace-nowrap">
                        {sub.peerScore}/100
                      </Table.Cell>
                      <Table.Cell className="px-3 py-3.5 font-mono text-xs font-bold text-primary whitespace-nowrap">
                        {sub.taScore !== null ? `${sub.taScore}/100` : "--"}
                      </Table.Cell>
                      <Table.Cell className="px-3 py-3.5 whitespace-nowrap">
                        <span
                          className={`inline-block px-2.5 py-1 rounded-full text-[10px] font-black uppercase tracking-wider whitespace-nowrap ${
                            sub.status === "GRADED"
                              ? "bg-success/10 text-success"
                              : sub.status === "APPEALED"
                                ? "bg-warning/10 text-warning animate-pulse"
                                : "bg-info/10 text-info"
                          }`}
                        >
                          {sub.status === "GRADED"
                            ? "Đã chấm"
                            : sub.status === "APPEALED"
                              ? "Có kháng nghị"
                              : "Chờ trợ giảng"}
                        </span>
                      </Table.Cell>
                      <Table.Cell className="px-3 py-3.5 text-right whitespace-nowrap">
                        <Button
                          size="sm"
                          variant="tonal"
                          className="shrink-0 whitespace-nowrap"
                          onClick={() => handleOpenGradeModal(sub)}
                        >
                          {sub.status === "GRADED" ? "Xem & Sửa điểm" : "Chấm điểm ngay"}
                        </Button>
                      </Table.Cell>
                    </Table.Row>
                  ))}
                </Table.Body>
              </Table>
            </div>
          )}
        </div>

        {/* Modal Chấm Bài / Ghi Nhận Điểm Trợ Giảng */}
        <Dialog.Root
          open={!!selectedSubmission}
          onOpenChange={(open) => {
            if (!open) setSelectedSubmission(null);
          }}
        >
          <Dialog.Content size="lg">
            <Dialog.Header>
              <Dialog.Title>{"Chấm Điểm Bài Tập Tự Luận (TA Evaluation)"}</Dialog.Title>
            </Dialog.Header>
            {selectedSubmission && (
              <form onSubmit={handleGradingSubmit} className="space-y-6 pt-2">
                <div className="space-y-2 p-4 rounded-2xl bg-muted border border-border">
                  <div className="flex justify-between items-start">
                    <div>
                      <h3 className="font-bold text-sm text-foreground">
                        {selectedSubmission.itemTitle}
                      </h3>
                      <p className="text-xs text-muted-foreground">
                        Học viên: {selectedSubmission.studentName} (
                        {selectedSubmission.studentEmail})
                      </p>
                    </div>
                    <span className="text-xs font-mono font-bold px-2 py-0.5 rounded bg-card text-foreground">
                      Điểm Peer gốc: {selectedSubmission.peerScore}%
                    </span>
                  </div>
                </div>

                {/* Submission Content Text */}
                <div className="space-y-2">
                  <span className="block text-xs font-bold uppercase tracking-wider text-muted-foreground">
                    Nội dung bài làm của học viên
                  </span>
                  <div className="p-4 rounded-2xl bg-card border border-border text-xs font-mono text-foreground leading-relaxed max-h-48 overflow-y-auto">
                    {selectedSubmission.textContent}
                  </div>
                </div>

                {/* Input TA Score */}
                <div className="space-y-2">
                  <Input
                    label="Điểm Trợ Giảng Chấm (Thang điểm 0 - 100%)"
                    type="number"
                    min={0}
                    max={100}
                    value={inputScore}
                    onChange={(e) => setInputScore(Number(e.target.value))}
                    helperText={
                      inputScore >= 80
                        ? "Đạt loại Giỏi"
                        : inputScore >= 60
                          ? "Đạt yêu cầu"
                          : "Cần cải thiện"
                    }
                    className="w-32 font-mono font-bold text-lg text-primary"
                    required
                  />
                </div>

                {/* Feedback Note */}
                <Textarea
                  label="Nhận xét & Ghi chú hướng dẫn cho Học viên"
                  rows={3}
                  value={feedback}
                  onChange={(e) => setFeedback(e.target.value)}
                  placeholder="Nhập nhận xét chi tiết về bài làm, điểm mạnh và các điểm cần sửa đổi…"
                />

                {/* Actions */}
                <Dialog.Footer className="pt-2">
                  <Button
                    type="button"
                    variant="text"
                    size="sm"
                    onClick={() => setSelectedSubmission(null)}
                  >
                    {"Hủy"}
                  </Button>
                  <Button type="submit" disabled={submitting} size="sm">
                    {"Lưu & Xác Nhận Điểm Trợ Giảng"}
                  </Button>
                </Dialog.Footer>
              </form>
            )}
          </Dialog.Content>
        </Dialog.Root>
      </main>
    </div>
  );
}
