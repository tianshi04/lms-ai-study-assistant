"use client";

import React, { Suspense, use, useEffect, useState } from "react";
import Link from "next/link";
import {
  Check,
  FileText,
  FolderOpen,
  HelpCircle,
  Info,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
} from "lucide-react";

import { Badge } from "@/components/ui/Badge";
import { Button, ButtonPrimitive } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { IconButton } from "@/components/ui/IconButton";
import { Input } from "@/components/ui/Input";
import { Progress } from "@/components/ui/Progress";
import { Select } from "@/components/ui/Select";
import { Surface } from "@/components/ui/Surface";
import { Textarea } from "@/components/ui/Textarea";
import { useToast } from "@/components/ui/Toast";
import {
  useAddQuestionToBankMutation,
  useCreateQuestionBankMutation,
  useDeleteQuestionBankMutation,
  useDeleteQuestionMutation,
  useQuestionBanksQuery,
  useUpdateQuestionMutation,
} from "@/lib/query_hooks";
import { mapConnectError } from "@/lib/connect_error_mapper";
import type { Question, QuestionBank } from "@/gen/assessment/v1/assessment_pb";
import type { QuestionDifficultyValue, QuestionTypeValue } from "@/lib/ai/question_import_schema";
import {
  EMPTY_QUESTION_VALUE,
  QuestionEditorDrawer,
  type QuestionEditorValue,
} from "./components/QuestionEditorDrawer";
import { parsePageActionPayload, usePageAction } from "@/lib/ai_page_actions";
import { setStudioActiveContext } from "@/lib/studio_ai_context_store";

function QuestionBankContent({ params }: { params: Promise<{ courseId: string }> }) {
  const resolvedParams = use(params);
  const courseId = resolvedParams.courseId;
  const toast = useToast();

  // Queries & Mutations
  const { data: banks = [], isLoading, refetch } = useQuestionBanksQuery(courseId);
  const createBankMutation = useCreateQuestionBankMutation();
  const deleteBankMutation = useDeleteQuestionBankMutation();
  const addQuestionMutation = useAddQuestionToBankMutation();
  const updateQuestionMutation = useUpdateQuestionMutation();
  const deleteQuestionMutation = useDeleteQuestionMutation();

  // Selected state
  const [selectedBankId, setSelectedBankId] = useState<string | null>(null);
  const effectiveBankId = selectedBankId ?? banks[0]?.id ?? null;
  const selectedBank = banks.find((b) => b.id === effectiveBankId) || null;

  // Modals & Drawer visibility
  const [showCreateBankModal, setShowCreateBankModal] = useState(false);
  const [editorDrawerOpen, setEditorDrawerOpen] = useState(false);
  const [editingQuestionId, setEditingQuestionId] = useState<string | null>(null);
  const [editorInitialValue, setEditorInitialValue] =
    useState<QuestionEditorValue>(EMPTY_QUESTION_VALUE);
  const [submittingQuestion, setSubmittingQuestion] = useState(false);
  const [deletingQuestionId, setDeletingQuestionId] = useState<string | null>(null);
  const [deletingBank, setDeletingBank] = useState<QuestionBank | null>(null);

  // New Bank Form States
  const [newBankTitle, setNewBankTitle] = useState("");
  const [newBankCategory, setNewBankCategory] = useState("PRACTICE");
  const [newBankDesc, setNewBankDesc] = useState("");
  const [creatingBank, setCreatingBank] = useState(false);

  const handleCreateBank = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newBankTitle.trim()) return;

    setCreatingBank(true);
    try {
      const newBank = await createBankMutation.mutateAsync({
        courseId,
        title: newBankTitle,
        category: newBankCategory,
        description: newBankDesc,
      });
      toast.success("Tạo bộ câu hỏi thành công!");
      setShowCreateBankModal(false);
      setNewBankTitle("");
      setNewBankDesc("");
      await refetch();
      if (newBank && newBank.id) {
        setSelectedBankId(newBank.id);
      }
    } catch (err: unknown) {
      console.error(err);
      toast.error("Tạo bộ câu hỏi thất bại.");
    } finally {
      setCreatingBank(false);
    }
  };

  const handleOpenAddQuestionDrawer = () => {
    setEditingQuestionId(null);
    setEditorInitialValue({
      ...EMPTY_QUESTION_VALUE,
      topic: selectedBank?.title || "Tổng quan",
    });
    setEditorDrawerOpen(true);
  };

  useEffect(() => {
    setStudioActiveContext({
      pageType: "studio_question_bank",
      courseId,
      bankCount: banks.length,
      selectedBankTitle: selectedBank?.title ?? null,
      selectedBankQuestionCount: selectedBank?.questions?.length ?? 0,
      banks: banks.map((b) => ({
        id: b.id,
        title: b.title,
        category: b.category,
        questionCount: b.questions?.length ?? 0,
      })),
    });
    return () => setStudioActiveContext(null);
  }, [courseId, banks, selectedBank]);

  usePageAction({
    id: "select-question-bank",
    label: "Chọn bộ ngân hàng câu hỏi đang xem",
    policy: "auto",
    paramsHint:
      banks.length > 0
        ? `Tên hoặc ID bộ câu hỏi (${banks.map((b) => b.title).join(", ")})`
        : "Tên bộ câu hỏi",
    enabled: banks.length > 0,
    run: (value) => {
      const raw = (value ?? "").trim().toLowerCase();
      if (!raw) return "Vui lòng cung cấp tên bộ câu hỏi cần chọn.";
      const matched = banks.find(
        (b) => b.id.toLowerCase() === raw || b.title.toLowerCase().includes(raw),
      );
      if (!matched) return `Không tìm thấy bộ câu hỏi khớp "${value}".`;
      setSelectedBankId(matched.id);
      return `Đã chuyển sang bộ câu hỏi "${matched.title}".`;
    },
  });

  usePageAction({
    id: "open-create-question-bank",
    label: "Mở hộp thoại tạo bộ câu hỏi mới",
    policy: "auto",
    run: () => {
      setShowCreateBankModal(true);
      return "Đã mở hộp thoại tạo bộ câu hỏi mới.";
    },
  });

  usePageAction({
    id: "open-add-question-drawer",
    label: "Mở ngăn soạn thảo để thêm câu hỏi mới vào bộ đang chọn",
    policy: "auto",
    enabled: Boolean(selectedBank),
    run: () => {
      handleOpenAddQuestionDrawer();
      return `Đã mở ngăn thêm câu hỏi mới cho bộ "${selectedBank?.title ?? ""}".`;
    },
  });

  usePageAction({
    id: "create-bank-question",
    label: "Tạo và lưu 1 câu hỏi trắc nghiệm mới vào bộ câu hỏi đang chọn",
    policy: "confirm",
    paramsHint:
      "fields: [{ key: 'text', label: 'Nội dung câu hỏi' }, { key: 'difficulty', label: 'Độ khó (EASY|MEDIUM|HARD)' }, { key: 'topic', label: 'Chủ đề' }, { key: 'optionA', label: 'Phương án A' }, { key: 'optionB', label: 'Phương án B' }, { key: 'optionC', label: 'Phương án C' }, { key: 'optionD', label: 'Phương án D' }, { key: 'correctOption', label: 'Đáp án đúng (A|B|C|D)' }, { key: 'explanation', label: 'Giải thích đáp án' }]",
    enabled: Boolean(selectedBank && effectiveBankId && !submittingQuestion),
    run: async (value) => {
      if (!effectiveBankId || !selectedBank) {
        throw new Error("Vui lòng chọn một bộ câu hỏi trước khi thêm câu hỏi mới.");
      }
      const parsed = parsePageActionPayload(value);
      const questionText = (parsed.fields.text ?? "").trim();
      if (!questionText) {
        throw new Error("Nội dung câu hỏi không được để trống.");
      }
      const rawDiff = (parsed.fields.difficulty ?? "MEDIUM").trim().toUpperCase();
      const difficulty: QuestionDifficultyValue =
        rawDiff === "EASY" || rawDiff === "HARD" ? rawDiff : "MEDIUM";
      const topic = (parsed.fields.topic ?? selectedBank.title).trim() || "Tổng quan";
      const explanation = (parsed.fields.explanation ?? "").trim();
      const correctLetter = (parsed.fields.correctOption ?? "A").trim().toUpperCase();

      const candidateOptions = [
        { letter: "A", text: (parsed.fields.optionA ?? "").trim() },
        { letter: "B", text: (parsed.fields.optionB ?? "").trim() },
        { letter: "C", text: (parsed.fields.optionC ?? "").trim() },
        { letter: "D", text: (parsed.fields.optionD ?? "").trim() },
      ].filter((item) => item.text.length > 0);

      if (candidateOptions.length < 2) {
        throw new Error("Cần ít nhất 2 phương án trả lời (optionA, optionB...).");
      }

      const hasCorrect = candidateOptions.some((item) => item.letter === correctLetter);
      const options = candidateOptions.map((item, idx) => ({
        optionText: item.text,
        isCorrect: hasCorrect ? item.letter === correctLetter : idx === 0,
      }));

      setSubmittingQuestion(true);
      try {
        await addQuestionMutation.mutateAsync({
          bankId: effectiveBankId,
          questionType: "SINGLE_CHOICE",
          difficulty,
          text: questionText,
          explanation,
          topic,
          options,
        });
        toast.success(`Đã thêm câu hỏi mới vào bộ "${selectedBank.title}"!`);
        await refetch();
        return `Đã lưu câu hỏi mới vào bộ "${selectedBank.title}" (độ khó ${difficulty}).`;
      } finally {
        setSubmittingQuestion(false);
      }
    },
  });

  const handleOpenEditQuestionDrawer = (q: Question) => {
    setEditingQuestionId(q.id);
    setEditorInitialValue({
      text: q.text,
      questionType: (q.questionType || "SINGLE_CHOICE") as QuestionTypeValue,
      difficulty: (q.difficulty || "MEDIUM") as QuestionDifficultyValue,
      topic: q.topic || "Tổng quan",
      explanation: q.explanation || "",
      options: q.options.map((opt) => ({
        optionText: opt.optionText,
        isCorrect: opt.isCorrect,
      })),
    });
    setEditorDrawerOpen(true);
  };

  const handleSaveQuestionFromDrawer = async (value: QuestionEditorValue) => {
    if (!effectiveBankId && !editingQuestionId) return;

    const cleanOptions = value.options
      .filter((o) => o.optionText.trim().length > 0)
      .map((o) => ({
        optionText: o.optionText.trim(),
        isCorrect: value.questionType === "FILL_IN_BLANK" ? true : o.isCorrect,
      }));

    setSubmittingQuestion(true);
    try {
      if (editingQuestionId) {
        await updateQuestionMutation.mutateAsync({
          questionId: editingQuestionId,
          questionType: value.questionType,
          difficulty: value.difficulty,
          text: value.text.trim(),
          explanation: value.explanation.trim(),
          topic: value.topic.trim() || "Tổng quan",
          options: cleanOptions,
        });
        toast.success("Đã cập nhật câu hỏi thành công!");
      } else {
        await addQuestionMutation.mutateAsync({
          bankId: effectiveBankId!,
          questionType: value.questionType,
          difficulty: value.difficulty,
          text: value.text.trim(),
          explanation: value.explanation.trim(),
          topic: value.topic.trim() || "Tổng quan",
          options: cleanOptions,
        });
        toast.success("Đã thêm câu hỏi vào Kho thành công!");
      }

      setEditorDrawerOpen(false);
      setEditingQuestionId(null);
      await refetch();
    } catch (err: unknown) {
      console.error(err);
      toast.error(
        mapConnectError(
          err,
          editingQuestionId ? "Cập nhật câu hỏi thất bại." : "Thêm câu hỏi thất bại.",
        ),
      );
    } finally {
      setSubmittingQuestion(false);
    }
  };

  const handleDeleteBank = async () => {
    if (!deletingBank) return;
    try {
      const res = await deleteBankMutation.mutateAsync({
        bankId: deletingBank.id,
        courseId,
      });
      if (res.success) {
        toast.success(res.message || "Đã xóa bộ câu hỏi thành công!");
        if (effectiveBankId === deletingBank.id) {
          setSelectedBankId(null);
        }
        await refetch();
      } else {
        toast.error(res.message || "Xóa bộ câu hỏi thất bại.");
      }
    } catch (err: unknown) {
      console.error(err);
      toast.error(mapConnectError(err, "Xóa bộ câu hỏi thất bại."));
    } finally {
      setDeletingBank(null);
    }
  };

  const handleDeleteQuestion = async () => {
    if (!deletingQuestionId) return;
    try {
      const res = await deleteQuestionMutation.mutateAsync({ questionId: deletingQuestionId });
      if (res.success) {
        toast.success("Đã xóa câu hỏi thành công!");
        await refetch();
      } else {
        toast.error(res.message || "Xóa câu hỏi thất bại.");
      }
    } catch (err: unknown) {
      console.error(err);
      toast.error(mapConnectError(err, "Xóa câu hỏi thất bại."));
    } finally {
      setDeletingQuestionId(null);
    }
  };

  const importHref = selectedBank
    ? `/studio/courses/${courseId}/question-bank/import?bankId=${encodeURIComponent(selectedBank.id)}`
    : `/studio/courses/${courseId}/question-bank/import`;

  return (
    <div className="bg-background text-foreground flex flex-col transition-colors">
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 pb-20 space-y-5">
        {/* Compact Studio Header */}
        <div className="bg-card rounded-2xl px-5 py-4 border border-border shadow-sm flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
          <div className="space-y-0.5">
            <div className="flex items-center gap-2">
              <FileText className="size-5 text-primary shrink-0" aria-hidden="true" />
              <h1 className="text-xl font-black text-foreground tracking-tight">
                {"Bộ câu hỏi khóa học"}
              </h1>
            </div>
            <p className="text-xs text-muted-foreground">
              {
                "Quản lý các bộ câu hỏi riêng của khóa học. Thiết lập phân bậc độ khó để trộn và rút ngẫu nhiên cho bài kiểm tra."
              }
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Button
              variant="tonal"
              size="sm"
              render={<Link href={importHref} />}
              className="gap-1.5 text-xs font-semibold"
            >
              <Sparkles aria-hidden="true" className="size-4" />
              <span>{"Nhập bằng AI (Word/Excel)"}</span>
            </Button>
            <Button
              variant="filled"
              size="sm"
              onClick={() => setShowCreateBankModal(true)}
              className="gap-1.5 text-xs font-semibold"
            >
              <Plus aria-hidden="true" className="size-4" />
              <span>{"Tạo bộ câu hỏi"}</span>
            </Button>
          </div>
        </div>

        {isLoading ? (
          <div className="py-20 text-center text-muted-foreground flex flex-col items-center justify-center">
            <Progress.Circular size="md" className="mx-auto mb-3" />
            <span aria-live="polite">{"Đang tải cấu trúc bài giảng khóa học…"}</span>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            {/* Left Panel - Question Banks Directory */}
            <div className="lg:col-span-4 space-y-4">
              <h2 className="text-xs font-bold uppercase tracking-wider text-muted-foreground px-1">
                Danh sách Bộ câu hỏi ({banks.length})
              </h2>

              {banks.length === 0 ? (
                <div className="p-8 text-center bg-card rounded-3xl border border-dashed border-border text-muted-foreground">
                  <p className="text-sm font-semibold">{"Khóa học này chưa có bộ câu hỏi nào."}</p>
                </div>
              ) : (
                <div className="space-y-3">
                  {banks.map((bank) => {
                    const isSelected = bank.id === effectiveBankId;
                    return (
                      <Button
                        type="button"
                        key={bank.id}
                        variant="outlined"
                        onClick={() => setSelectedBankId(bank.id)}
                        className={`w-full justify-start h-auto flex-col items-start p-5 rounded-2xl border text-left gap-1 cursor-pointer ${
                          isSelected
                            ? "bg-primary/10 border-primary ring-1 ring-primary"
                            : "bg-card border-border hover:border-muted-foreground/30"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 w-full">
                          <span className="text-xs font-extrabold px-2 py-0.5 rounded bg-muted text-muted-foreground uppercase">
                            {bank.category === "MODULE_EXAM"
                              ? "Tuần"
                              : bank.category === "FINAL_EXAM"
                                ? "Cuối khóa"
                                : "Luyện tập"}
                          </span>
                          {bank.linkedQuizCount > 0 && (
                            <Badge variant="primary" size="sm">
                              {`Đang dùng: ${bank.linkedQuizCount} bài thi`}
                            </Badge>
                          )}
                        </div>
                        <h3 className="font-extrabold text-sm text-foreground mt-1">
                          {bank.title}
                        </h3>
                        {bank.description && (
                          <p className="text-xs text-muted-foreground min-w-0 line-clamp-1">
                            {bank.description}
                          </p>
                        )}
                        <div className="flex items-center gap-1.5 text-xs text-muted-foreground mt-2 border-t border-border pt-2 w-full">
                          <HelpCircle aria-hidden="true" className="size-3.5" />
                          <span>{bank.questions?.length || 0} câu hỏi</span>
                        </div>
                      </Button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Right Panel - Bank Questions list */}
            <div className="lg:col-span-8">
              {!selectedBank ? (
                <div className="py-20 text-center bg-card rounded-3xl border border-border p-8 space-y-4">
                  <FolderOpen
                    aria-hidden="true"
                    className="size-16 mx-auto text-muted-foreground/40"
                  />
                  <div>
                    <h3 className="text-base font-bold text-foreground">Chưa chọn bộ câu hỏi</h3>
                    <p className="text-xs text-muted-foreground mt-1 max-w-sm mx-auto">
                      Vui lòng chọn một bộ câu hỏi ở danh sách bên trái hoặc tạo bộ mới để bắt đầu
                      quản lý danh sách câu hỏi.
                    </p>
                  </div>
                </div>
              ) : (
                <div className="space-y-6">
                  {/* Selected Bank Banner */}
                  <Surface
                    variant="low"
                    shape="2xl"
                    className="p-6 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h2 className="text-lg font-black text-foreground">{selectedBank.title}</h2>
                        {selectedBank.linkedQuizCount > 0 && (
                          <Badge variant="primary" size="sm">
                            {`Đang gắn với ${selectedBank.linkedQuizCount} bài kiểm tra`}
                          </Badge>
                        )}
                      </div>
                      {selectedBank.description && (
                        <p className="text-xs text-muted-foreground">{selectedBank.description}</p>
                      )}
                      <div className="flex items-center gap-3 flex-wrap text-xs pt-1">
                        <span className="font-bold text-primary">
                          {"Tổng số câu hỏi:"} {selectedBank.questions?.length || 0}
                        </span>
                        <span className="text-muted-foreground">
                          {"Dễ:"}{" "}
                          <strong className="text-foreground">
                            {selectedBank.questions?.filter((q) => q.difficulty === "EASY")
                              .length || 0}
                          </strong>
                          {" · TB:"}{" "}
                          <strong className="text-foreground">
                            {selectedBank.questions?.filter((q) => q.difficulty === "MEDIUM")
                              .length || 0}
                          </strong>
                          {" · Khó:"}{" "}
                          <strong className="text-foreground">
                            {selectedBank.questions?.filter((q) => q.difficulty === "HARD")
                              .length || 0}
                          </strong>
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <Link
                        href={`/studio/courses/${courseId}/question-bank/import?bankId=${encodeURIComponent(selectedBank.id)}`}
                        className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl font-bold text-xs border border-primary/30 bg-primary/10 text-primary hover:bg-primary/15 transition-colors"
                      >
                        <Sparkles aria-hidden="true" className="size-3.5" />
                        <span>{"Nhập bằng AI"}</span>
                      </Link>
                      <Button
                        variant="filled"
                        size="sm"
                        onClick={handleOpenAddQuestionDrawer}
                        className="px-4 py-2.5 font-bold text-xs shadow-md gap-1.5"
                      >
                        <Plus aria-hidden="true" className="size-4" />
                        <span>{"Thêm câu hỏi"}</span>
                      </Button>
                      <ButtonPrimitive
                        type="button"
                        onClick={() => setDeletingBank(selectedBank)}
                        className="inline-flex items-center justify-center gap-1.5 h-9 px-3.5 rounded-full border border-destructive/25 bg-destructive/10 text-destructive hover:bg-destructive/15 active:bg-destructive/20 text-xs font-semibold transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <Trash2 aria-hidden="true" className="size-3.5" />
                        <span>{"Xóa bộ"}</span>
                      </ButtonPrimitive>
                    </div>
                  </Surface>

                  {/* Questions List */}
                  {!selectedBank.questions || selectedBank.questions.length === 0 ? (
                    <div className="py-16 text-center bg-card rounded-3xl border border-dashed border-border text-muted-foreground p-8 space-y-3">
                      <HelpCircle
                        aria-hidden="true"
                        className="size-10 mx-auto text-muted-foreground/50"
                      />
                      <p className="text-sm font-semibold">
                        {
                          "Kho đề này chưa có câu hỏi nào. Hãy thêm thủ công hoặc nhập nhanh bằng AI!"
                        }
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-4">
                      {selectedBank.questions.map((q, idx) => (
                        <Surface key={q.id} variant="low" shape="2xl" className="p-5 space-y-3">
                          <div className="flex items-center justify-between flex-wrap gap-2">
                            <div className="flex items-center gap-2">
                              <span className="text-xs font-extrabold text-muted-foreground">
                                CÂU HỎI {idx + 1}
                              </span>
                              {q.topic && (
                                <Badge variant="muted" size="sm">
                                  {q.topic}
                                </Badge>
                              )}
                            </div>

                            <div className="flex items-center gap-2">
                              <Badge
                                variant={
                                  q.difficulty === "EASY"
                                    ? "success"
                                    : q.difficulty === "MEDIUM"
                                      ? "warning"
                                      : "destructive"
                                }
                                size="sm"
                              >
                                {q.difficulty === "EASY"
                                  ? "Dễ"
                                  : q.difficulty === "MEDIUM"
                                    ? "Trung bình"
                                    : "Khó"}
                              </Badge>
                              <Badge variant="outlined" size="sm" className="font-mono text-xs">
                                {q.questionType}
                              </Badge>

                              <div className="flex items-center gap-1 border-l border-border pl-2">
                                <IconButton
                                  variant="standard"
                                  size="xs"
                                  onClick={() => handleOpenEditQuestionDrawer(q)}
                                  className="text-muted-foreground hover:text-primary"
                                  title="Sửa"
                                  aria-label="Chỉnh sửa câu hỏi"
                                >
                                  <Pencil aria-hidden="true" className="size-3.5" />
                                </IconButton>
                                <IconButton
                                  variant="standard"
                                  size="xs"
                                  onClick={() => setDeletingQuestionId(q.id)}
                                  className="text-muted-foreground hover:text-destructive"
                                  title="Xoá"
                                  aria-label="Xóa câu hỏi"
                                >
                                  <Trash2 aria-hidden="true" className="size-3.5" />
                                </IconButton>
                              </div>
                            </div>
                          </div>

                          <p className="text-sm font-bold text-foreground whitespace-pre-wrap">
                            {q.text}
                          </p>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2">
                            {q.options?.map((opt, oIdx) => (
                              <div
                                key={opt.id || oIdx}
                                className={`flex items-center gap-2.5 p-3 rounded-xl border text-xs ${
                                  opt.isCorrect
                                    ? "bg-success/10 border-success/30 text-success font-bold"
                                    : "bg-muted/50 border-border text-muted-foreground"
                                }`}
                              >
                                {opt.isCorrect ? (
                                  <span className="size-5 rounded-full bg-success text-success-foreground flex items-center justify-center font-bold text-xs shadow-xs flex-shrink-0">
                                    <Check className="size-3" aria-hidden="true" />
                                  </span>
                                ) : (
                                  <span className="size-5 rounded-full bg-muted border border-border flex items-center justify-center font-bold text-xs text-muted-foreground flex-shrink-0">
                                    {String.fromCharCode(65 + oIdx)}
                                  </span>
                                )}
                                <span className="flex-1">{opt.optionText}</span>
                              </div>
                            ))}
                          </div>

                          {q.explanation && (
                            <div className="mt-3 p-3.5 rounded-xl bg-card border border-border text-xs text-muted-foreground flex items-start gap-2">
                              <Info
                                aria-hidden="true"
                                className="size-4 text-primary mt-0.5 flex-shrink-0"
                              />
                              <div>
                                <span className="font-bold text-foreground block mb-0.5">
                                  Lời giải thích:
                                </span>
                                {q.explanation}
                              </div>
                            </div>
                          )}
                        </Surface>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        )}
      </main>

      {/* --- Modal Create Bank --- */}
      <Dialog open={showCreateBankModal} onOpenChange={(open) => setShowCreateBankModal(open)}>
        <Dialog.Content size="md">
          <Dialog.Header>
            <Dialog.Title>{"Tạo bộ câu hỏi mới"}</Dialog.Title>
          </Dialog.Header>
          <form onSubmit={handleCreateBank} className="space-y-4 pt-2">
            <Input
              label="Tên bộ câu hỏi *"
              required
              value={newBankTitle}
              onChange={(e) => setNewBankTitle(e.target.value)}
              placeholder="Ví dụ: Bộ câu hỏi Tuần 1: Khái niệm AI"
              aria-label="Tên bộ câu hỏi"
              spellCheck={false}
              className="font-semibold"
            />

            <div>
              <label className="block text-xs font-bold text-muted-foreground uppercase tracking-wider mb-1.5">
                {"Phân loại bộ câu hỏi"}
              </label>
              <Select
                value={newBankCategory}
                onValueChange={(val) => {
                  if (val) setNewBankCategory(val as string);
                }}
              >
                <Select.Trigger className="w-full">
                  <Select.Value placeholder="Chọn phân loại Kho">
                    {newBankCategory === "PRACTICE"
                      ? "Luyện tập (PRACTICE)"
                      : newBankCategory === "MODULE_EXAM"
                        ? "Bài thi Tuần (MODULE_EXAM)"
                        : newBankCategory === "FINAL_EXAM"
                          ? "Bài thi Cuối khóa (FINAL_EXAM)"
                          : newBankCategory}
                  </Select.Value>
                </Select.Trigger>
                <Select.Content>
                  <Select.Item value="PRACTICE">{"Luyện tập (PRACTICE)"}</Select.Item>
                  <Select.Item value="MODULE_EXAM">{"Bài thi Tuần (MODULE_EXAM)"}</Select.Item>
                  <Select.Item value="FINAL_EXAM">{"Bài thi Cuối khóa (FINAL_EXAM)"}</Select.Item>
                </Select.Content>
              </Select>
            </div>

            <Textarea
              label="Mô tả"
              rows={3}
              value={newBankDesc}
              onChange={(e) => setNewBankDesc(e.target.value)}
              placeholder="Mô tả tóm tắt nội dung các câu hỏi trong kho này…"
              className="p-2.5 rounded-xl bg-card text-sm"
            />

            <Dialog.Footer className="pt-4 border-t border-border">
              <Button
                type="button"
                variant="text"
                size="sm"
                onClick={() => setShowCreateBankModal(false)}
                className="rounded-xl text-xs font-bold"
              >
                {"Hủy"}
              </Button>
              <Button
                type="submit"
                variant="filled"
                size="sm"
                disabled={creatingBank}
                className="text-xs font-bold"
              >
                {"Xác nhận tạo Kho"}
              </Button>
            </Dialog.Footer>
          </form>
        </Dialog.Content>
      </Dialog>

      {/* --- Unified Shared QuestionEditorDrawer (Add / Edit Question) --- */}
      <QuestionEditorDrawer
        key={editingQuestionId ?? (editorDrawerOpen ? "new-open" : "closed")}
        open={editorDrawerOpen}
        onOpenChange={(open) => {
          setEditorDrawerOpen(open);
          if (!open) setEditingQuestionId(null);
        }}
        title={editingQuestionId ? "Chỉnh sửa câu hỏi" : "Thêm câu hỏi mới"}
        subtitle={selectedBank ? `Bộ câu hỏi: ${selectedBank.title}` : undefined}
        initialValue={editorInitialValue}
        isSubmitting={submittingQuestion}
        submitLabel={editingQuestionId ? "Lưu thay đổi" : "Lưu câu hỏi"}
        onSubmit={handleSaveQuestionFromDrawer}
      />

      {/* --- Delete Question Bank Confirmation --- */}
      <Dialog
        open={deletingBank !== null}
        onOpenChange={(open: boolean) => {
          if (!open) setDeletingBank(null);
        }}
      >
        <Dialog.Content>
          <Dialog.Header>
            <Dialog.Icon icon={<Trash2 className="size-6 text-error" aria-hidden="true" />} />
            <Dialog.Title>{"Xác nhận xóa bộ câu hỏi"}</Dialog.Title>
            <Dialog.Description>
              {deletingBank
                ? `Bạn có chắc chắn muốn xóa bộ câu hỏi "${deletingBank.title}" cùng toàn bộ ${deletingBank.questions?.length || 0} câu hỏi bên trong không? Thao tác này không thể hoàn tác.`
                : ""}
            </Dialog.Description>
          </Dialog.Header>
          <Dialog.Footer>
            <Button
              variant="text"
              size="sm"
              onClick={() => setDeletingBank(null)}
              disabled={deleteBankMutation.isPending}
            >
              {"Hủy"}
            </Button>
            <Button
              variant="destructive"
              size="sm"
              onClick={handleDeleteBank}
              disabled={deleteBankMutation.isPending}
            >
              {deleteBankMutation.isPending ? "Đang xóa…" : "Xóa bộ câu hỏi"}
            </Button>
          </Dialog.Footer>
        </Dialog.Content>
      </Dialog>

      {/* --- Delete Question Confirmation --- */}
      <Dialog
        open={deletingQuestionId !== null}
        onOpenChange={(open: boolean) => {
          if (!open) setDeletingQuestionId(null);
        }}
      >
        <Dialog.Content>
          <Dialog.Header>
            <Dialog.Icon icon={<Trash2 className="size-6 text-error" aria-hidden="true" />} />
            <Dialog.Title>{"Xác nhận xóa câu hỏi"}</Dialog.Title>
            <Dialog.Description>
              {"Bạn có chắc chắn muốn xóa câu hỏi này không? Thao tác này không thể hoàn tác."}
            </Dialog.Description>
          </Dialog.Header>
          <Dialog.Footer>
            <Button
              variant="text"
              size="sm"
              onClick={() => setDeletingQuestionId(null)}
              disabled={deleteQuestionMutation.isPending}
            >
              {"Hủy"}
            </Button>
            <Button
              variant="filled"
              className="bg-error text-on-error hover:bg-destructive-hover active:bg-destructive-active"
              size="sm"
              onClick={handleDeleteQuestion}
              disabled={deleteQuestionMutation.isPending}
            >
              {"Xóa"}
            </Button>
          </Dialog.Footer>
        </Dialog.Content>
      </Dialog>
    </div>
  );
}

export default function QuestionBankPage({ params }: { params: Promise<{ courseId: string }> }) {
  return (
    <Suspense
      fallback={
        <div className="p-8 text-center text-muted-foreground animate-pulse">
          Đang tải bộ câu hỏi…
        </div>
      }
    >
      <QuestionBankContent params={params} />
    </Suspense>
  );
}
