"use client";

import { useCallback, useEffect, useSyncExternalStore } from "react";

const READING_TIMER_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

interface CachedReadingProgress {
  elapsedSeconds: number;
  updatedAtMs: number;
}

const memoryElapsedStore = new Map<string, CachedReadingProgress>();
const storeListeners = new Set<() => void>();

function notifyStoreListeners() {
  for (const listener of storeListeners) {
    listener();
  }
}

function subscribeStore(listener: () => void): () => void {
  storeListeners.add(listener);
  return () => {
    storeListeners.delete(listener);
  };
}

function isPageActivelyViewed(): boolean {
  if (typeof document === "undefined") return true;
  return !document.hidden && document.visibilityState === "visible" && document.hasFocus();
}

function subscribePageActive(listener: () => void): () => void {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return () => {};
  }
  let blurCheckTimer: ReturnType<typeof setTimeout> | null = null;
  const handleBlur = () => {
    listener();
    if (blurCheckTimer !== null) {
      clearTimeout(blurCheckTimer);
    }
    blurCheckTimer = setTimeout(() => {
      blurCheckTimer = null;
      listener();
    }, 50);
  };
  document.addEventListener("visibilitychange", listener);
  window.addEventListener("blur", handleBlur);
  window.addEventListener("focus", listener);
  return () => {
    if (blurCheckTimer !== null) {
      clearTimeout(blurCheckTimer);
    }
    document.removeEventListener("visibilitychange", listener);
    window.removeEventListener("blur", handleBlur);
    window.removeEventListener("focus", listener);
  };
}

function getPageActiveServerSnapshot(): boolean {
  return true;
}

function getStorageKey(userId: string | undefined, itemId: string): string {
  return `lms_reading_elapsed:${userId || "anon"}:${itemId}`;
}

export function readCachedReadingElapsed(
  userId: string | undefined,
  itemId: string | null | undefined,
): number {
  if (typeof window === "undefined" || !itemId) return 0;
  const key = getStorageKey(userId, itemId);
  const inMemory = memoryElapsedStore.get(key);
  if (inMemory) {
    if (Date.now() - inMemory.updatedAtMs <= READING_TIMER_CACHE_TTL_MS) {
      return Math.max(0, Math.floor(inMemory.elapsedSeconds));
    }
    memoryElapsedStore.delete(key);
  }
  if (!userId) return 0;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return 0;
    const parsed = JSON.parse(raw) as Partial<CachedReadingProgress>;
    if (
      typeof parsed.elapsedSeconds !== "number" ||
      !Number.isFinite(parsed.elapsedSeconds) ||
      typeof parsed.updatedAtMs !== "number" ||
      !Number.isFinite(parsed.updatedAtMs)
    ) {
      return 0;
    }
    if (Date.now() - parsed.updatedAtMs > READING_TIMER_CACHE_TTL_MS) {
      window.localStorage.removeItem(key);
      return 0;
    }
    const safeElapsed = Math.max(0, Math.floor(parsed.elapsedSeconds));
    memoryElapsedStore.set(key, { elapsedSeconds: safeElapsed, updatedAtMs: parsed.updatedAtMs });
    return safeElapsed;
  } catch {
    return 0;
  }
}

export function writeCachedReadingElapsed(
  userId: string | undefined,
  itemId: string | null | undefined,
  elapsedSeconds: number,
): void {
  if (typeof window === "undefined" || !itemId) return;
  const key = getStorageKey(userId, itemId);
  const safeElapsed = Math.max(0, Math.floor(elapsedSeconds));
  const payload: CachedReadingProgress = {
    elapsedSeconds: safeElapsed,
    updatedAtMs: Date.now(),
  };
  memoryElapsedStore.set(key, payload);
  if (userId) {
    try {
      window.localStorage.setItem(key, JSON.stringify(payload));
    } catch {
      // Ignore storage quota or private mode errors
    }
  }
  notifyStoreListeners();
}

export function clearCachedReadingElapsed(
  userId: string | undefined,
  itemId: string | null | undefined,
): void {
  if (typeof window === "undefined" || !itemId) return;
  const key = getStorageKey(userId, itemId);
  memoryElapsedStore.delete(key);
  if (userId) {
    try {
      window.localStorage.removeItem(key);
    } catch {
      // Ignore storage errors
    }
  }
  notifyStoreListeners();
}

export function formatReadingCountdown(totalSeconds: number): string {
  const safe = Math.max(0, Math.ceil(Number.isFinite(totalSeconds) ? totalSeconds : 0));
  const hours = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hours > 0) {
    return `${hours}:${mins.toString().padStart(2, "0")}:${secs.toString().padStart(2, "0")}`;
  }
  return `${mins.toString().padStart(2, "0")}:${secs.toString().padStart(2, "0")}`;
}

export interface UseReadingCompletionTimerOptions {
  userId?: string;
  itemId: string;
  estimatedMinutes: number;
  enabled: boolean;
  isCompleted?: boolean;
}

export interface UseReadingCompletionTimerResult {
  requiredSeconds: number;
  elapsedSeconds: number;
  remainingSeconds: number;
  progressPercent: number;
  isLocked: boolean;
  isPaused: boolean;
}

/**
 * Visibility- and focus-aware, SSR-safe countdown timer for Reading learning items.
 * Uses `useSyncExternalStore` so SSR and initial client hydration always match,
 * and combines the Page Visibility API (`document.visibilityState` / `document.hidden`)
 * with window focus (`blur`/`focus` + `document.hasFocus()`) so time pauses immediately
 * whenever the learner switches tabs, minimizes the browser, or focuses another window.
 */
export function useReadingCompletionTimer({
  userId,
  itemId,
  estimatedMinutes,
  enabled,
  isCompleted = false,
}: UseReadingCompletionTimerOptions): UseReadingCompletionTimerResult {
  const requiredSeconds = Math.max(
    0,
    Math.round((Number.isFinite(estimatedMinutes) ? estimatedMinutes : 0) * 60),
  );

  const getClientSnapshot = useCallback(() => {
    if (!enabled || requiredSeconds <= 0) return requiredSeconds;
    return Math.min(requiredSeconds, readCachedReadingElapsed(userId, itemId));
  }, [enabled, requiredSeconds, userId, itemId]);

  const getServerSnapshot = useCallback(() => {
    if (!enabled || requiredSeconds <= 0) return requiredSeconds;
    return 0;
  }, [enabled, requiredSeconds]);

  const elapsedSeconds = useSyncExternalStore(subscribeStore, getClientSnapshot, getServerSnapshot);
  const isPageActive = useSyncExternalStore(
    subscribePageActive,
    isPageActivelyViewed,
    getPageActiveServerSnapshot,
  );

  useEffect(() => {
    if (isCompleted) {
      clearCachedReadingElapsed(userId, itemId);
    }
    if (!enabled || !isPageActive || requiredSeconds <= 0) return;

    if (readCachedReadingElapsed(userId, itemId) >= requiredSeconds) {
      return;
    }

    const intervalId = setInterval(() => {
      if (!isPageActivelyViewed()) {
        return;
      }
      const current = readCachedReadingElapsed(userId, itemId);
      if (current >= requiredSeconds) {
        clearInterval(intervalId);
        return;
      }
      const next = Math.min(requiredSeconds, current + 1);
      writeCachedReadingElapsed(userId, itemId, next);
      if (next >= requiredSeconds) {
        clearInterval(intervalId);
      }
    }, 1000);

    return () => {
      clearInterval(intervalId);
    };
  }, [enabled, isCompleted, isPageActive, itemId, requiredSeconds, userId]);

  const clampedElapsed = Math.min(requiredSeconds, elapsedSeconds);
  const remainingSeconds = enabled ? Math.max(0, requiredSeconds - clampedElapsed) : 0;
  const progressPercent =
    requiredSeconds > 0 ? Math.min(100, (clampedElapsed / requiredSeconds) * 100) : 100;
  const isLocked = enabled && remainingSeconds > 0;

  return {
    requiredSeconds,
    elapsedSeconds: clampedElapsed,
    remainingSeconds,
    progressPercent,
    isLocked,
    isPaused: isLocked && !isPageActive,
  };
}
