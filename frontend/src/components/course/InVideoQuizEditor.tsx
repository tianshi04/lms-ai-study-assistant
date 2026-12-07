"use client";

import React, { useState, useRef } from "react";
import { useToast } from "@/components/ui/Toast";
import { Clock, Video, Plus, Trash2, Pencil } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import { Input } from "@/components/ui/Input";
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

const formatSeconds = (sec: number): string => {
  const safe = Math.max(0, Math.floor(sec));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${m.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}`;
};

const parseTimestampToSeconds = (raw: string): number | null => {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  if (trimmed.includes(":")) {
    const parts = trimmed.split(":");
    if (parts.length !== 2 && parts.length !== 3) return null;
    if (parts.some((p) => !/^\d+$/.test(p))) return null;

    if (parts.length === 2) {
      const minutes = Number(parts[0]);
      const seconds = Number(parts[1]);
      if (seconds >= 60) return null;
      return minutes * 60 + seconds;
    }

    const hours = Number(parts[0]);
    const minutes = Number(parts[1]);
    const seconds = Number(parts[2]);
    if (minutes >= 60 || seconds >= 60) return null;
    return hours * 3600 + minutes * 60 + seconds;
  }

  if (/^\d+$/.test(trimmed)) {
    return Number(trimmed);
  }
  return null;
};

export function InVideoQuizEditor({ videoUrl, quizzes, onChange }: InVideoQuizEditorProps) {
  const videoRef = useRef<UniversalVideoRef | HTMLVideoElement | any>(null);
  const toast = useToast();

  const [timestampSeconds, setTimestampSeconds] = useState<number>(0);
  const [timestampInput, setTimestampInput] = useState<string>("00:00");
  const [question, setQuestion] = useState<string>("");
  const [optionsList, setOptionsList] = useState<string[]>(["", ""]);
  const [correctOptionIndex, setCorrectOptionIndex] = useState<number>(0);
  const [explanation, setExplanation] = useState<string>("");
  const [editingIndex, setEditingIndex] = useState<number | null>(null);

  const latestTimeRef = useRef<number>(0);

  const captureCurrentTime = () => {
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
    if (currentSec <= 0 && latestTimeRef.current > 0) {
      currentSec = latestTimeRef.current;
    }
    if (currentSec < 0) currentSec = 0;
    setTimestampSeconds(currentSec);
    setTimestampInput(formatSeconds(currentSec));
    toast.info(`Đã chọn mốc thời gian ${formatSeconds(currentSec)} từ Video.`);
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
    if (correctOptionIndex >= updated.length) {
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

    const parsedSeconds = parseTimestampToSeconds(timestampInput);
    if (parsedSeconds === null || parsedSeconds < 0) {
      toast.error(
        "Mốc thời gian không hợp lệ. Vui lòng nhập theo định dạng phút:giây (VD: 01:30).",
      );
      return;
    }

    if (!question.trim()) {
      toast.error("Vui lòng nhập nội dung câu hỏi.");
      return;
    }

    const trimmedOptions = optionsList.map((o) => o.trim()).filter((o) => o.length > 0);
    if (trimmedOptions.length < 2) {
      toast.error("Vui lòng nhập tối thiểu 2 đáp án hợp lệ.");
      return;
    }

    const finalCorrectIndex = correctOptionIndex < trimmedOptions.length ? correctOptionIndex : 0;

    const newQuiz: InVideoQuizItem = {
      timestampSeconds: parsedSeconds,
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
      toast.success(`Đã chèn câu hỏi dừng tại mốc ${formatSeconds(parsedSeconds)}!`);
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

    setTimestampSeconds(q.timestampSeconds);
    setTimestampInput(formatSeconds(q.timestampSeconds));
    setQuestion(q.question);
    setOptionsList(q.options.length >= 2 ? [...q.options] : ["", ""]);
    setCorrectOptionIndex(q.correctOptionIndex);
    setExplanation(q.explanation);
    setEditingIndex(index);

    if (videoRef.current) {
      videoRef.current.currentTime = q.timestampSeconds;
    }
  };

  const handleDeleteQuiz = (index: number) => {
    const updated = quizzes.filter((_, i) => i !== index);
    onChange(updated);
    toast.success("Đã xóa câu hỏi dừng video.");
  };

  return (
    <div className="space-y-4 p-4 rounded-2xl bg-card border border-border">
      <div className="flex items-center justify-between border-b border-border pb-2">
        <div className="flex items-center gap-2">
          <span className="w-2.5 h-2.5 rounded-full bg-primary animate-pulse" />
          <h4 className="text-xs font-bold uppercase tracking-wider text-foreground">
            Cấu hình Câu hỏi Kiểm thử Trực tiếp trên Video (In-Video Quizzes)
          </h4>
        </div>
        <span className="text-[11px] font-mono text-primary font-semibold">
          {quizzes.length} mốc đã chèn
        </span>
      </div>

      {/* Single Video Preview Player */}
      {videoUrl ? (
        <div className="space-y-2">
          <div className="aspect-video w-full rounded-xl overflow-hidden bg-black relative shadow-md">
            <UniversalVideoPlayer
              ref={videoRef}
              videoUrl={videoUrl}
              onTimeUpdate={(time) => {
                latestTimeRef.current = Math.floor(time);
              }}
              title="Xem trước video bài giảng"
            />
          </div>
          <div className="flex justify-end">
            <Button
              type="button"
              variant="outlined"
              onClick={captureCurrentTime}
              className="bg-primary/10 text-primary border-primary/20 text-xs font-bold hover:bg-primary/20"
            >
              <Clock className="w-4 h-4" aria-hidden="true" />
              <span>Lấy mốc thời gian hiện tại từ Video</span>
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-col items-center justify-center p-6 border-2 border-dashed border-border rounded-2xl bg-muted/40 text-muted-foreground text-xs shadow-2xs">
          <Video className="w-10 h-10 mb-2 text-muted-foreground" aria-hidden="true" />
          <span className="font-semibold text-foreground">Chưa có video được chọn</span>
          <span className="text-[10px] text-muted-foreground mt-1 font-medium text-center">
            Vui lòng nhập đường dẫn URL hoặc upload video ở trên để bắt đầu cấu hình In-Video Quiz.
          </span>
        </div>
      )}

      {/* Question Form */}
      <div className="bg-card p-4 rounded-xl border border-border space-y-3">
        <div className="flex items-center justify-between">
          <span className="text-xs font-bold text-foreground">
            {editingIndex !== null ? "Sửa câu hỏi chèn mốc" : "Thêm câu hỏi dừng màn hình mới"}
          </span>
          {editingIndex !== null && (
            <Button
              type="button"
              variant="text"
              size="sm"
              onClick={resetForm}
              className="text-[11px] font-semibold text-muted-foreground hover:text-foreground h-auto p-0"
            >
              Hủy sửa
            </Button>
          )}
        </div>

        <div className="grid grid-cols-3 gap-3">
          <div className="col-span-1">
            <label
              htmlFor="timestampInput"
              className="block text-[11px] font-bold text-muted-foreground mb-1"
            >
              Mốc thời gian (mm:ss)
            </label>
            <Input
              id="timestampInput"
              type="text"
              inputMode="numeric"
              value={timestampInput}
              onChange={(e) => {
                const raw = e.target.value.replace(/[^\d:]/g, "");
                setTimestampInput(raw);
                const parsed = parseTimestampToSeconds(raw);
                if (parsed !== null) {
                  setTimestampSeconds(parsed);
                }
              }}
              onBlur={() => {
                const parsed = parseTimestampToSeconds(timestampInput);
                if (parsed !== null) {
                  setTimestampSeconds(parsed);
                  setTimestampInput(formatSeconds(parsed));
                } else {
                  setTimestampInput(formatSeconds(timestampSeconds));
                }
              }}
              placeholder="00:00"
              aria-label="Mốc thời gian theo định dạng phút:giây"
              className="font-mono font-bold"
              required
            />
          </div>

          <div className="col-span-2">
            <label
              htmlFor="quizQuestion"
              className="block text-[11px] font-bold text-muted-foreground mb-1"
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

        {/* Dynamic Options List */}
        <div className="space-y-2 pt-1">
          <div className="flex items-center justify-between">
            <span className="block text-[11px] font-bold text-muted-foreground">
              Phương án trả lời (Tích chọn nút tròn để chỉ định Đáp án Đúng):
            </span>
            <Button
              type="button"
              variant="text"
              size="sm"
              onClick={handleAddOption}
              className="text-[11px] font-bold text-primary hover:underline flex items-center gap-1 cursor-pointer h-auto py-0.5 px-1.5"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>+ Thêm phương án</span>
            </Button>
          </div>

          <div className="space-y-2">
            {optionsList.map((optText, idx) => {
              const letter = String.fromCharCode(65 + idx);
              return (
                <div
                  key={idx}
                  className="flex items-center gap-2 bg-muted/50 p-2 rounded-lg border border-border"
                >
                  <Button
                    type="button"
                    variant={correctOptionIndex === idx ? "filled" : "outlined"}
                    size="sm"
                    onClick={() => setCorrectOptionIndex(idx)}
                    aria-label={`Chọn phương án ${letter} làm đáp án đúng`}
                    className={`h-7 px-2 text-xs font-bold shrink-0 ${
                      correctOptionIndex === idx ? "bg-primary text-primary-foreground" : ""
                    }`}
                    title={
                      correctOptionIndex === idx ? "Đáp án đúng" : "Bấm để chọn làm đáp án đúng"
                    }
                  >
                    {letter} {correctOptionIndex === idx ? "(Đúng)" : ""}
                  </Button>
                  <Input
                    value={optText}
                    onChange={(e) => handleOptionChange(idx, e.target.value)}
                    placeholder={`Nhập phương án ${letter}…`}
                    aria-label={`Nội dung phương án ${letter}`}
                    spellCheck={false}
                    className="bg-transparent text-xs py-1"
                  />
                  {optionsList.length > 2 && (
                    <IconButton
                      type="button"
                      variant="standard"
                      size="xs"
                      onClick={() => handleRemoveOption(idx)}
                      className="p-1 rounded text-muted-foreground hover:text-destructive transition-colors cursor-pointer w-7 h-7"
                      title="Xóa phương án này"
                      aria-label="Xóa phương án này"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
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
            className="block text-[11px] font-bold text-muted-foreground mb-1"
          >
            Lời giải thích chi tiết (Hiển thị sau khi học viên nộp bài)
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
          <Button
            type="button"
            onClick={handleAddOrUpdateQuiz}
            className="px-4 py-2 rounded-xl font-bold text-xs shadow-md transition-colors flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span>{editingIndex !== null ? "Lưu cập nhật mốc" : "Chèn mốc câu hỏi vào Video"}</span>
          </Button>
        </div>
      </div>

      {/* List of Inserted Markers */}
      {quizzes.length > 0 && (
        <div className="space-y-2 pt-2">
          <span className="text-xs font-bold text-foreground">
            Danh sách các mốc dừng đã chèn ({quizzes.length}):
          </span>
          <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
            {quizzes.map((q, idx) => (
              <div
                key={idx}
                className="flex items-center justify-between p-3 rounded-xl bg-card border border-border shadow-2xs text-xs"
              >
                <div className="flex items-center gap-3">
                  <span className="px-2.5 py-1 rounded-lg bg-primary/10 text-primary font-mono font-extrabold text-xs flex items-center gap-1.5 border border-primary/20">
                    <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>
                      {formatSeconds(q.timestampSeconds)} ({q.timestampSeconds}s)
                    </span>
                  </span>
                  <div>
                    <div className="font-bold text-foreground">{q.question}</div>
                    <div className="text-[11px] text-muted-foreground flex items-center gap-2 mt-0.5">
                      <span>{q.options.length} đáp án</span>
                      <span>•</span>
                      <span className="text-success font-semibold">
                        Đáp án đúng: {String.fromCharCode(65 + q.correctOptionIndex)}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1.5">
                  <IconButton
                    type="button"
                    variant="standard"
                    size="xs"
                    onClick={() => handleEditQuiz(idx)}
                    className="h-7 w-7 text-muted-foreground hover:text-foreground bg-muted"
                    title="Sửa mốc câu hỏi"
                    aria-label="Sửa mốc câu hỏi"
                  >
                    <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                  </IconButton>
                  <IconButton
                    type="button"
                    variant="standard"
                    size="xs"
                    onClick={() => handleDeleteQuiz(idx)}
                    className="h-7 w-7 text-destructive hover:bg-destructive/20 bg-destructive/10"
                    title="Xóa mốc câu hỏi"
                    aria-label="Xóa mốc câu hỏi"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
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
