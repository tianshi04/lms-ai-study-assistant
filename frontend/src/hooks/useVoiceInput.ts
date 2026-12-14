"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: {
      isFinal: boolean;
      [altIndex: number]: { transcript: string };
    };
  };
}

interface SpeechRecognitionErrorEventLike {
  error?: string;
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

const subscribeNoop = () => () => {};
const getClientSpeechSupported = () => getSpeechRecognitionCtor() !== null;
const getServerSpeechSupported = () => false;

function mapSpeechErrorMessage(code: string | undefined): string | null {
  switch (code) {
    case "aborted":
      return null;
    case "not-allowed":
    case "service-not-allowed":
      return "Trình duyệt chưa cấp quyền micro. Hãy bật quyền Micro trên thanh địa chỉ.";
    case "audio-capture":
      return "Không tìm thấy micro trên thiết bị của bạn.";
    case "no-speech":
      return "Không nghe thấy giọng nói. Hãy thử nói lại gần micro hơn.";
    case "network":
      return "Không kết nối được dịch vụ nhận diện giọng nói (một số trình duyệt như Brave chặn Web Speech API — hãy thử Chrome).";
    case "language-not-supported":
      return "Trình duyệt hiện tại không hỗ trợ nhận diện giọng nói tiếng Việt.";
    default:
      return code
        ? `Không thể nhận diện giọng nói (${code}).`
        : "Không thể khởi động nhận diện giọng nói.";
  }
}

/**
 * Browser Web Speech API (`vi-VN`) hook for real-time hands-free voice-to-text input.
 * Streams interim & final transcripts live into the composer and surfaces clear Vietnamese
 * error messages if permissions, microphone, or browser Speech services are unavailable.
 */
export function useVoiceInput({
  lang = "vi-VN",
  getBaseText,
  onTranscriptChange,
}: {
  lang?: string;
  getBaseText: () => string;
  onTranscriptChange: (nextFullText: string) => void;
}) {
  const [isListening, setIsListening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const baseTextRef = useRef("");
  const getBaseTextRef = useRef(getBaseText);
  const onTranscriptChangeRef = useRef(onTranscriptChange);
  getBaseTextRef.current = getBaseText;
  onTranscriptChangeRef.current = onTranscriptChange;

  const isSupported = useSyncExternalStore(
    subscribeNoop,
    getClientSpeechSupported,
    getServerSpeechSupported,
  );

  const clearError = useCallback(() => {
    setError(null);
  }, []);

  const stopListening = useCallback(() => {
    const rec = recognitionRef.current;
    if (rec) {
      try {
        rec.stop();
      } catch {
        // Ignore stop errors if already ended
      }
      recognitionRef.current = null;
    }
    setIsListening(false);
  }, []);

  const toggleListening = useCallback(() => {
    if (isListening) {
      stopListening();
      return;
    }

    setError(null);
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setError("Trình duyệt hiện tại không hỗ trợ nhập liệu bằng giọng nói.");
      return;
    }

    try {
      const rec = new Ctor();
      rec.lang = lang;
      rec.continuous = true;
      rec.interimResults = true;

      baseTextRef.current = getBaseTextRef.current().trimEnd();

      rec.onresult = (event: SpeechRecognitionEventLike) => {
        let spoken = "";
        for (let i = 0; i < event.results.length; i += 1) {
          const piece = event.results[i]?.[0]?.transcript;
          if (piece) {
            spoken += piece;
          }
        }
        const trimmedSpoken = spoken.trim();
        if (!trimmedSpoken) return;
        const base = baseTextRef.current;
        onTranscriptChangeRef.current(base ? `${base} ${trimmedSpoken}` : trimmedSpoken);
      };

      rec.onerror = (event: SpeechRecognitionErrorEventLike) => {
        const msg = mapSpeechErrorMessage(event?.error);
        if (msg) {
          setError(msg);
        }
        recognitionRef.current = null;
        setIsListening(false);
      };

      rec.onend = () => {
        recognitionRef.current = null;
        setIsListening(false);
      };

      recognitionRef.current = rec;
      setIsListening(true);
      rec.start();
    } catch {
      recognitionRef.current = null;
      setIsListening(false);
      setError("Không thể khởi động micro. Vui lòng kiểm tra quyền trình duyệt.");
    }
  }, [isListening, lang, stopListening]);

  useEffect(() => {
    return () => {
      const rec = recognitionRef.current;
      if (rec) {
        try {
          rec.abort();
        } catch {
          // Ignore cleanup errors
        }
      }
    };
  }, []);

  return {
    isSupported,
    isListening,
    error,
    clearError,
    toggleListening,
    stopListening,
  };
}
