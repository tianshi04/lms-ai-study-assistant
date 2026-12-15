"use client";

import React, { useState, useRef } from "react";
import { useToast } from "@/components/ui/Toast";
import { Clock, Video, Plus, Trash2, Pencil } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import { Input } from "@/components/ui/Input";
import { TimecodeField, formatTimecode } from "@/components/ui/TimecodeField";
import {
  UniversalVideoPlayer,
  type UniversalVideoRef,
} from "@/components/player/UniversalVideoPlayer";

export interface InVideoQuizItem {
  timestampSeconds: number;
  question: string;
  options: string[];
  correctOptionIndex: number;
  explanation: string;
}

interface InVideoQuizEditorProps {
  videoUrl: string;
  quizzes: InVideoQuizItem[];
  onChange: (quizzes: InVideoQuizItem[]) => void;
}

export function InVideoQuizEditor({ videoUrl, quizzes, onChange }: InVideoQuizEditorProps) {
  const videoRef = useRef<UniversalVideoRef | HTMLVideoElement | any>(null);
  const toast = useToast();

  const [timestampSeconds, setTimestampSeconds] = useState<number>(0);
  const [videoDurationState, setVideoDurationState] = useState<{ url: string; duration: number }>({
    url: videoUrl,
    duration: 0,
  });
  const [question, setQuestion] = useState<string>("");
  const [optionsList, setOptionsList] = useState<string[]>(["", ""]);
  const [correctOptionIndex, setCorrectOptionIndex] = useState<number>(0);
  const [explanation, setExplanation] = useState<string>("");
  const [editingIndex, setEditingIndex] = useState<number | null>(null);

  const latestTimeRef = useRef<{ url: string; time: number }>({ url: videoUrl, time: 0 });
  const videoDuration = videoDurationState.url === videoUrl ? videoDurationState.duration : 0;

  const syncVideoDuration = () => {
    if (!videoRef.current) return;
    let duration = 0;
    if (typeof videoRef.current.getDuration === "function") {
      const d = videoRef.current.getDuration();
      if (typeof d === "number" && Number.isFinite(d) && d > 0) {
        duration = Math.floor(d);
      }
    }
    if (
      duration <= 0 &&
      typeof videoRef.current.duration === "number" &&
      Number.isFinite(videoRef.current.duration) &&
      videoRef.current.duration > 0
    ) {
      duration = Math.floor(videoRef.current.duration);
    }
    if (
      duration > 0 &&
      (videoDurationState.url !== videoUrl || videoDurationState.duration !== duration)
    ) {
      setVideoDurationState({ url: videoUrl, duration });
      setTimestampSeconds((prev) => Math.min(prev, duration));
    }
  };

  const captureCurrentTime = () => {
    syncVideoDuration();
    let currentSec = -1;
    if (videoRef.current) {
      if (typeof videoRef.current.getCurrentTime === "function") {
        const t = videoRef.current.getCurrentTime();
        if (typeof t === "number" && !isNaN(t) && t > 0) currentSec = Math.floor(t);
      }
      if (
        currentSec <= 0 &&
        typeof videoRef.current.currentTime === "number" &&
        videoRef.current.currentTime > 0
      ) {
        const t = videoRef.current.currentTime;
        if (typeof t === "number" && !isNaN(t) && t > 0) currentSec = Math.floor(t);
      }
    }
    if (
      currentSec <= 0 &&
      latestTimeRef.current.url === videoUrl &&
      latestTimeRef.current.time > 0
    ) {
      currentSec = latestTimeRef.current.time;
    }
    if (currentSec < 0) currentSec = 0;
    setTimestampSeconds(currentSec);
    toast.info(`Đã chọn mốc thời gian ${formatTimecode(currentSec)} từ Video.`);
  };

  const handleAddOption = () => {
    if (optionsList.length >= 6) {
      toast.error("Tối đa 6 phương án cho mỗi câu hỏi dừng video.");
      return;
    }
    setOptionsList((prev) => [...prev, ""]);
  };

  const handleRemoveOption = (idx: number) => {
    if (optionsList.length <= 2) {
      toast.error("Cần tối thiểu 2 phương án trả lời.");
      return;
    }
    const updated = optionsList.filter((_, i) => i !== idx);
    setOptionsList(updated);
    if (idx < correctOptionIndex) {
      setCorrectOptionIndex((prev) => prev - 1);
    } else if (idx === correctOptionIndex || correctOptionIndex >= updated.length) {
      setCorrectOptionIndex(0);
    }
  };

  const handleOptionChange = (idx: number, val: string) => {
    const updated = [...optionsList];
    updated[idx] = val;
    setOptionsList(updated);
  };

  const handleAddOrUpdateQuiz = (e: React.FormEvent) => {
    e.preventDefault();

    const safeTimestamp = Math.max(0, Math.floor(timestampSeconds));
    if (videoDuration > 0 && safeTimestamp > videoDuration) {
      toast.error(`Mốc thời gian vượt quá thời lượng video (${formatTimecode(videoDuration)}).`);
      return;
    }

    if (!question.trim()) {
      toast.error("Vui lòng nhập nội dung câu hỏi.");
      return;
    }

    const indexedOptions = optionsList
      .map((o, origIdx) => ({ text: o.trim(), origIdx }))
      .filter((o) => o.text.length > 0);
    if (indexedOptions.length < 2) {
      toast.error("Vui lòng nhập tối thiểu 2 đáp án hợp lệ.");
      return;
    }

    const mappedCorrectIdx = indexedOptions.findIndex((o) => o.origIdx === correctOptionIndex);
    const finalCorrectIndex = mappedCorrectIdx >= 0 ? mappedCorrectIdx : 0;
    const trimmedOptions = indexedOptions.map((o) => o.text);

    const newQuiz: InVideoQuizItem = {
      timestampSeconds: safeTimestamp,
      question: question.trim(),
      options: trimmedOptions,
      correctOptionIndex: finalCorrectIndex,
      explanation: explanation.trim(),
    };

    const updatedList = [...quizzes];
    if (editingIndex !== null) {
      updatedList[editingIndex] = newQuiz;
      toast.success("Đã cập nhật câu hỏi dừng video!");
    } else {
      updatedList.push(newQuiz);
      toast.success(`Đã chèn câu hỏi dừng tại mốc ${formatTimecode(safeTimestamp)}!`);
    }

    // Sort quizzes by timestampSeconds
    updatedList.sort((a, b) => a.timestampSeconds - b.timestampSeconds);
    onChange(updatedList);

    // Reset Form
    resetForm();
  };

  const resetForm = () => {
    setQuestion("");
    setOptionsList(["", ""]);
    setCorrectOptionIndex(0);
    setExplanation("");
    setEditingIndex(null);
  };

  const handleEditQuiz = (index: number) => {
    const q = quizzes[index];
    if (!q) return;

    const clampedTimestamp =
      videoDuration > 0 ? Math.min(q.timestampSeconds, videoDuration) : q.timestampSeconds;
    setTimestampSeconds(clampedTimestamp);
    setQuestion(q.question);
    setOptionsList(q.options.length >= 2 ? [...q.options] : ["", ""]);
    setCorrectOptionIndex(q.correctOptionIndex);
    setExplanation(q.explanation);
    setEditingIndex(index);

    if (videoRef.current) {
      if (typeof videoRef.current.seekTo === "function") {
        videoRef.current.seekTo(q.timestampSeconds);
      } else {
        videoRef.current.currentTime = q.timestampSeconds;
      }
    }
  };

  const handleDeleteQuiz = (index: number) => {
    const updated = quizzes.filter((_, i) => i !== index);
    onChange(updated);
    if (editingIndex === index) {
      resetForm();
    } else if (editingIndex !== null && index < editingIndex) {
      setEditingIndex(editingIndex - 1);
    }
    toast.success("Đã xóa câu hỏi dừng video.");
  };

  return (
    <div className="space-y-4 p-4 rounded-xl bg-surface-container-low/50 border border-border/70">
      <div className="flex items-center justify-between gap-2 pb-2 border-b border-border/60">
        <h4 className="text-xs font-bold text-foreground">Câu hỏi tương tác trên Video</h4>
        <span className="text-xs text-muted-foreground tabular-nums whitespace-nowrap shrink-0">
          {quizzes.length} mốc đã chèn
        </span>
      </div>

      {/* Single Video Preview Player */}
      {videoUrl ? (
        <div className="space-y-2.5">
          <div className="aspect-video w-full rounded-lg overflow-hidden bg-black relative">
            <UniversalVideoPlayer
              ref={videoRef}
              videoUrl={videoUrl}
              onTimeUpdate={(time) => {
                latestTimeRef.current = { url: videoUrl, time: Math.floor(time) };
                syncVideoDuration();
              }}
              title="Xem trước video bài giảng"
            />
          </div>
          <div className="flex justify-end">
            <Button type="button" variant="outlined" size="xs" onClick={captureCurrentTime}>
              <Clock className="size-3.5" aria-hidden="true" />
              <span>Lấy mốc thời gian hiện tại</span>
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-col items-center justify-center p-6 border border-dashed border-border rounded-lg bg-card/60 text-muted-foreground text-xs">
          <Video className="size-8 mb-2 text-muted-foreground" aria-hidden="true" />
          <span className="font-semibold text-foreground">Chưa có video được chọn</span>
          <span className="text-xs text-muted-foreground mt-1 text-center">
            Nhập đường dẫn URL hoặc tải video ở cột trái để cấu hình câu hỏi tương tác.
          </span>
        </div>
      )}

      {/* Question Form (flat section separated by hairline, zero nested card-in-card) */}
      <div className="pt-3 border-t border-border/60 space-y-3">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-foreground">
            {editingIndex !== null ? "Sửa câu hỏi chèn mốc" : "Thêm câu hỏi dừng màn hình mới"}
          </span>
          {editingIndex !== null && (
            <Button type="button" variant="text" size="xs" onClick={resetForm}>
              Hủy sửa
            </Button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="sm:col-span-1">
            <TimecodeField
              id="timestampInput"
              label={
                videoDuration >= 3600 || (videoDuration <= 0 && timestampSeconds >= 3600)
                  ? "Mốc thời gian (hh:mm:ss)"
                  : "Mốc thời gian (mm:ss)"
              }
              value={timestampSeconds}
              onChange={setTimestampSeconds}
              maxSeconds={videoDuration > 0 ? videoDuration : undefined}
            />
          </div>

          <div className="sm:col-span-2">
            <label
              htmlFor="quizQuestion"
              className="block text-xs font-medium text-muted-foreground mb-1"
            >
              Nội dung câu hỏi
            </label>
            <Input
              id="quizQuestion"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="VD: Hàm print() trong Python có tác dụng gì?"
              aria-label="Nội dung câu hỏi"
              spellCheck={false}
            />
          </div>
        </div>

        {/* Dynamic Options List (direct rows, no box-around-input nesting) */}
        <div className="space-y-2 pt-1">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-muted-foreground">
              Phương án trả lời (chọn đáp án đúng)
            </span>
            <Button type="button" variant="text" size="xs" onClick={handleAddOption}>
              <Plus className="size-3.5" aria-hidden="true" />
              <span>Thêm phương án</span>
            </Button>
          </div>

          <div className="space-y-2">
            {optionsList.map((optText, idx) => {
              const letter = String.fromCharCode(65 + idx);
              const isCorrect = correctOptionIndex === idx;
              return (
                <div key={idx} className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant={isCorrect ? "tonal" : "outlined"}
                    size="xs"
                    onClick={() => setCorrectOptionIndex(idx)}
                    aria-label={`Chọn phương án ${letter} làm đáp án đúng`}
                    aria-pressed={isCorrect}
                    className="shrink-0 w-10"
                    title={isCorrect ? "Đáp án đúng" : "Bấm để chọn làm đáp án đúng"}
                  >
                    {letter}
                  </Button>
                  <div className="flex-1 min-w-0">
                    <Input
                      value={optText}
                      onChange={(e) => handleOptionChange(idx, e.target.value)}
                      placeholder={`Nhập phương án ${letter}…`}
                      aria-label={`Nội dung phương án ${letter}`}
                      spellCheck={false}
                    />
                  </div>
                  {optionsList.length > 2 && (
                    <IconButton
                      type="button"
                      variant="standard"
                      size="xs"
                      onClick={() => handleRemoveOption(idx)}
                      className="shrink-0 text-muted-foreground hover:text-destructive"
                      title="Xóa phương án này"
                      aria-label="Xóa phương án này"
                    >
                      <Trash2 className="size-3.5" aria-hidden="true" />
                    </IconButton>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        <div>
          <label
            htmlFor="quizExplanation"
            className="block text-xs font-medium text-muted-foreground mb-1"
          >
            Lời giải thích (hiển thị sau khi học viên nộp bài)
          </label>
          <Input
            id="quizExplanation"
            value={explanation}
            onChange={(e) => setExplanation(e.target.value)}
            placeholder="VD: print() là hàm tích hợp sẵn của Python để ghi dữ liệu ra console."
            aria-label="Lời giải thích chi tiết"
            spellCheck={false}
          />
        </div>

        <div className="flex justify-end pt-1">
          <Button type="button" variant="tonal" size="sm" onClick={handleAddOrUpdateQuiz}>
            <Plus className="size-4" aria-hidden="true" />
            <span>{editingIndex !== null ? "Lưu cập nhật mốc" : "Chèn mốc câu hỏi vào Video"}</span>
          </Button>
        </div>
      </div>

      {/* List of Inserted Markers */}
      {quizzes.length > 0 && (
        <div className="space-y-2 pt-3 border-t border-border/60">
          <span className="text-xs font-semibold text-foreground">
            Các mốc dừng đã chèn ({quizzes.length})
          </span>
          <div className="rounded-lg border border-border/70 bg-card divide-y divide-border/60 max-h-56 overflow-y-auto overscroll-contain">
            {quizzes.map((q, idx) => (
              <div
                key={idx}
                className="flex items-center justify-between gap-2.5 px-3 py-2.5 text-xs"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="px-2 py-0.5 rounded-md bg-muted text-foreground font-semibold text-xs tabular-nums flex items-center gap-1 shrink-0">
                    <Clock className="size-3 text-muted-foreground" aria-hidden="true" />
                    <span>{formatTimecode(q.timestampSeconds)}</span>
                  </span>
                  <div className="min-w-0">
                    <div className="font-semibold text-foreground truncate">{q.question}</div>
                    <div className="text-xs text-muted-foreground flex items-center gap-1.5 mt-0.5">
                      <span>{q.options.length} đáp án</span>
                      <span aria-hidden="true">·</span>
                      <span className="text-success font-medium">
                        Đúng: {String.fromCharCode(65 + q.correctOptionIndex)}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <IconButton
                    type="button"
                    variant="standard"
                    size="xs"
                    onClick={() => handleEditQuiz(idx)}
                    title="Sửa mốc câu hỏi"
                    aria-label="Sửa mốc câu hỏi"
                  >
                    <Pencil className="size-3.5" aria-hidden="true" />
                  </IconButton>
                  <IconButton
                    type="button"
                    variant="standard"
                    size="xs"
                    onClick={() => handleDeleteQuiz(idx)}
                    className="text-destructive"
                    title="Xóa mốc câu hỏi"
                    aria-label="Xóa mốc câu hỏi"
                  >
                    <Trash2 className="size-3.5" aria-hidden="true" />
                  </IconButton>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
