"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  CatalogService,
  SubtitleJobStatus,
  SubtitleSource,
  SubtitleVerificationStatus,
} from "@/gen/catalog/v1/catalog_pb";
import { getRpcClient } from "@/lib/connect_client";
import {
  getSubtitleLanguageLabel,
  getSubtitleSourceLabel,
  getVerificationMeta,
  isYouTubeVideoUrl,
  protoTrackToItem,
  SUPPORTED_SUBTITLE_LANGUAGES,
  type SubtitleTrackItem,
} from "@/lib/subtitle_languages";
import { SubtitleVerificationDrawer } from "@/components/course/SubtitleVerificationDrawer";
import { Badge } from "@/components/ui/Badge";
import { Button, ButtonPrimitive } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import { Menu } from "@/components/ui/Menu";
import { Popover } from "@/components/ui/Popover";
import { Progress } from "@/components/ui/Progress";
import { Select } from "@/components/ui/Select";
import { Tabs } from "@/components/ui/Tabs";
import { useToast } from "@/components/ui/Toast";
import { cn } from "@/lib/utils";
import {
  AlertTriangle,
  Eye,
  EyeOff,
  Languages,
  MoreHorizontal,
  Pencil,
  Plus,
  Sparkles,
  Star,
  Trash2,
  Upload,
  X,
} from "lucide-react";

interface SubtitleTracksManagerProps {
  courseId: string;
  videoUrl: string;
  lessonTitle: string;
  tracks: SubtitleTrackItem[];
  onChange: (nextTracks: SubtitleTrackItem[]) => void;
}

type AddTabMode = "generate" | "translate" | "upload";

export function SubtitleTracksManager({
  courseId,
  videoUrl,
  lessonTitle,
  tracks,
  onChange,
}: SubtitleTracksManagerProps) {
  const toast = useToast();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [addPopoverOpen, setAddPopoverOpen] = useState(false);
  const [addTab, setAddTab] = useState<AddTabMode>("generate");
  const [genLanguage, setGenLanguage] = useState<string>("auto");
  const [uploadLanguage, setUploadLanguage] = useState<string>("vi");
  const [translateTargetLang, setTranslateTargetLang] = useState<string>("en");
  const [isUploadingFile, setIsUploadingFile] = useState(false);
  const [isStartingJob, setIsStartingJob] = useState(false);

  // Active async job polling state (shared for generation & translation)
  const [activeJobId, setActiveJobId] = useState<string | null>(null);
  const [jobProgress, setJobProgress] = useState<number>(0);
  const [jobMessage, setJobMessage] = useState<string>("");
  const [jobWarnings, setJobWarnings] = useState<string[]>([]);

  // Verification Drawer state
  const [verifyingTrack, setVerifyingTrack] = useState<SubtitleTrackItem | null>(null);

  const isYouTube = isYouTubeVideoUrl(videoUrl);

  const defaultTrack = useMemo(
    () => tracks.find((t) => t.isDefault) ?? tracks[0] ?? null,
    [tracks],
  );

  const availableTranslateTargets = useMemo(() => {
    const defaultLang = defaultTrack?.language || "";
    return SUPPORTED_SUBTITLE_LANGUAGES.filter((l) => l.code !== defaultLang);
  }, [defaultTrack?.language]);

  const effectiveTranslateTarget = availableTranslateTargets.some(
    (l) => l.code === translateTargetLang,
  )
    ? translateTargetLang
    : (availableTranslateTargets[0]?.code ?? "en");

  const tracksRef = useRef(tracks);
  const onChangeRef = useRef(onChange);
  useEffect(() => {
    tracksRef.current = tracks;
    onChangeRef.current = onChange;
  }, [tracks, onChange]);

  const upsertTrack = (incoming: SubtitleTrackItem) => {
    const currentTracks = tracksRef.current;
    const existingIdx = currentTracks.findIndex((t) => t.language === incoming.language);
    let next: SubtitleTrackItem[];

    if (existingIdx >= 0) {
      const existing = currentTracks[existingIdx];
      const keepDefault =
        existing.isDefault || incoming.isDefault || !currentTracks.some((t) => t.isDefault);
      next = currentTracks.map((t, idx) =>
        idx === existingIdx
          ? {
              ...incoming,
              isDefault: keepDefault,
              isVisible: keepDefault ? true : incoming.isVisible,
            }
          : keepDefault
            ? { ...t, isDefault: false }
            : t,
      );
    } else {
      const shouldBeDefault =
        currentTracks.length === 0 || incoming.isDefault || !currentTracks.some((t) => t.isDefault);
      next = [
        ...currentTracks.map((t) => (shouldBeDefault ? { ...t, isDefault: false } : t)),
        {
          ...incoming,
          isDefault: shouldBeDefault,
          isVisible: shouldBeDefault ? true : incoming.isVisible,
        },
      ];
    }

    // If default track contentVersion increased, mark older translated tracks as OUTDATED (BR-SUB-04)
    const activeDefault = next.find((t) => t.isDefault);
    if (activeDefault) {
      next = next.map((t) => {
        if (
          !t.isDefault &&
          t.source === SubtitleSource.AUTO_TRANSLATED &&
          t.sourceVersion > 0 &&
          t.sourceVersion < activeDefault.contentVersion
        ) {
          return { ...t, verificationStatus: SubtitleVerificationStatus.OUTDATED };
        }
        return t;
      });
    }

    onChangeRef.current(next);
  };

  // Poll active Redis subtitle job every 1.5s
  useEffect(() => {
    if (!activeJobId) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const poll = async () => {
      try {
        const client = getRpcClient(CatalogService);
        const res = await client.getSubtitleJobStatus({ jobId: activeJobId });
        if (cancelled) return;

        setJobProgress(res.progressPercent || 0);
        setJobMessage(res.statusMessage || "Đang xử lý phụ đề...");
        if (res.warnings && res.warnings.length > 0) {
          setJobWarnings(Array.from(res.warnings));
        }

        if (res.status === SubtitleJobStatus.COMPLETED) {
          setActiveJobId(null);
          if (res.track) {
            upsertTrack(protoTrackToItem(res.track));
          }
          toast.success(res.statusMessage || "Đã xử lý phụ đề thành công!");
          return;
        }

        if (res.status === SubtitleJobStatus.FAILED) {
          setActiveJobId(null);
          toast.error(res.errorMessage || "Xử lý phụ đề thất bại.");
          return;
        }

        timer = setTimeout(poll, 1500);
      } catch (err: unknown) {
        if (cancelled) return;
        setActiveJobId(null);
        const msg = err instanceof Error ? err.message : "Không kiểm tra được tiến độ phụ đề.";
        toast.error(msg);
      }
    };

    poll();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeJobId]);

  const handleStartAutoGenerate = async () => {
    if (isBusy) return;
    if (!videoUrl.trim()) {
      toast.error("Vui lòng tải video lên hoặc dán liên kết YouTube trước.");
      return;
    }
    setAddPopoverOpen(false);
    setJobWarnings([]);
    setJobProgress(5);
    setJobMessage("Đang khởi tạo tác vụ tạo phụ đề...");
    setIsStartingJob(true);
    try {
      const client = getRpcClient(CatalogService);
      const res = await client.startSubtitleGeneration({
        courseId,
        videoUrl: videoUrl.trim(),
        language: genLanguage === "auto" ? "" : genLanguage,
        lessonTitle: lessonTitle.trim(),
        isDefault: tracksRef.current.length === 0,
      });
      setActiveJobId(res.jobId);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Không thể bắt đầu tạo phụ đề tự động.";
      toast.error(msg);
      setJobMessage("");
    } finally {
      setIsStartingJob(false);
    }
  };

  const handleStartTranslate = async () => {
    if (isBusy) return;
    if (!defaultTrack || !defaultTrack.vttUrl) {
      toast.error("Cần có phụ đề gốc trước khi dịch sang ngôn ngữ khác.");
      return;
    }
    if (defaultTrack.verificationStatus !== SubtitleVerificationStatus.VERIFIED) {
      toast.error(
        `Vui lòng kiểm duyệt & xác nhận phụ đề gốc (${defaultTrack.label}) trước khi dịch sang ngôn ngữ khác.`,
      );
      return;
    }
    setAddPopoverOpen(false);
    setJobWarnings([]);
    setJobProgress(5);
    setJobMessage(
      `Đang khởi tạo tác vụ dịch sang ${getSubtitleLanguageLabel(effectiveTranslateTarget)}...`,
    );
    setIsStartingJob(true);
    try {
      const client = getRpcClient(CatalogService);
      const res = await client.startSubtitleTranslation({
        courseId,
        sourceVttUrl: defaultTrack.vttUrl,
        sourceLanguage: defaultTrack.language,
        targetLanguage: effectiveTranslateTarget,
        lessonTitle: lessonTitle.trim(),
        sourceVersion: defaultTrack.contentVersion,
      });
      setActiveJobId(res.jobId);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Không thể bắt đầu dịch phụ đề AI.";
      toast.error(msg);
      setJobMessage("");
    } finally {
      setIsStartingJob(false);
    }
  };

  const handleManualFileUpload = async (file: File) => {
    const lower = file.name.toLowerCase();
    if (!lower.endsWith(".vtt") && !lower.endsWith(".srt")) {
      toast.error("Chỉ hỗ trợ tệp phụ đề định dạng .VTT hoặc .SRT.");
      return;
    }
    setAddPopoverOpen(false);
    setIsUploadingFile(true);
    try {
      const client = getRpcClient(CatalogService);
      const bytes = new Uint8Array(await file.arrayBuffer());
      const res = await client.uploadMediaFile({
        filename: file.name,
        contentType: lower.endsWith(".srt") ? "application/x-subrip" : "text/vtt",
        fileBytes: bytes,
        folder: "subtitles",
      });

      const currentTracks = tracksRef.current;
      const existingTrack = currentTracks.find((t) => t.language === uploadLanguage);
      const isDef = currentTracks.length === 0 || Boolean(existingTrack?.isDefault);
      upsertTrack({
        id: existingTrack?.id || `sub-manual-${Date.now()}`,
        language: uploadLanguage,
        label: getSubtitleLanguageLabel(uploadLanguage),
        vttUrl: res.fileUrl,
        source: SubtitleSource.MANUAL,
        verificationStatus: SubtitleVerificationStatus.VERIFIED,
        isDefault: isDef,
        isVisible: true,
        cueCount: 0,
        contentVersion: (existingTrack?.contentVersion ?? 0) + 1,
        sourceVersion: 0,
        verifiedBy: "",
        verifiedAt: new Date().toISOString(),
      });
      toast.success(
        `Đã tải lên & chuẩn hóa phụ đề ${getSubtitleLanguageLabel(uploadLanguage)} (.VTT)!`,
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Tải tệp phụ đề thất bại.";
      toast.error(msg);
    } finally {
      setIsUploadingFile(false);
    }
  };

  const handleSetDefault = (lang: string) => {
    onChange(
      tracks.map((t) => ({
        ...t,
        isDefault: t.language === lang,
        isVisible: t.language === lang ? true : t.isVisible,
      })),
    );
  };

  const handleToggleVisible = (lang: string, visible: boolean) => {
    onChange(tracks.map((t) => (t.language === lang ? { ...t, isVisible: visible } : t)));
  };

  const handleRemoveTrack = (lang: string) => {
    const remaining = tracks.filter((t) => t.language !== lang);
    if (remaining.length > 0 && !remaining.some((t) => t.isDefault)) {
      remaining[0] = { ...remaining[0], isDefault: true, isVisible: true };
    }
    onChange(remaining);
  };

  const openAddPopover = (tab: AddTabMode) => {
    setAddTab(tab);
    setAddPopoverOpen(true);
  };

  const isBusy = isStartingJob || Boolean(activeJobId) || isUploadingFile;
  const canTranslate =
    Boolean(defaultTrack) &&
    availableTranslateTargets.length > 0 &&
    defaultTrack?.verificationStatus === SubtitleVerificationStatus.VERIFIED;

  return (
    <div className="space-y-2.5">
      {/* Hidden manual subtitle file input */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".vtt,.srt,text/vtt,application/x-subrip"
        aria-label="Tải tệp phụ đề .VTT hoặc .SRT"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) handleManualFileUpload(file);
          e.target.value = "";
        }}
      />

      {/* Minimalist Section Header */}
      <div className="flex items-center justify-between gap-2 pt-1 border-t border-border/60">
        <div className="flex items-center gap-1.5 min-w-0">
          <Languages className="size-3.5 text-muted-foreground shrink-0" aria-hidden="true" />
          <span className="text-xs font-semibold text-foreground">Phụ đề</span>
          {tracks.length > 0 ? (
            <span className="text-xs text-muted-foreground tabular-nums">
              · {tracks.length} ngôn ngữ
            </span>
          ) : null}
        </div>

        <Popover.Root open={addPopoverOpen} onOpenChange={setAddPopoverOpen}>
          <Popover.Trigger
            render={
              <Button type="button" variant="tonal" size="xs" disabled={isBusy}>
                <Plus className="size-3.5" aria-hidden="true" />
                Thêm
              </Button>
            }
          />
          <Popover.Content align="end" sideOffset={8} className="w-80 sm:w-84">
            <div className="p-3.5">
              <Tabs.Root value={addTab} onValueChange={(v) => setAddTab(v as AddTabMode)}>
                <Tabs.List className="gap-1">
                  <Tabs.Trigger value="generate" className="flex-1 justify-center">
                    <Sparkles className="size-3.5" aria-hidden="true" />
                    {isYouTube ? "YouTube" : "Tạo AI"}
                  </Tabs.Trigger>
                  <Tabs.Trigger value="translate" className="flex-1 justify-center">
                    <Languages className="size-3.5" aria-hidden="true" />
                    Dịch AI
                  </Tabs.Trigger>
                  <Tabs.Trigger value="upload" className="flex-1 justify-center">
                    <Upload className="size-3.5" aria-hidden="true" />
                    Tải tệp
                  </Tabs.Trigger>
                </Tabs.List>

                <Tabs.Content value="generate" className="space-y-2.5">
                  <Select
                    value={genLanguage}
                    disabled={isBusy}
                    onValueChange={(val) => setGenLanguage(String(val || "auto"))}
                  >
                    <Select.Trigger className="w-full">
                      <Select.Value>
                        {genLanguage === "auto"
                          ? "Tự động (ngôn ngữ gốc)"
                          : getSubtitleLanguageLabel(genLanguage)}
                      </Select.Value>
                    </Select.Trigger>
                    <Select.Content>
                      <Select.Item value="auto">Tự động (ngôn ngữ gốc)</Select.Item>
                      {SUPPORTED_SUBTITLE_LANGUAGES.map((lang) => (
                        <Select.Item key={lang.code} value={lang.code}>
                          {lang.label} ({lang.code.toUpperCase()})
                        </Select.Item>
                      ))}
                    </Select.Content>
                  </Select>
                  <Button
                    type="button"
                    variant="filled"
                    size="sm"
                    disabled={isBusy || !videoUrl.trim()}
                    onClick={handleStartAutoGenerate}
                    className="w-full"
                  >
                    <Sparkles className="size-3.5" aria-hidden="true" />
                    {isYouTube ? "Lấy phụ đề YouTube" : "Tạo phụ đề bằng AI"}
                  </Button>
                  {!videoUrl.trim() ? (
                    <p className="text-xs text-muted-foreground">
                      Cần tải video lên hoặc dán liên kết YouTube trước.
                    </p>
                  ) : null}
                </Tabs.Content>

                <Tabs.Content value="translate" className="space-y-2.5">
                  {defaultTrack && availableTranslateTargets.length > 0 ? (
                    <>
                      <p className="text-xs text-muted-foreground">
                        Dịch từ bản mặc định{" "}
                        <span className="font-medium text-foreground">{defaultTrack.label}</span>
                      </p>
                      <Select
                        value={effectiveTranslateTarget}
                        disabled={isBusy}
                        onValueChange={(val) => setTranslateTargetLang(String(val || "en"))}
                      >
                        <Select.Trigger className="w-full">
                          <Select.Value>
                            {getSubtitleLanguageLabel(effectiveTranslateTarget)}
                          </Select.Value>
                        </Select.Trigger>
                        <Select.Content>
                          {availableTranslateTargets.map((lang) => (
                            <Select.Item key={lang.code} value={lang.code}>
                              {lang.label} ({lang.code.toUpperCase()})
                            </Select.Item>
                          ))}
                        </Select.Content>
                      </Select>
                      <Button
                        type="button"
                        variant="filled"
                        size="sm"
                        disabled={isBusy || !canTranslate}
                        onClick={handleStartTranslate}
                        className="w-full"
                      >
                        <Languages className="size-3.5" aria-hidden="true" />
                        Dịch sang {getSubtitleLanguageLabel(effectiveTranslateTarget)}
                      </Button>
                      {defaultTrack.verificationStatus !== SubtitleVerificationStatus.VERIFIED ? (
                        <p className="text-xs text-warning-text">
                          Cần kiểm duyệt bản gốc ({defaultTrack.label}) trước khi dịch.
                        </p>
                      ) : null}
                    </>
                  ) : (
                    <p className="text-xs text-muted-foreground py-1">
                      Cần có ít nhất một phụ đề gốc trước khi dịch sang ngôn ngữ khác.
                    </p>
                  )}
                </Tabs.Content>

                <Tabs.Content value="upload" className="space-y-2.5">
                  <Select
                    value={uploadLanguage}
                    disabled={isBusy}
                    onValueChange={(val) => setUploadLanguage(String(val || "vi"))}
                  >
                    <Select.Trigger className="w-full">
                      <Select.Value>{getSubtitleLanguageLabel(uploadLanguage)}</Select.Value>
                    </Select.Trigger>
                    <Select.Content>
                      {SUPPORTED_SUBTITLE_LANGUAGES.map((lang) => (
                        <Select.Item key={lang.code} value={lang.code}>
                          {lang.label} ({lang.code.toUpperCase()})
                        </Select.Item>
                      ))}
                    </Select.Content>
                  </Select>
                  <Button
                    type="button"
                    variant="outlined"
                    size="sm"
                    disabled={isBusy}
                    onClick={() => fileInputRef.current?.click()}
                    className="w-full"
                  >
                    <Upload className="size-3.5" aria-hidden="true" />
                    {isUploadingFile ? "Đang tải lên..." : "Chọn tệp .VTT / .SRT"}
                  </Button>
                </Tabs.Content>
              </Tabs.Root>
            </div>
          </Popover.Content>
        </Popover.Root>
      </div>

      {/* Inline Job Progress & Warnings */}
      {isStartingJob || activeJobId || isUploadingFile ? (
        <div className="rounded-xl border border-border bg-card px-3 py-2.5 space-y-1.5">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="text-foreground font-medium truncate">
              {isUploadingFile ? "Đang tải tệp phụ đề lên..." : jobMessage}
            </span>
            {activeJobId || isStartingJob ? (
              <span className="font-mono text-muted-foreground shrink-0 tabular-nums">
                {jobProgress}%
              </span>
            ) : null}
          </div>
          <Progress value={isUploadingFile ? 60 : jobProgress} />
        </div>
      ) : null}

      {jobWarnings.length > 0 ? (
        <div className="rounded-xl bg-warning/10 border border-warning/30 px-3 py-2 text-xs text-warning-text flex items-start gap-2">
          <AlertTriangle className="size-3.5 shrink-0 mt-0.5" aria-hidden="true" />
          <div className="space-y-0.5 flex-1 min-w-0">
            {jobWarnings.map((w, i) => (
              <p key={i}>{w}</p>
            ))}
          </div>
          <IconButton
            type="button"
            variant="standard"
            size="xs"
            onClick={() => setJobWarnings([])}
            aria-label="Đóng cảnh báo"
          >
            <X className="size-3.5 text-warning-text" aria-hidden="true" />
          </IconButton>
        </div>
      ) : null}

      {/* Minimalist Divided Track List */}
      {tracks.length > 0 ? (
        <div className="space-y-1.5">
          <div className="rounded-lg border border-border/70 bg-card divide-y divide-border/60 overflow-hidden">
            {tracks.map((track) => {
              const verMeta = getVerificationMeta(track.verificationStatus);
              const statusDotClass =
                track.verificationStatus === SubtitleVerificationStatus.VERIFIED
                  ? "bg-success"
                  : track.verificationStatus === SubtitleVerificationStatus.OUTDATED
                    ? "bg-destructive"
                    : "bg-warning";
              const statusTextClass =
                track.verificationStatus === SubtitleVerificationStatus.VERIFIED
                  ? "text-muted-foreground"
                  : track.verificationStatus === SubtitleVerificationStatus.OUTDATED
                    ? "text-destructive"
                    : "text-warning-text";

              return (
                <div
                  key={track.language}
                  className={cn(
                    "group flex items-center justify-between gap-1 transition-colors duration-[var(--duration-instant)] hover:bg-surface-container-low/80",
                    !track.isVisible && "opacity-60",
                  )}
                >
                  <ButtonPrimitive
                    type="button"
                    onClick={() => setVerifyingTrack(track)}
                    className="flex-1 min-w-0 pl-3 pr-1 py-2.5 text-left cursor-pointer rounded-l-xl focus-visible:outline-none focus-visible:bg-surface-container-low/80"
                  >
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="text-sm font-medium text-foreground truncate">
                        {track.label}
                      </span>
                      <span className="text-xs font-mono text-muted-foreground shrink-0">
                        {track.language.toUpperCase()}
                      </span>
                      {track.isDefault ? (
                        <Badge variant="secondary" size="sm">
                          Mặc định
                        </Badge>
                      ) : null}
                      {!track.isVisible ? (
                        <EyeOff
                          className="size-3.5 text-muted-foreground shrink-0"
                          aria-label="Đang ẩn với học viên"
                        />
                      ) : null}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 mt-0.5 text-xs text-muted-foreground">
                      <span className={cn("inline-flex items-center gap-1.5", statusTextClass)}>
                        <span
                          className={cn("size-1.5 rounded-full shrink-0", statusDotClass)}
                          aria-hidden="true"
                        />
                        {verMeta.label}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{getSubtitleSourceLabel(track.source)}</span>
                      {track.cueCount > 0 ? (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums">
                            {track.cueCount.toLocaleString("vi-VN")} câu
                          </span>
                        </>
                      ) : null}
                    </div>
                  </ButtonPrimitive>

                  <div className="shrink-0 pr-2 opacity-0 transition-opacity duration-[var(--duration-instant)] group-hover:opacity-100 focus-within:opacity-100 has-[[data-popup-open]]:opacity-100 [@media(hover:none)]:opacity-100">
                    <Menu.Root>
                      <Menu.Trigger
                        render={
                          <IconButton
                            type="button"
                            variant="standard"
                            size="xs"
                            aria-label={`Tùy chọn phụ đề ${track.label}`}
                          >
                            <MoreHorizontal className="size-4" aria-hidden="true" />
                          </IconButton>
                        }
                      />
                      <Menu.Content align="end" sideOffset={6} className="min-w-44">
                        <Menu.Item onClick={() => setVerifyingTrack(track)}>
                          <Pencil className="size-3.5 text-muted-foreground" aria-hidden="true" />
                          Kiểm duyệt &amp; Sửa
                        </Menu.Item>

                        {!track.isDefault ? (
                          <Menu.Item onClick={() => handleSetDefault(track.language)}>
                            <Star className="size-3.5 text-muted-foreground" aria-hidden="true" />
                            Đặt làm mặc định
                          </Menu.Item>
                        ) : null}

                        {!track.isDefault ? (
                          <Menu.Item
                            onClick={() => handleToggleVisible(track.language, !track.isVisible)}
                          >
                            {track.isVisible ? (
                              <>
                                <EyeOff
                                  className="size-3.5 text-muted-foreground"
                                  aria-hidden="true"
                                />
                                Ẩn với học viên
                              </>
                            ) : (
                              <>
                                <Eye
                                  className="size-3.5 text-muted-foreground"
                                  aria-hidden="true"
                                />
                                Hiện với học viên
                              </>
                            )}
                          </Menu.Item>
                        ) : null}

                        {track.isDefault && availableTranslateTargets.length > 0 ? (
                          <Menu.Item onClick={() => openAddPopover("translate")}>
                            <Languages
                              className="size-3.5 text-muted-foreground"
                              aria-hidden="true"
                            />
                            Dịch sang ngôn ngữ khác...
                          </Menu.Item>
                        ) : null}

                        <Menu.Separator />

                        <Menu.Item destructive onClick={() => handleRemoveTrack(track.language)}>
                          <Trash2 className="size-3.5" aria-hidden="true" />
                          Xóa phụ đề
                        </Menu.Item>
                      </Menu.Content>
                    </Menu.Root>
                  </div>
                </div>
              );
            })}
          </div>

          <p className="text-xs text-muted-foreground px-1">
            Nhấp vào dòng phụ đề để kiểm duyệt &amp; sửa nội dung
          </p>
        </div>
      ) : (
        <div className="rounded-xl border border-dashed border-border bg-card/50 px-4 py-5 text-center space-y-2.5">
          <p className="text-xs text-muted-foreground">Chưa có phụ đề cho bài giảng này.</p>
          <div className="flex flex-wrap items-center justify-center gap-2">
            <Button
              type="button"
              variant="tonal"
              size="xs"
              disabled={isBusy || !videoUrl.trim()}
              onClick={handleStartAutoGenerate}
            >
              <Sparkles className="size-3.5" aria-hidden="true" />
              {isYouTube ? "Lấy phụ đề YouTube" : "Tạo bằng AI"}
            </Button>
            <Button
              type="button"
              variant="outlined"
              size="xs"
              disabled={isBusy}
              onClick={() => openAddPopover("upload")}
            >
              <Upload className="size-3.5" aria-hidden="true" />
              Tải tệp .VTT / .SRT
            </Button>
          </div>
        </div>
      )}

      {/* Inline Verification & Side-by-Side Drawer */}
      {verifyingTrack && (
        <SubtitleVerificationDrawer
          key={`${verifyingTrack.language}-${verifyingTrack.contentVersion}`}
          courseId={courseId}
          videoUrl={videoUrl}
          track={verifyingTrack}
          referenceTrack={defaultTrack}
          isOpen={true}
          onClose={() => setVerifyingTrack(null)}
          onVerified={(updated) => upsertTrack(updated)}
        />
      )}
    </div>
  );
}
