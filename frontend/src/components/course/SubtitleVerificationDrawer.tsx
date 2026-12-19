"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { create } from "@bufbuild/protobuf";
import {
  CatalogService,
  SubtitleCueSchema,
  SubtitleVerificationStatus,
} from "@/gen/catalog/v1/catalog_pb";
import { cn } from "@/lib/utils";
import { getRpcClient } from "@/lib/connect_client";
import { parseVTT, type VTTCue } from "@/lib/vtt_parser";
import {
  formatCueTimestamp,
  protoTrackToItem,
  type SubtitleTrackItem,
} from "@/lib/subtitle_languages";
import {
  UniversalVideoPlayer,
  type UniversalVideoRef,
} from "@/components/player/UniversalVideoPlayer";
import { Dialog } from "@/components/ui/Dialog";
import { Button, ButtonPrimitive } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Textarea } from "@/components/ui/Textarea";
import { Badge } from "@/components/ui/Badge";
import { useToast } from "@/components/ui/Toast";
import { CheckCircle2, Download, Play, Replace, Search, Languages } from "lucide-react";

interface SubtitleVerificationDrawerProps {
  courseId: string;
  videoUrl: string;
  track: SubtitleTrackItem | null;
  referenceTrack?: SubtitleTrackItem | null;
  isOpen: boolean;
  onClose: () => void;
  onVerified: (updatedTrack: SubtitleTrackItem) => void;
}

export function SubtitleVerificationDrawer({
  courseId,
  videoUrl,
  track,
  referenceTrack,
  isOpen,
  onClose,
  onVerified,
}: SubtitleVerificationDrawerProps) {
  const toast = useToast();
  const toastRef = useRef(toast);
  useEffect(() => {
    toastRef.current = toast;
  }, [toast]);
  const playerRef = useRef<UniversalVideoRef | null>(null);

  const [cues, setCues] = useState<VTTCue[]>([]);
  const [referenceCues, setReferenceCues] = useState<VTTCue[]>([]);
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [downloadingVtt, setDownloadingVtt] = useState(false);
  const [findText, setFindText] = useState("");
  const [replaceText, setReplaceText] = useState("");

  const isSideBySide = Boolean(
    track && referenceTrack && !track.isDefault && referenceTrack.vttUrl,
  );
  const mainVttUrl = track?.vttUrl ?? "";
  const refVttUrl = isSideBySide ? (referenceTrack?.vttUrl ?? "") : "";
  const activeLoadKey = isOpen && mainVttUrl ? `${mainVttUrl}|${refVttUrl}` : null;
  const loading = Boolean(activeLoadKey && loadedKey !== activeLoadKey);

  useEffect(() => {
    if (!activeLoadKey || !mainVttUrl) {
      return;
    }
    let active = true;

    const loadMain = fetch(mainVttUrl)
      .then((res) => {
        if (!res.ok) throw new Error("Không thể tải tệp phụ đề .VTT từ máy chủ.");
        return res.text();
      })
      .then((text) => parseVTT(text));

    const loadRef = refVttUrl
      ? fetch(refVttUrl)
          .then((res) => (res.ok ? res.text() : ""))
          .then((text) => (text ? parseVTT(text) : []))
          .catch(() => [] as VTTCue[])
      : Promise.resolve([] as VTTCue[]);

    Promise.all([loadMain, loadRef])
      .then(([mainParsed, refParsed]) => {
        if (!active) return;
        setCues(mainParsed);
        setReferenceCues(refParsed);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setCues([]);
        setReferenceCues([]);
        const msg = err instanceof Error ? err.message : "Lỗi tải tệp phụ đề.";
        toastRef.current.error(msg);
      })
      .finally(() => {
        if (active) setLoadedKey(activeLoadKey);
      });

    return () => {
      active = false;
    };
  }, [activeLoadKey, mainVttUrl, refVttUrl]);

  const matchCount = useMemo(() => {
    const query = findText.trim();
    if (!query) return 0;
    const lowered = query.toLowerCase();
    return cues.reduce((acc, cue) => acc + (cue.text.toLowerCase().includes(lowered) ? 1 : 0), 0);
  }, [cues, findText]);

  const handleReplaceAll = () => {
    const query = findText.trim();
    if (!query) return;
    const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const regex = new RegExp(escaped, "gi");
    let replaced = 0;
    const nextCues = cues.map((cue) => {
      if (!regex.test(cue.text)) return cue;
      replaced += 1;
      regex.lastIndex = 0;
      return { ...cue, text: cue.text.replace(regex, replaceText) };
    });
    if (replaced > 0) {
      setCues(nextCues);
      toast.success(`Đã thay thế trong ${replaced} câu thoại.`);
    } else {
      toast.info("Không tìm thấy cụm từ phù hợp để thay thế.");
    }
  };

  const handleSeek = (seconds: number) => {
    playerRef.current?.seekTo(seconds);
    playerRef.current?.play();
  };

  const handleSaveAndVerify = async () => {
    if (!track || cues.length === 0) {
      toast.error("Danh sách câu thoại đang trống.");
      return;
    }
    setSaving(true);
    try {
      const client = getRpcClient(CatalogService);
      const res = await client.saveVerifiedSubtitleCues({
        courseId,
        language: track.language,
        label: track.label,
        source: track.source,
        isDefault: track.isDefault,
        isVisible: track.isVisible,
        currentContentVersion: track.contentVersion,
        sourceVersion:
          !track.isDefault && referenceTrack ? referenceTrack.contentVersion : track.sourceVersion,
        cues: cues.map((c) =>
          create(SubtitleCueSchema, {
            startSeconds: c.startTime,
            endSeconds: c.endTime,
            text: c.text,
          }),
        ),
      });
      if (res.track) {
        onVerified(protoTrackToItem(res.track));
        toast.success(`Đã lưu và xác nhận kiểm duyệt phụ đề ${track.label}!`);
        onClose();
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Lưu phụ đề thất bại.";
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  };

  const handleDownloadVtt = async () => {
    if (!track?.vttUrl || downloadingVtt) return;
    setDownloadingVtt(true);
    try {
      const response = await fetch(track.vttUrl);
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      const blob = await response.blob();
      const objectUrl = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = objectUrl;
      anchor.download = `subtitle_${track.language}.vtt`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(objectUrl);
    } catch (err: unknown) {
      console.error("Download VTT failed:", err);
      toast.error("Không thể tải tệp phụ đề .VTT. Vui lòng thử lại.");
    } finally {
      setDownloadingVtt(false);
    }
  };

  if (!track) return null;

  return (
    <Dialog open={isOpen} allowCopilot={false} onOpenChange={(open) => !open && onClose()}>
      <Dialog.Content size="2xl" className="max-w-7xl w-[96vw] h-[90dvh]">
        <Dialog.Header className="shrink-0">
          <div className="flex flex-wrap items-center justify-between gap-2 pr-10">
            <div>
              <Dialog.Title className="flex items-center gap-2">
                <Languages className="size-4.5 text-primary" aria-hidden="true" />
                Kiểm duyệt & Chỉnh sửa Phụ đề: {track.label} ({track.language.toUpperCase()})
              </Dialog.Title>
              <Dialog.Description className="mt-0.5">
                {isSideBySide
                  ? `Chế độ đối chiếu 2 cột: Cột trái là bản gốc ${referenceTrack?.label} (chỉ đọc), cột phải cho phép sửa trực tiếp.`
                  : "Nhấn vào mốc thời gian để nghe lại đoạn video tương ứng và chỉnh sửa lỗi thuật ngữ chuyên ngành."}
              </Dialog.Description>
            </div>
            <div className="flex items-center gap-2">
              <Badge
                variant={
                  track.verificationStatus === SubtitleVerificationStatus.VERIFIED
                    ? "success"
                    : "warning"
                }
              >
                {track.verificationStatus === SubtitleVerificationStatus.VERIFIED
                  ? "Đã kiểm duyệt"
                  : track.verificationStatus === SubtitleVerificationStatus.OUTDATED
                    ? "Bản gốc đã đổi"
                    : "Chưa kiểm duyệt"}
              </Badge>
              {track.vttUrl && (
                <ButtonPrimitive
                  type="button"
                  onClick={handleDownloadVtt}
                  disabled={downloadingVtt}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-2.5 py-1.5 text-xs font-semibold text-foreground hover:bg-surface-container-high transition-colors cursor-pointer disabled:opacity-50 disabled:pointer-events-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <Download className="size-3.5" aria-hidden="true" />
                  {downloadingVtt ? "Đang tải…" : "Tải .VTT"}
                </ButtonPrimitive>
              )}
            </div>
          </div>
        </Dialog.Header>

        {/* Split-pane workspace: Left pinned large video + Find/Replace, Right independently scrollable cues */}
        <div className="flex-1 min-h-0 overflow-hidden py-4">
          <div className="h-full min-h-0 grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Pinned Left Panel: Large Video Player + Find & Replace */}
            <div
              className={cn(
                isSideBySide ? "lg:col-span-5" : "lg:col-span-6",
                "flex flex-col gap-3 shrink-0 lg:overflow-y-auto",
              )}
            >
              {videoUrl ? (
                <div className="w-full aspect-video rounded-2xl overflow-hidden bg-black border border-border shadow-xs shrink-0">
                  <UniversalVideoPlayer
                    ref={playerRef}
                    videoUrl={videoUrl}
                    captionUrl={track.vttUrl}
                    title={`Xem trước phụ đề ${track.label}`}
                  />
                </div>
              ) : null}

              <div className="rounded-xl border border-border bg-surface-container-low/40 p-3.5 space-y-3 shrink-0">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                    <Replace className="size-3.5 text-primary" aria-hidden="true" />
                    Tìm & thay thế hàng loạt
                  </span>
                  {findText.trim() ? <Badge variant="muted">{matchCount} câu khớp</Badge> : null}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <Input
                    value={findText}
                    onChange={(e) => setFindText(e.target.value)}
                    placeholder="Từ bị sai (VD: đốc cơ)..."
                    aria-label="Từ cần tìm"
                    className="w-full"
                  />
                  <Input
                    value={replaceText}
                    onChange={(e) => setReplaceText(e.target.value)}
                    placeholder="Thay bằng (VD: Docker)..."
                    aria-label="Từ thay thế"
                    className="w-full"
                  />
                </div>
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs text-muted-foreground">
                    Tổng cộng <strong className="text-foreground">{cues.length}</strong> câu thoại ·{" "}
                    <strong className="text-foreground">v{track.contentVersion}</strong>
                  </p>
                  <Button
                    type="button"
                    variant="tonal"
                    size="sm"
                    disabled={!findText.trim()}
                    onClick={handleReplaceAll}
                    className="shrink-0"
                  >
                    <Search className="size-3.5 mr-1.5" aria-hidden="true" />
                    Thay hết
                  </Button>
                </div>
              </div>
            </div>

            {/* Independently Scrollable Right Panel: Subtitle Cues */}
            <div
              className={cn(
                isSideBySide ? "lg:col-span-7" : "lg:col-span-6",
                "flex flex-col min-h-0 overflow-hidden",
              )}
            >
              {isSideBySide && cues.length > 0 && (
                <div className="grid grid-cols-12 gap-3 px-2 pb-2 text-xs font-bold uppercase tracking-wider text-muted-foreground shrink-0">
                  <div className="col-span-3 sm:col-span-2">Mốc giờ</div>
                  <div className="col-span-9 sm:col-span-5">Bản gốc ({referenceTrack?.label})</div>
                  <div className="col-span-12 sm:col-span-5">Bản dịch ({track.label})</div>
                </div>
              )}

              <div className="flex-1 min-h-0 overflow-y-auto pr-1 space-y-2">
                {loading ? (
                  <div className="py-10 text-center text-xs text-muted-foreground">
                    Đang tải nội dung câu thoại từ máy chủ...
                  </div>
                ) : cues.length === 0 ? (
                  <div className="py-10 text-center text-xs text-muted-foreground rounded-xl border border-dashed border-border">
                    Không đọc được câu thoại nào từ tệp .VTT hiện tại.
                  </div>
                ) : (
                  cues.map((cue, idx) => {
                    const refCue = referenceCues[idx];
                    return (
                      <div
                        key={`${cue.startTime}-${idx}`}
                        className="grid grid-cols-12 gap-3 items-start rounded-xl border border-border bg-card p-2.5"
                      >
                        <div className="col-span-3 sm:col-span-2 flex flex-col gap-1">
                          <Button
                            type="button"
                            variant="outlined"
                            size="xs"
                            onClick={() => handleSeek(cue.startTime)}
                            className="justify-start"
                            aria-label={`Nghe đoạn ${formatCueTimestamp(cue.startTime)}`}
                          >
                            <Play
                              className="size-3 mr-1 text-primary shrink-0"
                              aria-hidden="true"
                            />
                            <span className="font-mono">{formatCueTimestamp(cue.startTime)}</span>
                          </Button>
                          <span className="text-xs font-mono text-muted-foreground pl-1">
                            → {formatCueTimestamp(cue.endTime)}
                          </span>
                        </div>

                        {isSideBySide ? (
                          <>
                            <div className="col-span-9 sm:col-span-5 rounded-lg bg-surface-container-low/70 px-3 py-2 text-xs text-muted-foreground leading-relaxed">
                              {refCue?.text || "(Không có câu tương ứng)"}
                            </div>
                            <div className="col-span-12 sm:col-span-5">
                              <Textarea
                                rows={2}
                                value={cue.text}
                                onChange={(e) => {
                                  const nextVal = e.target.value;
                                  setCues((prev) =>
                                    prev.map((item, i) =>
                                      i === idx ? { ...item, text: nextVal } : item,
                                    ),
                                  );
                                }}
                                aria-label={`Nội dung câu ${idx + 1}`}
                                className="w-full"
                              />
                            </div>
                          </>
                        ) : (
                          <div className="col-span-9 sm:col-span-10">
                            <Textarea
                              rows={2}
                              value={cue.text}
                              onChange={(e) => {
                                const nextVal = e.target.value;
                                setCues((prev) =>
                                  prev.map((item, i) =>
                                    i === idx ? { ...item, text: nextVal } : item,
                                  ),
                                );
                              }}
                              aria-label={`Nội dung câu ${idx + 1}`}
                              className="w-full"
                            />
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        </div>

        <Dialog.Footer className="flex items-center justify-end gap-2 shrink-0">
          <Button type="button" variant="outlined" size="sm" onClick={onClose} disabled={saving}>
            Đóng
          </Button>
          <Button
            type="button"
            variant="filled"
            size="sm"
            onClick={handleSaveAndVerify}
            disabled={saving || loading || cues.length === 0}
          >
            <CheckCircle2 className="size-4 mr-1.5" aria-hidden="true" />
            {saving ? "Đang lưu & xác nhận..." : "Lưu & Xác nhận kiểm duyệt"}
          </Button>
        </Dialog.Footer>
      </Dialog.Content>
    </Dialog>
  );
}
