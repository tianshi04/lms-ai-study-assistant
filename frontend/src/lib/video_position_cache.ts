"use client";

export const VIDEO_RESUME_MIN_SECONDS = 5;
export const VIDEO_END_RESET_THRESHOLD_SECONDS = 5;
export const VIDEO_END_RESET_MIN_DURATION_SECONDS = 15;
export const MAX_VIDEO_POSITION_SECONDS = 86400;
const CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export interface CachedVideoPosition {
  positionSeconds: number;
  maxWatchedSeconds: number;
  durationSeconds: number;
  updatedAtMs: number;
  synced?: boolean;
}

export interface VideoPositionEntry {
  positionSeconds: number;
  maxWatchedSeconds?: number;
  durationSeconds: number;
  updatedAt: string;
}

function getCacheKey(userId: string, itemId: string): string {
  return `lms_video_pos:${userId}:${itemId}`;
}

export function normalizeVideoPositionClient(
  positionSeconds: number,
  durationSeconds: number = 0,
  maxWatchedSeconds: number = 0,
): { positionSeconds: number; durationSeconds: number; maxWatchedSeconds: number } {
  const safeDuration = Math.max(
    0,
    Math.min(
      Math.floor(Number.isFinite(durationSeconds) ? durationSeconds : 0),
      MAX_VIDEO_POSITION_SECONDS,
    ),
  );
  const safePos = Math.max(0, Math.floor(Number.isFinite(positionSeconds) ? positionSeconds : 0));
  const safeRawMax = Math.max(
    safePos,
    Math.floor(Number.isFinite(maxWatchedSeconds) ? maxWatchedSeconds : 0),
  );

  if (safeDuration > 0) {
    const clampedPos = Math.min(safePos, safeDuration);
    const clampedMax = Math.min(safeRawMax, safeDuration);
    if (
      safeDuration > VIDEO_END_RESET_MIN_DURATION_SECONDS &&
      clampedPos >= safeDuration - VIDEO_END_RESET_THRESHOLD_SECONDS
    ) {
      return {
        positionSeconds: 0,
        durationSeconds: safeDuration,
        maxWatchedSeconds: clampedMax,
      };
    }
    return {
      positionSeconds: clampedPos,
      durationSeconds: safeDuration,
      maxWatchedSeconds: clampedMax,
    };
  }

  return {
    positionSeconds: Math.min(safePos, MAX_VIDEO_POSITION_SECONDS),
    durationSeconds: 0,
    maxWatchedSeconds: Math.min(safeRawMax, MAX_VIDEO_POSITION_SECONDS),
  };
}

export function getCachedVideoPosition(
  userId: string | null | undefined,
  itemId: string | null | undefined,
): CachedVideoPosition | null {
  if (typeof window === "undefined" || !userId || !itemId) return null;
  try {
    const raw = window.localStorage.getItem(getCacheKey(userId, itemId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CachedVideoPosition>;
    if (
      typeof parsed.positionSeconds !== "number" ||
      !Number.isFinite(parsed.positionSeconds) ||
      typeof parsed.updatedAtMs !== "number" ||
      !Number.isFinite(parsed.updatedAtMs)
    ) {
      return null;
    }
    if (Date.now() - parsed.updatedAtMs > CACHE_TTL_MS) {
      window.localStorage.removeItem(getCacheKey(userId, itemId));
      return null;
    }
    const positionSeconds = Math.max(0, Math.floor(parsed.positionSeconds));
    const maxWatchedSeconds = Math.max(
      positionSeconds,
      typeof parsed.maxWatchedSeconds === "number" && Number.isFinite(parsed.maxWatchedSeconds)
        ? Math.max(0, Math.floor(parsed.maxWatchedSeconds))
        : 0,
    );
    return {
      positionSeconds,
      maxWatchedSeconds,
      durationSeconds:
        typeof parsed.durationSeconds === "number" && Number.isFinite(parsed.durationSeconds)
          ? Math.max(0, Math.floor(parsed.durationSeconds))
          : 0,
      updatedAtMs: parsed.updatedAtMs,
      synced: Boolean(parsed.synced),
    };
  } catch {
    return null;
  }
}

export function setCachedVideoPosition(
  userId: string | null | undefined,
  itemId: string | null | undefined,
  positionSeconds: number,
  durationSeconds: number = 0,
  options?: { updatedAtMs?: number; synced?: boolean; maxWatchedSeconds?: number },
): void {
  if (typeof window === "undefined" || !userId || !itemId) return;
  try {
    const existing = getCachedVideoPosition(userId, itemId);
    const mergedMaxInput = Math.max(
      existing?.maxWatchedSeconds ?? 0,
      existing?.positionSeconds ?? 0,
      options?.maxWatchedSeconds ?? 0,
    );
    const normalized = normalizeVideoPositionClient(
      positionSeconds,
      durationSeconds,
      mergedMaxInput,
    );
    const effectiveDuration =
      normalized.durationSeconds > 0
        ? normalized.durationSeconds
        : (existing?.durationSeconds ?? 0);

    const payload: CachedVideoPosition = {
      positionSeconds: normalized.positionSeconds,
      maxWatchedSeconds: normalized.maxWatchedSeconds,
      durationSeconds: effectiveDuration,
      updatedAtMs: options?.updatedAtMs ?? Date.now(),
      synced: options?.synced ?? false,
    };
    window.localStorage.setItem(getCacheKey(userId, itemId), JSON.stringify(payload));
  } catch {
    // Ignore storage quota or Safari Private Mode errors
  }
}

export function clearCachedVideoPosition(
  userId: string | null | undefined,
  itemId: string | null | undefined,
): void {
  if (typeof window === "undefined" || !userId || !itemId) return;
  try {
    window.localStorage.removeItem(getCacheKey(userId, itemId));
  } catch {
    // Ignore storage errors
  }
}

export function resolveMergedVideoPosition(
  dbRecord?: VideoPositionEntry | null,
  cached?: CachedVideoPosition | null,
  cacheOwner?: { userId?: string | null; itemId?: string | null },
): VideoPositionEntry | null {
  const dbMax = Math.max(dbRecord?.maxWatchedSeconds ?? 0, dbRecord?.positionSeconds ?? 0);
  const cachedMax = Math.max(cached?.maxWatchedSeconds ?? 0, cached?.positionSeconds ?? 0);
  const highestMaxWatched = Math.max(dbMax, cachedMax);

  if (cached && dbRecord) {
    const dbUpdatedMs = dbRecord.updatedAt ? Date.parse(dbRecord.updatedAt) : NaN;
    const validDbMs = Number.isFinite(dbUpdatedMs) ? dbUpdatedMs : 0;

    // Only let unconfirmed local buffer beat DB for current resume position if strictly newer,
    // while always preserving the highest maxWatchedSeconds across both sources.
    if (cached.updatedAtMs > validDbMs) {
      return {
        positionSeconds: cached.positionSeconds,
        maxWatchedSeconds: highestMaxWatched,
        durationSeconds:
          cached.durationSeconds > 0 ? cached.durationSeconds : dbRecord.durationSeconds,
        updatedAt: new Date(cached.updatedAtMs).toISOString(),
      };
    }
    return {
      ...dbRecord,
      maxWatchedSeconds: highestMaxWatched,
    };
  }

  if (dbRecord) {
    return {
      ...dbRecord,
      maxWatchedSeconds: dbMax,
    };
  }

  if (cached) {
    // If local cache already confirmed synced to DB previously, yet DB now omits it,
    // clear stale synced entry and trust DB.
    if (cached.synced) {
      if (cacheOwner?.userId && cacheOwner?.itemId) {
        clearCachedVideoPosition(cacheOwner.userId, cacheOwner.itemId);
      }
      return null;
    }
    return {
      positionSeconds: cached.positionSeconds,
      maxWatchedSeconds: cachedMax,
      durationSeconds: cached.durationSeconds,
      updatedAt: new Date(cached.updatedAtMs).toISOString(),
    };
  }

  return null;
}

export interface VideoResumeSnapshot {
  itemId: string;
  positionSeconds: number;
  maxWatchedSeconds: number;
  durationSeconds: number;
}

export function getResumableSnapshotForItem(
  itemId: string,
  dbRecord?: VideoPositionEntry | null,
  cached?: CachedVideoPosition | null,
  userId?: string | null,
): VideoResumeSnapshot {
  const merged = resolveMergedVideoPosition(dbRecord, cached, { userId, itemId });
  if (!merged) {
    return { itemId, positionSeconds: 0, maxWatchedSeconds: 0, durationSeconds: 0 };
  }
  const normalized = normalizeVideoPositionClient(
    merged.positionSeconds,
    merged.durationSeconds,
    merged.maxWatchedSeconds ?? merged.positionSeconds,
  );
  return {
    itemId,
    positionSeconds:
      normalized.positionSeconds >= VIDEO_RESUME_MIN_SECONDS ? normalized.positionSeconds : 0,
    maxWatchedSeconds: normalized.maxWatchedSeconds,
    durationSeconds: normalized.durationSeconds,
  };
}
