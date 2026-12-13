"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Eye, Lock } from "lucide-react";
import { getRpcClient } from "@/lib/connect_client";
import { AssessmentService, GradingQueueStatus } from "@/gen/assessment/v1/assessment_pb";
import { CatalogService } from "@/gen/catalog/v1/catalog_pb";
import { useAuth } from "@/components/providers/AuthProvider";
import { useToast } from "@/components/ui/Toast";
import { Badge } from "@/components/ui/Badge";
import { Progress } from "@/components/ui/Progress";
import { Button } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import { Table } from "@/components/ui/Table";
import { useIsMobile } from "@/lib/hooks/useIsMobile";
import { useClaimGradingTaskMutation } from "@/lib/query_hooks";
import { EvaluationModal } from "../courses/[courseId]/grading/components/EvaluationModal";
import { usePageAction } from "@/lib/ai_page_actions";

interface QueueSubmission {
  id: string;
  studentName: string;
  courseId: string;
  courseTitle: string;
  itemTitle: string;
  submittedAt: string;
  peerScore: number;
  staffScore: number | null;
  status: "PENDING" | "APPEALED" | "GRADED";
  lockedByUserId: string;
  lockedByName: string;
  lockExpiresAt: string;
}

export default function StudioGradingPage() {
  const router = useRouter();
  const { isAuthenticated, userId: currentUserId } = useAuth();
  const toast = useToast();
  const toastRef = useRef(toast);
  useEffect(() => {
    toastRef.current = toast;
  }, [toast]);

  const isMobile = useIsMobile();
  const claimTaskMutation = useClaimGradingTaskMutation();

  const [submissions, setSubmissions] = useState<QueueSubmission[]>([]);
  const [loadingQueue, setLoadingQueue] = useState(true);
  const [filterStatus, setFilterStatus] = useState<"ALL" | "PENDING" | "APPEALED" | "GRADED">(
    "ALL",
  );

  usePageAction({
    id: "switch-global-grading-tab",
    label: "Chuyển tab lọc hàng đợi chấm bài toàn bộ khóa học",
    policy: "auto",
    paramsHint: "ALL | PENDING | APPEALED | GRADED",
    run: (value) => {
      const raw = (value ?? "").trim().toUpperCase();
      if (raw === "PENDING" || raw.includes("CHỜ")) {
        setFilterStatus("PENDING");
        return "Đã lọc danh sách bài chờ chấm.";
      }
      if (raw === "APPEALED" || raw.includes("PHÚC KHẢO")) {
        setFilterStatus("APPEALED");
        return "Đã lọc danh sách bài phúc khảo.";
      }
      if (raw === "GRADED" || raw.includes("ĐÃ CHẤM")) {
        setFilterStatus("GRADED");
        return "Đã lọc danh sách bài đã chấm.";
      }
      setFilterStatus("ALL");
      return "Đã hiển thị tất cả bài trong hàng đợi chấm bài.";
    },
  });

  const [selectedSubmissionId, setSelectedSubmissionId] = useState<string | null>(null);
  const [evaluationMode, setEvaluationMode] = useState<"view" | "grade">("grade");
  const [isEvaluationModalOpen, setIsEvaluationModalOpen] = useState(false);
  const [currentTimeMs, setCurrentTimeMs] = useState<number | null>(null);

  useEffect(() => {
    setCurrentTimeMs(Date.now());
    const timer = window.setInterval(() => setCurrentTimeMs(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!isAuthenticated) {
      router.replace("/auth/login?redirect=/studio/grading");
    }
  }, [isAuthenticated, router]);

  const loadQueue = useCallback(
    async (silent = false) => {
      if (!isAuthenticated) return;
      if (!silent) {
        setLoadingQueue(true);
      }
      try {
        const catalogClient = getRpcClient(CatalogService);
        const assessmentClient = getRpcClient(AssessmentService);
        const coursesRes = await catalogClient.listInstructorCourses({ pageSize: 100 });
        const queueResults = await Promise.all(
          coursesRes.courses.map((course) =>
            assessmentClient
              .listGradingQueue({
                courseId: course.id,
                status: GradingQueueStatus.ALL,
                searchQuery: "",
              })
              .catch(() => ({ items: [] })),
          ),
        );

        const mapped: QueueSubmission[] = [];
        for (const res of queueResults) {
          for (const item of res.items) {
            const mappedStatus: "PENDING" | "APPEALED" | "GRADED" =
              item.status === GradingQueueStatus.GRADED
                ? "GRADED"
                : item.isAppeal || item.status === GradingQueueStatus.APPEALED
                  ? "APPEALED"
                  : "PENDING";
            mapped.push({
              id: item.submissionId,
              studentName: item.studentName || "Học viên",
              courseId: item.courseId,
              courseTitle: item.courseTitle || item.courseId,
              itemTitle: item.itemTitle || item.itemId,
              submittedAt: item.submittedAt
                ? new Date(item.submittedAt).toLocaleString("vi-VN")
                : "--",
              peerScore: Math.round(item.peerScore || 0),
              staffScore: item.staffScore > 0 ? Math.round(item.staffScore) : null,
              status: mappedStatus,
              lockedByUserId: item.lockedByUserId || "",
              lockedByName: item.lockedByName || "",
              lockExpiresAt: item.lockExpiresAt || "",
            });
          }
        }
        setSubmissions(mapped);
      } catch (err) {
        toastRef.current.error(
          err instanceof Error ? err.message : "Không thể tải hàng chờ chấm bài.",
        );
      } finally {
        if (!silent) {
          setLoadingQueue(false);
        }
      }
    },
    [isAuthenticated],
  );

  useEffect(() => {
    loadQueue();
  }, [loadQueue]);

  const filteredSubmissions = submissions.filter((s) => {
    if (filterStatus === "ALL") return true;
    return s.status === filterStatus;
  });

  const getLockState = (sub: QueueSubmission) => {
    const isLockActive =
      Boolean(sub.lockedByUserId) &&
      Boolean(sub.lockExpiresAt) &&
      currentTimeMs !== null &&
      new Date(sub.lockExpiresAt).getTime() > currentTimeMs;
    const isLockedByMe = isLockActive && sub.lockedByUserId === currentUserId;
    const isLockedByOther = isLockActive && sub.lockedByUserId !== currentUserId;
    return { isLockActive, isLockedByMe, isLockedByOther };
  };

  const handleOpenViewModal = (sub: QueueSubmission) => {
    setSelectedSubmissionId(sub.id);
    setEvaluationMode("view");
    setIsEvaluationModalOpen(true);
  };

  const handleOpenGradeModal = async (sub: QueueSubmission) => {
    const { isLockedByMe, isLockedByOther } = getLockState(sub);

    if (isLockedByOther) {
      handleOpenViewModal(sub);
      return;
    }

    try {
      if (!isLockedByMe) {
        await claimTaskMutation.mutateAsync({ submissionId: sub.id });
        loadQueue(true);
      }
      setSelectedSubmissionId(sub.id);
      setEvaluationMode("grade");
      setIsEvaluationModalOpen(true);
    } catch {
      toastRef.current.error("Không thể tiếp nhận bài nộp này. Có thể nhân sự khác đang chấm.");
      loadQueue(true);
    }
  };

  if (!isAuthenticated) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <Progress.Circular size="md" ariaLabel="Đang kiểm tra quyền truy cập" />
      </div>
    );
  }

  return (
    <div className="w-full flex-1 bg-background min-h-screen">
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
        {/* Header Navigation */}
        <div className="flex items-center gap-2 text-xs font-semibold text-muted-foreground">
          <Link href="/studio" className="hover:text-foreground transition-colors">
            Studio
          </Link>
          <span>/</span>
          <span className="text-primary">Chấm bài</span>
        </div>

        {/* Title Banner */}
        <div className="bg-gradient-to-r from-primary to-primary-hover rounded-3xl p-6 sm:p-8 text-primary-foreground shadow-xl flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-bold uppercase tracking-wider bg-primary-foreground/20 text-primary-foreground border border-primary-foreground/30">
              Hàng chờ chấm bài tự luận
            </div>
            <h1 className="text-2xl md:text-3xl font-extrabold tracking-tight text-balance">
              Quản lý chấm điểm & kháng nghị bài tập
            </h1>
            <p className="text-sm text-primary-foreground/80 max-w-2xl">
              Xem đề bài, bài làm học viên, đánh giá đồng học, lịch sử chấm điểm và xử lý các đơn
              kháng nghị.
            </p>
          </div>
        </div>

        {/* Filter Tabs & Stats */}
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 bg-card p-4 rounded-2xl border border-border shadow-sm">
          <div className="flex flex-wrap items-center gap-2">
            {[
              { id: "ALL", label: "Tất cả bài nộp" },
              { id: "PENDING", label: "Chờ chấm điểm" },
              { id: "APPEALED", label: "Có đơn kháng nghị" },
              { id: "GRADED", label: "Đã hoàn thành" },
            ].map((tab) => (
              <Button
                key={tab.id}
                variant={filterStatus === tab.id ? "filled" : "tonal"}
                size="sm"
                className="whitespace-nowrap"
                onClick={() => setFilterStatus(tab.id as typeof filterStatus)}
              >
                {tab.label}
              </Button>
            ))}
          </div>

          <span className="text-xs font-mono text-muted-foreground whitespace-nowrap">
            Hiển thị: <strong>{filteredSubmissions.length}</strong> bài nộp
          </span>
        </div>

        {/* Submissions Table */}
        <div className="bg-card border border-border rounded-3xl p-4 sm:p-6 shadow-sm">
          {loadingQueue ? (
            <div className="py-16 flex items-center justify-center gap-3 text-muted-foreground">
              <Progress.Circular size="sm" ariaLabel="Đang tải hàng chờ chấm bài" />
              <span className="text-sm font-semibold">Đang tải danh sách bài nộp…</span>
            </div>
          ) : filteredSubmissions.length === 0 ? (
            <div className="py-16 text-center text-muted-foreground space-y-2">
              <p className="text-sm font-semibold">Không có bài nộp nào trong mục này</p>
            </div>
          ) : isMobile ? (
            <div className="divide-y divide-border">
              {filteredSubmissions.map((sub) => {
                const { isLockActive, isLockedByMe, isLockedByOther } = getLockState(sub);
                return (
                  <div key={sub.id} className="p-4 space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-bold text-foreground">{sub.studentName}</div>
                        <div className="text-xs font-mono text-muted-foreground">
                          {sub.submittedAt}
                        </div>
                      </div>
                      <div className="flex flex-col items-end gap-1 shrink-0">
                        <span
                          className={`inline-block px-2.5 py-1 rounded-full text-xs font-black uppercase tracking-wider whitespace-nowrap ${
                            sub.status === "GRADED"
                              ? "bg-success/10 text-success"
                              : sub.status === "APPEALED"
                                ? "bg-warning/10 text-warning-text"
                                : "bg-info/10 text-info"
                          }`}
                        >
                          {sub.status === "GRADED"
                            ? "Đã chấm"
                            : sub.status === "APPEALED"
                              ? "Có kháng nghị"
                              : "Chờ chấm"}
                        </span>
                        {isLockActive && (
                          <Badge
                            variant={isLockedByMe ? "primary" : "warning"}
                            className="text-xs font-semibold gap-1 px-2 py-0.5 whitespace-nowrap"
                          >
                            <Lock className="size-3 shrink-0" aria-hidden="true" />
                            <span>
                              {isLockedByMe
                                ? "Đang giữ: Bạn"
                                : `Đang giữ: ${sub.lockedByName || "Nhân sự khác"}`}
                            </span>
                          </Badge>
                        )}
                      </div>
                    </div>
                    <div className="space-y-0.5">
                      <div className="text-sm font-bold text-foreground">{sub.itemTitle}</div>
                      <div className="text-xs text-muted-foreground font-medium">
                        {sub.courseTitle}
                      </div>
                    </div>
                    <div className="flex items-center justify-between gap-2 pt-1 flex-wrap">
                      <div className="flex items-center gap-3 text-xs font-mono">
                        <span className="text-muted-foreground">
                          Đồng học: <strong className="text-foreground">{sub.peerScore}/100</strong>
                        </span>
                        <span className="text-muted-foreground">
                          Chấm:{" "}
                          <strong className="text-primary">
                            {sub.staffScore !== null ? `${sub.staffScore}/100` : "--"}
                          </strong>
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <IconButton
                          variant="outlined"
                          size="sm"
                          onClick={() => handleOpenViewModal(sub)}
                          aria-label={`Xem chi tiết bài làm của ${sub.studentName}`}
                          title="Xem chi tiết"
                        >
                          <Eye className="size-4" aria-hidden="true" />
                        </IconButton>
                        {isLockedByOther ? (
                          <Button
                            size="sm"
                            variant="outlined"
                            disabled
                            className="gap-1 opacity-75 cursor-not-allowed whitespace-nowrap"
                            title={`Bài này đang được ${sub.lockedByName || "nhân sự khác"} giữ để chấm`}
                          >
                            <Lock className="size-3.5" aria-hidden="true" />
                            <span>Đang khóa</span>
                          </Button>
                        ) : (
                          <Button
                            size="sm"
                            variant="tonal"
                            className="whitespace-nowrap"
                            disabled={claimTaskMutation.isPending}
                            onClick={() => handleOpenGradeModal(sub)}
                          >
                            {isLockedByMe
                              ? "Tiếp tục chấm"
                              : sub.status === "GRADED"
                                ? "Sửa điểm"
                                : "Chấm điểm"}
                          </Button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table className="w-full">
                <Table.Header>
                  <Table.Row>
                    <Table.Head className="whitespace-nowrap">Học viên</Table.Head>
                    <Table.Head className="whitespace-nowrap">Bài tập & Khóa học</Table.Head>
                    <Table.Head className="whitespace-nowrap">Điểm số</Table.Head>
                    <Table.Head className="whitespace-nowrap">Trạng thái</Table.Head>
                    <Table.Head className="text-right whitespace-nowrap">Thao tác</Table.Head>
                  </Table.Row>
                </Table.Header>
                <Table.Body>
                  {filteredSubmissions.map((sub) => {
                    const { isLockActive, isLockedByMe, isLockedByOther } = getLockState(sub);
                    return (
                      <Table.Row key={sub.id}>
                        <Table.Cell className="whitespace-nowrap">
                          <div className="font-bold text-sm text-foreground">{sub.studentName}</div>
                          <div className="text-xs font-mono text-muted-foreground mt-0.5">
                            {sub.submittedAt}
                          </div>
                        </Table.Cell>
                        <Table.Cell className="max-w-65">
                          <div
                            className="font-bold text-sm text-foreground truncate"
                            title={sub.itemTitle}
                          >
                            {sub.itemTitle}
                          </div>
                          <div
                            className="text-xs text-muted-foreground truncate font-medium mt-0.5"
                            title={sub.courseTitle}
                          >
                            {sub.courseTitle}
                          </div>
                        </Table.Cell>
                        <Table.Cell className="whitespace-nowrap">
                          <div className="flex flex-col gap-0.5 text-xs font-mono">
                            <span className="text-muted-foreground">
                              Đồng học:{" "}
                              <strong className="text-foreground">{sub.peerScore}/100</strong>
                            </span>
                            <span className="text-muted-foreground">
                              Chấm:{" "}
                              <strong className="text-primary">
                                {sub.staffScore !== null ? `${sub.staffScore}/100` : "--"}
                              </strong>
                            </span>
                          </div>
                        </Table.Cell>
                        <Table.Cell className="whitespace-nowrap">
                          <div className="flex flex-col items-start gap-1">
                            <span
                              className={`inline-block px-2.5 py-1 rounded-full text-xs font-black uppercase tracking-wider whitespace-nowrap ${
                                sub.status === "GRADED"
                                  ? "bg-success/10 text-success"
                                  : sub.status === "APPEALED"
                                    ? "bg-warning/10 text-warning-text"
                                    : "bg-info/10 text-info"
                              }`}
                            >
                              {sub.status === "GRADED"
                                ? "Đã chấm"
                                : sub.status === "APPEALED"
                                  ? "Có kháng nghị"
                                  : "Chờ chấm"}
                            </span>
                            {isLockActive && (
                              <Badge
                                variant={isLockedByMe ? "primary" : "warning"}
                                className="text-xs font-semibold gap-1 px-2 py-0.5 whitespace-nowrap"
                              >
                                <Lock className="size-3 shrink-0" aria-hidden="true" />
                                <span>
                                  {isLockedByMe
                                    ? "Đang giữ: Bạn"
                                    : `Đang giữ: ${sub.lockedByName || "Nhân sự khác"}`}
                                </span>
                              </Badge>
                            )}
                          </div>
                        </Table.Cell>
                        <Table.Cell className="text-right whitespace-nowrap">
                          <div className="inline-flex items-center justify-end gap-2">
                            <IconButton
                              variant="outlined"
                              size="sm"
                              onClick={() => handleOpenViewModal(sub)}
                              aria-label={`Xem chi tiết bài làm của ${sub.studentName}`}
                              title="Xem chi tiết"
                            >
                              <Eye className="size-4" aria-hidden="true" />
                            </IconButton>
                            {isLockedByOther ? (
                              <Button
                                size="sm"
                                variant="outlined"
                                disabled
                                className="gap-1 opacity-75 cursor-not-allowed whitespace-nowrap"
                                title={`Bài này đang được ${sub.lockedByName || "nhân sự khác"} giữ để chấm`}
                              >
                                <Lock className="size-3.5" aria-hidden="true" />
                                <span>Đang khóa</span>
                              </Button>
                            ) : (
                              <Button
                                size="sm"
                                variant="tonal"
                                className="whitespace-nowrap"
                                disabled={claimTaskMutation.isPending}
                                onClick={() => handleOpenGradeModal(sub)}
                              >
                                {isLockedByMe
                                  ? "Tiếp tục chấm"
                                  : sub.status === "GRADED"
                                    ? "Sửa điểm"
                                    : "Chấm điểm"}
                              </Button>
                            )}
                          </div>
                        </Table.Cell>
                      </Table.Row>
                    );
                  })}
                </Table.Body>
              </Table>
            </div>
          )}
        </div>

        {/* Full Evaluation Modal (Prompt, Student Submission, Peer Reviews, Staff Grading History & Rubric) */}
        {selectedSubmissionId && (
          <EvaluationModal
            isOpen={isEvaluationModalOpen}
            submissionId={selectedSubmissionId}
            initialMode={evaluationMode}
            onClose={() => {
              setIsEvaluationModalOpen(false);
              setSelectedSubmissionId(null);
              loadQueue(true);
            }}
            onGradedSuccessfully={() => {
              loadQueue(true);
            }}
            onTaskClaimed={() => {
              loadQueue(true);
            }}
            onTaskReleased={() => {
              loadQueue(true);
            }}
          />
        )}
      </main>
    </div>
  );
}
