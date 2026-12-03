"use client";

import { useMemo, useRef, useState } from "react";
import {
  Columns2,
  Edit3,
  Eye,
  FileText,
  FileUp,
  Loader2,
  Maximize2,
  Minimize2,
} from "lucide-react";
import { renderMarkdown } from "@/components/ai/AIChatMarkdownRenderer";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { Textarea } from "@/components/ui/Textarea";
import { ToggleGroup } from "@/components/ui/ToggleGroup";
import { useToast } from "@/components/ui/Toast";
import { CatalogService, type DocumentImportStats } from "@/gen/catalog/v1/catalog_pb";
import { getRpcClient } from "@/lib/connect_client";
import { useDebouncedValue } from "@/lib/hooks/useDebouncedValue";
import { useIsMobile } from "@/lib/hooks/useIsMobile";
import { cn } from "@/lib/utils";

const MAX_DOCUMENT_SIZE_BYTES = 10 * 1024 * 1024; // 10MB
const ACCEPTED_DOC_EXTENSIONS = [".docx", ".pdf"] as const;
const ACCEPT_ATTRIBUTE =
  ".docx,.pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/pdf";

type ViewMode = "split" | "edit" | "preview";

interface PendingImportData {
  filename: string;
  markdown: string;
  warnings: string[];
  stats?: DocumentImportStats;
}

export interface MarkdownDocumentEditorProps {
  id: string;
  courseId: string;
  value: string;
  onChange: (nextValue: string) => void;
  label: string;
  placeholder?: string;
  emptyPreviewText?: string;
  enableDocumentImport?: boolean;
}

function getWordCount(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

function formatStatsSummary(stats?: DocumentImportStats): string | undefined {
  if (!stats) return undefined;
  const parts: string[] = [stats.detectedFormat.toUpperCase()];
  if (stats.pageCount > 0) {
    parts.push(`${stats.pageCount} trang`);
  }
  parts.push(`${stats.wordCount.toLocaleString("vi-VN")} từ`);
  return parts.join(" • ");
}

export function MarkdownDocumentEditor({
  id,
  courseId,
  value,
  onChange,
  label,
  placeholder = "# Tiêu đề chính\n\nNhập nội dung bài đọc bằng Markdown hoặc kéo thả / chọn tệp Word (.docx) hoặc PDF văn bản chuẩn...",
  emptyPreviewText = "Xem trước nội dung sẽ hiển thị tại đây khi bạn nhập hoặc tải tài liệu lên…",
  enableDocumentImport = true,
}: MarkdownDocumentEditorProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const toast = useToast();
  const isMobile = useIsMobile();

  const [viewMode, setViewMode] = useState<ViewMode>("split");
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [pendingImport, setPendingImport] = useState<PendingImportData | null>(null);

  const debouncedValue = useDebouncedValue(value, 280);
  const wordCount = useMemo(() => getWordCount(value), [value]);

  const effectiveViewMode: ViewMode = isMobile && viewMode === "split" ? "edit" : viewMode;

  const applyImportedDocument = (data: PendingImportData, mode: "replace" | "append") => {
    const nextMarkdown =
      mode === "append" && value.trim().length > 0
        ? `${value.trimEnd()}\n\n---\n\n${data.markdown}`
        : data.markdown;
    onChange(nextMarkdown);
    setPendingImport(null);
    if (isMobile) {
      setViewMode("preview");
    }

    const summary = formatStatsSummary(data.stats);
    toast.success(
      mode === "append"
        ? `Đã chèn nội dung từ "${data.filename}"`
        : `Đã tải tệp "${data.filename}" sang Markdown`,
      {
        description: summary
          ? `${summary} — bạn có thể xem trước và chỉnh sửa tiếp trước khi lưu.`
          : "Bạn có thể xem trước và chỉnh sửa tiếp trước khi lưu.",
      },
    );

    if (data.warnings.length > 0) {
      toast.warning("Lưu ý sau khi chuyển đổi tài liệu", {
        description: data.warnings.join(" "),
        timeout: 7000,
      });
    }
  };

  const handleFileSelect = async (file: File) => {
    const lowerName = file.name.toLowerCase();
    if (lowerName.endsWith(".doc")) {
      toast.error(
        "Định dạng Word cũ (.doc) chưa được hỗ trợ. Vui lòng lưu lại tệp dưới dạng .docx.",
      );
      return;
    }

    const hasValidExt = ACCEPTED_DOC_EXTENSIONS.some((ext) => lowerName.endsWith(ext));
    if (!hasValidExt) {
      toast.error("Chỉ hỗ trợ nhập tệp Word (.docx) và PDF (.pdf) dạng văn bản chuẩn.");
      return;
    }

    if (file.size === 0) {
      toast.error("Tệp tải lên đang trống, không có dữ liệu để chuyển đổi.");
      return;
    }

    if (file.size > MAX_DOCUMENT_SIZE_BYTES) {
      toast.error("Dung lượng tệp tối đa là 10MB cho một bài đọc.");
      return;
    }

    setIsImporting(true);
    const loadingToastId = toast.loading(`Đang chuyển đổi "${file.name}" sang Markdown…`);
    try {
      const arrayBuffer = await file.arrayBuffer();
      const client = getRpcClient(CatalogService);
      const response = await client.importDocumentToMarkdown({
        courseId,
        filename: file.name,
        fileBytes: new Uint8Array(arrayBuffer),
      });

      const imported: PendingImportData = {
        filename: file.name,
        markdown: response.markdown,
        warnings: [...response.warnings],
        stats: response.stats,
      };

      toast.dismiss(loadingToastId);
      if (value.trim().length > 0) {
        setPendingImport(imported);
      } else {
        applyImportedDocument(imported, "replace");
      }
    } catch (err: unknown) {
      toast.dismiss(loadingToastId);
      const rawMsg =
        err instanceof Error ? err.message : "Không thể chuyển đổi tài liệu sang Markdown.";
      const cleanMsg = rawMsg.replace(/^\[[a-z_]+\]\s*/i, "");
      toast.error(cleanMsg);
    } finally {
      setIsImporting(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    if (!enableDocumentImport || isImporting) return;
    const droppedFile = e.dataTransfer.files?.[0];
    if (droppedFile) {
      void handleFileSelect(droppedFile);
    }
  };

  const handleModeChange = (nextValues: readonly string[]) => {
    const selected = nextValues[0] as ViewMode | undefined;
    if (selected) {
      setViewMode(selected);
    }
  };

  const renderWorkspace = (fullscreenMode: boolean) => (
    <div
      className={cn("flex flex-col gap-3", fullscreenMode ? "flex-1 min-h-0 h-full" : "")}
      onDragOver={(e) => {
        if (!enableDocumentImport || isImporting) return;
        e.preventDefault();
        setIsDragging(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setIsDragging(false);
        }
      }}
      onDrop={handleDrop}
    >
      {/* Hidden File Input */}
      {enableDocumentImport && (
        <input
          ref={fileInputRef}
          type="file"
          accept={ACCEPT_ATTRIBUTE}
          disabled={isImporting}
          onChange={(e) => {
            const selected = e.target.files?.[0];
            if (selected) {
              void handleFileSelect(selected);
            }
          }}
          className="hidden"
        />
      )}

      {/* Compact Unified Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 flex-wrap">
          <label
            htmlFor={fullscreenMode ? `${id}-fullscreen` : id}
            className="text-xs font-bold text-foreground uppercase tracking-wider flex items-center gap-1.5"
          >
            <FileText className="w-3.5 h-3.5 text-primary" aria-hidden="true" />
            <span>{label}</span>
          </label>
          <Badge variant="muted" size="sm">
            {wordCount.toLocaleString("vi-VN")} từ • {value.length.toLocaleString("vi-VN")} ký tự
          </Badge>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {enableDocumentImport && (
            <Button
              type="button"
              variant="tonal"
              size="xs"
              disabled={isImporting}
              onClick={() => fileInputRef.current?.click()}
              title="Hỗ trợ tệp Word (.docx) và PDF văn bản chuẩn tối đa 10MB (hoặc kéo thả trực tiếp vào khung soạn thảo)"
            >
              {isImporting ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                  <span>Đang tải tệp…</span>
                </>
              ) : (
                <>
                  <FileUp className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Nhập .docx / .pdf</span>
                </>
              )}
            </Button>
          )}

          <ToggleGroup
            variant="connected"
            size="xs"
            shape="square"
            colorStyle="outlined"
            value={effectiveViewMode}
            onValueChange={handleModeChange}
            aria-label="Chế độ hiển thị trình soạn thảo Markdown"
          >
            {!isMobile && (
              <ToggleGroup.Item
                type="button"
                value="split"
                icon={<Columns2 className="w-3.5 h-3.5" aria-hidden="true" />}
              >
                Chia đôi
              </ToggleGroup.Item>
            )}
            <ToggleGroup.Item
              type="button"
              value="edit"
              icon={<Edit3 className="w-3.5 h-3.5" aria-hidden="true" />}
            >
              Soạn thảo
            </ToggleGroup.Item>
            <ToggleGroup.Item
              type="button"
              value="preview"
              icon={<Eye className="w-3.5 h-3.5" aria-hidden="true" />}
            >
              Xem trước
            </ToggleGroup.Item>
          </ToggleGroup>

          <Button
            type="button"
            variant="outlined"
            size="xs"
            onClick={() => setIsFullscreen((prev) => !prev)}
            aria-label={fullscreenMode ? "Thu nhỏ trình soạn thảo" : "Mở rộng toàn màn hình"}
          >
            {fullscreenMode ? (
              <>
                <Minimize2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">Thu nhỏ</span>
              </>
            ) : (
              <>
                <Maximize2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">Mở rộng</span>
              </>
            )}
          </Button>
        </div>
      </div>

      {/* Large Editor & Preview Panes with Drag-Drop Overlay */}
      <div
        className={cn(
          "relative grid gap-4",
          effectiveViewMode === "split" ? "grid-cols-1 md:grid-cols-2" : "grid-cols-1",
          fullscreenMode ? "flex-1 min-h-0" : "h-[540px] sm:h-[600px]",
        )}
      >
        {isDragging && enableDocumentImport && (
          <div className="pointer-events-none absolute inset-0 z-10 rounded-xl border-2 border-dashed border-primary bg-primary/10 backdrop-blur-[1px] flex flex-col items-center justify-center gap-2 text-primary">
            <FileUp className="w-8 h-8" aria-hidden="true" />
            <p className="text-sm font-semibold">
              Thả tệp Word (.docx) hoặc PDF văn bản chuẩn vào đây
            </p>
            <p className="text-xs text-muted-foreground">
              Tối đa 10MB • PDF tối đa 40 trang (không hỗ trợ PDF scan)
            </p>
          </div>
        )}

        {(effectiveViewMode === "split" || effectiveViewMode === "edit") && (
          <div className="flex flex-col gap-1.5 min-h-0 h-full">
            <div className="text-[11px] text-muted-foreground font-bold uppercase tracking-wider flex items-center justify-between">
              <span className="flex items-center gap-1.5">
                <Edit3 className="w-3.5 h-3.5" aria-hidden="true" /> Soạn thảo Markdown
              </span>
              <span className="font-normal normal-case text-[11px]">
                Kéo thả .docx / .pdf vào đây • Hỗ trợ GFM, Bảng &amp; KaTeX
              </span>
            </div>
            <Textarea
              id={fullscreenMode ? `${id}-fullscreen` : id}
              value={value}
              onChange={(e) => onChange(e.target.value)}
              placeholder={placeholder}
              containerClassName="flex-1 min-h-0 flex flex-col space-y-0"
              className="w-full flex-1 h-full min-h-0 font-mono text-sm leading-relaxed p-4 shadow-2xs resize-none"
            />
          </div>
        )}

        {(effectiveViewMode === "split" || effectiveViewMode === "preview") && (
          <div className="flex flex-col gap-1.5 min-h-0 h-full">
            <div className="text-[11px] text-muted-foreground font-bold uppercase tracking-wider flex items-center gap-1.5">
              <Eye className="w-3.5 h-3.5" aria-hidden="true" /> Xem trước kết xuất
            </div>
            <div className="flex-1 min-h-0 p-5 rounded-xl border border-border bg-card text-sm overflow-y-auto prose prose-sm dark:prose-invert max-w-none">
              {debouncedValue.trim() ? (
                renderMarkdown(debouncedValue)
              ) : (
                <span className="text-muted-foreground italic text-sm">{emptyPreviewText}</span>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div className="space-y-3">
      {!isFullscreen && renderWorkspace(false)}

      {/* Fullscreen Expanded Editor Modal */}
      <Dialog open={isFullscreen} onOpenChange={setIsFullscreen}>
        <Dialog.Content
          size="full"
          showCloseButton={false}
          className="flex flex-col bg-background p-4 sm:p-6 gap-4"
        >
          <div className="flex items-center justify-between border-b border-border pb-3 shrink-0">
            <div>
              <Dialog.Title className="text-base font-bold text-foreground flex items-center gap-2">
                <FileText className="w-4 h-4 text-primary" aria-hidden="true" />
                <span>Trình soạn thảo mở rộng — {label}</span>
              </Dialog.Title>
              <Dialog.Description className="text-xs text-muted-foreground mt-0.5">
                Mọi chỉnh sửa được đồng bộ tức thì với biểu mẫu học liệu. Nhấn &ldquo;Xong &amp; Thu
                nhỏ&rdquo; khi hoàn tất biên tập.
              </Dialog.Description>
            </div>
            <Button type="button" variant="filled" size="xs" onClick={() => setIsFullscreen(false)}>
              <Minimize2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Xong &amp; Thu nhỏ</span>
            </Button>
          </div>
          <div className="flex-1 min-h-0 flex flex-col">{renderWorkspace(true)}</div>
        </Dialog.Content>
      </Dialog>

      {/* Replace vs Append Confirmation Dialog when editor already has content */}
      <Dialog
        open={Boolean(pendingImport)}
        onOpenChange={(open) => {
          if (!open) setPendingImport(null);
        }}
      >
        <Dialog.Content size="sm" className="p-6 rounded-2xl bg-card border border-border">
          <Dialog.Header>
            <Dialog.Title className="text-base font-bold text-foreground">
              Khung soạn thảo đang có sẵn nội dung
            </Dialog.Title>
            <Dialog.Description className="text-xs text-muted-foreground mt-1">
              Tệp <strong>{pendingImport?.filename}</strong> đã được chuyển đổi thành công (
              {pendingImport?.stats?.wordCount.toLocaleString("vi-VN") ?? 0} từ). Bạn muốn xử lý nội
              dung mới như thế nào?
            </Dialog.Description>
          </Dialog.Header>
          <div className="flex flex-col gap-2 pt-4">
            <Button
              type="button"
              variant="filled"
              size="sm"
              onClick={() => {
                if (pendingImport) applyImportedDocument(pendingImport, "replace");
              }}
              className="w-full"
            >
              Thay thế toàn bộ nội dung hiện tại
            </Button>
            <Button
              type="button"
              variant="tonal"
              size="sm"
              onClick={() => {
                if (pendingImport) applyImportedDocument(pendingImport, "append");
              }}
              className="w-full"
            >
              Chèn thêm vào cuối nội dung hiện tại
            </Button>
            <Button
              type="button"
              variant="text"
              size="sm"
              onClick={() => setPendingImport(null)}
              className="w-full"
            >
              Hủy bỏ
            </Button>
          </div>
        </Dialog.Content>
      </Dialog>
    </div>
  );
}
