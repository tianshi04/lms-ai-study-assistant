"use client";

import {
  forwardRef,
  useCallback,
  useEffect,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useMediaSession } from "@/hooks/useMediaSession";
import { SubtitleVerificationStatus, type SubtitleTrack } from "@/gen/catalog/v1/catalog_pb";

export interface UniversalVideoRef {
  getCurrentTime: () => number;
  getDuration: () => number;
  getMaxWatchedTime: () => number;
  resetMaxWatchedTime: (seconds?: number) => void;
  seekTo: (seconds: number) => void;
  play: () => void;
  pause: () => void;
  currentTime: number;
  duration: number;
  togglePictureInPicture?: () => Promise<void>;
  setPlaybackRate?: (rate: number) => void;
}

interface UniversalVideoPlayerProps {
  videoUrl: string;
  initialTime?: number;
  initialMaxWatchedTime?: number;
  restrictForwardSeek?: boolean;
  onForwardSeekBlocked?: (maxWatchedSeconds: number) => void;
  pauseOnHidden?: boolean;
  onPausedByVisibility?: () => void;
  onTimeUpdate?: (currentTime: number) => void;
  onSeeking?: () => void;
  onSeeked?: (currentTime: number) => void;
  onEnded?: () => void;
  onPlay?: () => void;
  onPause?: () => void;
  title?: string;
  artist?: string;
  album?: string;
  artworkUrl?: string;
  onNextLesson?: () => void;
  onPreviousLesson?: () => void;
  captionUrl?: string;
  subtitleTracks?: SubtitleTrack[];
  className?: string;
}

const FORWARD_SEEK_TOLERANCE_SECONDS = 0.5;
const MAX_WALL_TICK_SECONDS = 4.0;
const PLAYBACK_JITTER_SECONDS = 1.25;
const SEEK_BLOCKED_NOTIFY_COOLDOWN_MS = 2500;
const YOUTUBE_ALLOWED_ORIGINS = new Set([
  "https://www.youtube.com",
  "https://www.youtube-nocookie.com",
]);

function isDocumentHidden(): boolean {
  return (
    typeof document !== "undefined" && (document.hidden || document.visibilityState === "hidden")
  );
}

function isPageInactive(): boolean {
  if (typeof document === "undefined") return false;
  return isDocumentHidden() || !document.hasFocus();
}

function extractYouTubeVideoId(url: string): string | null {
  if (!url) return null;
  const regExp = /^.*(youtu.be\/|v\/|u\/\w\/|embed\/|watch\?v=|&v=)([^#&?]*).*/;
  const match = url.match(regExp);
  return match && match[2].length === 11 ? match[2] : null;
}

declare global {
  interface Window {
    YT?: {
      Player: new (
        elementId: string | HTMLElement,
        config: {
          host?: string;
          videoId: string;
          playerVars?: Record<string, any>;
          events?: {
            onReady?: (event: any) => void;
            onStateChange?: (event: { data: number }) => void;
          };
        },
      ) => any;
      PlayerState?: {
        PLAYING: number;
        PAUSED: number;
        ENDED: number;
      };
    };
    onYouTubeIframeAPIReady?: () => void;
  }
}

let isYouTubeApiLoading = false;
const ytApiReadyCallbacks: Array<() => void> = [];

function loadYouTubeIframeApi(onReady: () => void) {
  if (typeof window === "undefined") return;

  if (window.YT && window.YT.Player) {
    onReady();
    return;
  }

  ytApiReadyCallbacks.push(onReady);

  if (!isYouTubeApiLoading) {
    isYouTubeApiLoading = true;
    const existingScript = document.getElementById("youtube-iframe-api-script");

    if (!existingScript) {
      const tag = document.createElement("script");
      tag.id = "youtube-iframe-api-script";
      tag.src = "https://www.youtube.com/iframe_api";
      const firstScriptTag = document.getElementsByTagName("script")[0];
      if (firstScriptTag && firstScriptTag.parentNode) {
        firstScriptTag.parentNode.insertBefore(tag, firstScriptTag);
      } else {
        document.head.appendChild(tag);
      }
    }

    const previousOnReady = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      if (previousOnReady) previousOnReady();
      while (ytApiReadyCallbacks.length > 0) {
        const cb = ytApiReadyCallbacks.shift();
        cb?.();
      }
    };
  }
}

export const UniversalVideoPlayer = forwardRef<UniversalVideoRef, UniversalVideoPlayerProps>(
  function UniversalVideoPlayer(
    {
      videoUrl,
      initialTime = 0,
      initialMaxWatchedTime = 0,
      restrictForwardSeek = false,
      onForwardSeekBlocked,
      pauseOnHidden = false,
      onPausedByVisibility,
      onTimeUpdate,
      onSeeking,
      onSeeked,
      onEnded,
      onPlay,
      onPause,
      title = "Video bài giảng",
      artist = "LMS AI Platform",
      album = "Khóa học trực tuyến",
      artworkUrl,
      onNextLesson,
      onPreviousLesson,
      captionUrl,
      subtitleTracks,
      className = "w-full h-full object-contain rounded-2xl",
    },
    ref,
  ) {
    const videoId = extractYouTubeVideoId(videoUrl);
    const isYouTube = !videoId ? false : Boolean(videoId);
    const htmlVideoRef = useRef<HTMLVideoElement | null>(null);
    const ytPlayerRef = useRef<any>(null);
    const mountPointRef = useRef<HTMLDivElement | null>(null);
    const rawId = useId();
    const containerId = `yt-player-${rawId.replace(/[^a-zA-Z0-9-_]/g, "")}`;
    const containerIdRef = useRef<string>(containerId);
    const activeVideoIdRef = useRef<string | null>(null);
    const [isYtReady, setIsYtReady] = useState(false);

    const lastKnownTimeRef = useRef<number>(initialTime >= 5 ? Math.floor(initialTime) : 0);
    const maxWatchedTimeRef = useRef<number>(
      Math.max(
        initialTime >= 5 ? Math.floor(initialTime) : 0,
        Number.isFinite(initialMaxWatchedTime) && initialMaxWatchedTime > 0
          ? Math.floor(initialMaxWatchedTime)
          : 0,
      ),
    );
    const lastHtmlTimeWallMsRef = useRef<number>(0);
    const lastYtTimeWallMsRef = useRef<number>(0);
    const ytPendingSeekRef = useRef<{ target: number; expiresAt: number } | null>(null);
    const hasYtInitialTimeSettledRef = useRef<boolean>(initialTime < 5);
    const hasAppliedHtmlInitialSeekRef = useRef<boolean>(false);
    const appliedInitialSeekTargetRef = useRef<number>(
      initialTime >= 5 ? Math.floor(initialTime) : 0,
    );
    const hasUserInteractedWithPlaybackRef = useRef<boolean>(false);
    const isUnmountedRef = useRef<boolean>(false);
    const htmlInitialSeekTargetRef = useRef<number | null>(
      initialTime >= 5 ? Math.floor(initialTime) : null,
    );
    const htmlRevertUntilRef = useRef<number>(0);
    const lastBlockNotifyMsRef = useRef<number>(0);
    const pausedByVisibilityRef = useRef<boolean>(false);

    const initialTimeRef = useRef(initialTime);
    const initialMaxWatchedTimeRef = useRef(initialMaxWatchedTime);
    const restrictForwardSeekRef = useRef(restrictForwardSeek);
    const pauseOnHiddenRef = useRef(pauseOnHidden);
    const onForwardSeekBlockedRef = useRef(onForwardSeekBlocked);
    const onPausedByVisibilityRef = useRef(onPausedByVisibility);
    const onTimeUpdateRef = useRef(onTimeUpdate);
    const onSeekingRef = useRef(onSeeking);
    const onSeekedRef = useRef(onSeeked);
    const onEndedRef = useRef(onEnded);
    const onPlayRef = useRef(onPlay);
    const onPauseRef = useRef(onPause);
    const performSeekRef = useRef<(seconds: number) => void>(() => {});

    useLayoutEffect(() => {
      containerIdRef.current = containerId;
      initialTimeRef.current = initialTime;
      initialMaxWatchedTimeRef.current = initialMaxWatchedTime;
      restrictForwardSeekRef.current = restrictForwardSeek;
      pauseOnHiddenRef.current = pauseOnHidden;
      onForwardSeekBlockedRef.current = onForwardSeekBlocked;
      onPausedByVisibilityRef.current = onPausedByVisibility;
      onTimeUpdateRef.current = onTimeUpdate;
      onSeekingRef.current = onSeeking;
      onSeekedRef.current = onSeeked;
      onEndedRef.current = onEnded;
      onPlayRef.current = onPlay;
      onPauseRef.current = onPause;
    });

    const hasWatchedEnoughToEnd = useCallback((duration: number): boolean => {
      if (!restrictForwardSeekRef.current) return true;
      if (!Number.isFinite(duration) || duration <= 0) return true;
      const endTolerance = Math.max(3, duration * 0.05);
      return maxWatchedTimeRef.current >= duration - endTolerance;
    }, []);

    const notifyForwardSeekBlocked = useCallback((maxWatchedSeconds: number) => {
      const now = Date.now();
      if (now - lastBlockNotifyMsRef.current < SEEK_BLOCKED_NOTIFY_COOLDOWN_MS) {
        return;
      }
      lastBlockNotifyMsRef.current = now;
      onForwardSeekBlockedRef.current?.(maxWatchedSeconds);
    }, []);

    const revertHtmlForwardSeek = useCallback(
      (video: HTMLVideoElement) => {
        const clampTarget = Math.max(0, maxWatchedTimeRef.current);
        htmlRevertUntilRef.current = Date.now() + 800;
        lastHtmlTimeWallMsRef.current = 0;
        lastKnownTimeRef.current = clampTarget;
        if (Math.abs(video.currentTime - clampTarget) > 0.25) {
          video.currentTime = clampTarget;
        }
        notifyForwardSeekBlocked(clampTarget);
      },
      [notifyForwardSeekBlocked],
    );

    const applyHtmlInitialSeek = useCallback(() => {
      const video = htmlVideoRef.current;
      const target = initialTimeRef.current;
      if (!video || isYouTube) return;
      if (!Number.isFinite(target) || target < 5) {
        if (!hasAppliedHtmlInitialSeekRef.current) {
          htmlInitialSeekTargetRef.current = null;
        }
        return;
      }
      if (video.readyState < 1) return;

      const canUpgradeBeforePlayback =
        !hasUserInteractedWithPlaybackRef.current &&
        video.paused &&
        target > appliedInitialSeekTargetRef.current + 1;
      if (hasAppliedHtmlInitialSeekRef.current && !canUpgradeBeforePlayback) return;

      const duration = video.duration;
      const clampedTarget =
        typeof duration === "number" && Number.isFinite(duration) && duration > 0
          ? Math.min(target, Math.max(0, duration - 0.5))
          : target;

      htmlInitialSeekTargetRef.current = clampedTarget;
      appliedInitialSeekTargetRef.current = clampedTarget;
      lastKnownTimeRef.current = clampedTarget;
      maxWatchedTimeRef.current = Math.max(maxWatchedTimeRef.current, clampedTarget);
      hasAppliedHtmlInitialSeekRef.current = true;
      if (Math.abs(video.currentTime - clampedTarget) > 0.5) {
        video.currentTime = clampedTarget;
      }
    }, [isYouTube]);

    useEffect(() => {
      hasAppliedHtmlInitialSeekRef.current = false;
      hasUserInteractedWithPlaybackRef.current = false;
      htmlRevertUntilRef.current = 0;
      lastHtmlTimeWallMsRef.current = 0;
      lastYtTimeWallMsRef.current = 0;
      pausedByVisibilityRef.current = false;
      const seedTime = initialTimeRef.current >= 5 ? Math.floor(initialTimeRef.current) : 0;
      const seedMaxWatched =
        Number.isFinite(initialMaxWatchedTimeRef.current) && initialMaxWatchedTimeRef.current > 0
          ? Math.floor(initialMaxWatchedTimeRef.current)
          : 0;
      appliedInitialSeekTargetRef.current = seedTime;
      htmlInitialSeekTargetRef.current = seedTime >= 5 ? seedTime : null;
      maxWatchedTimeRef.current = Math.max(seedTime, seedMaxWatched);
      lastKnownTimeRef.current = seedTime;
    }, [videoUrl]);

    useEffect(() => {
      const floorInitial =
        Number.isFinite(initialTime) && initialTime >= 5 ? Math.floor(initialTime) : 0;
      const floorMaxWatched =
        Number.isFinite(initialMaxWatchedTime) && initialMaxWatchedTime > 0
          ? Math.floor(initialMaxWatchedTime)
          : 0;
      const nextFrontier = Math.max(floorInitial, floorMaxWatched);
      if (nextFrontier > maxWatchedTimeRef.current) {
        maxWatchedTimeRef.current = nextFrontier;
      }
      if (
        isYouTube &&
        videoId &&
        isYtReady &&
        !hasUserInteractedWithPlaybackRef.current &&
        floorInitial >= 5 &&
        floorInitial > appliedInitialSeekTargetRef.current + 1 &&
        ytPlayerRef.current
      ) {
        try {
          const st = ytPlayerRef.current.getPlayerState?.();
          if (st === -1 || st === 5) {
            appliedInitialSeekTargetRef.current = floorInitial;
            lastKnownTimeRef.current = floorInitial;
            hasYtInitialTimeSettledRef.current = false;
            ytPendingSeekRef.current = { target: floorInitial, expiresAt: Date.now() + 2500 };
            if (
              !(pauseOnHiddenRef.current && isPageInactive()) &&
              typeof ytPlayerRef.current.seekTo === "function"
            ) {
              ytPlayerRef.current.seekTo(floorInitial, true);
            } else if (typeof ytPlayerRef.current.cueVideoById === "function") {
              ytPlayerRef.current.cueVideoById({ videoId, startSeconds: floorInitial });
            }
          }
        } catch {}
      }
      applyHtmlInitialSeek();
    }, [
      videoUrl,
      isYouTube,
      videoId,
      isYtReady,
      applyHtmlInitialSeek,
      initialTime,
      initialMaxWatchedTime,
    ]);

    // ─── Modern Web API: Page Visibility & Window Focus Auto-Pause ───
    useEffect(() => {
      if (!pauseOnHidden || typeof document === "undefined" || typeof window === "undefined")
        return;

      let blurCheckTimer: ReturnType<typeof setTimeout> | null = null;

      const clearBlurCheck = () => {
        if (blurCheckTimer !== null) {
          clearTimeout(blurCheckTimer);
          blurCheckTimer = null;
        }
      };

      const pausePlaybackIfRunning = () => {
        let wasPlaying = false;
        if (isYouTube) {
          const player = ytPlayerRef.current;
          try {
            const state = player?.getPlayerState?.();
            // 1 = PLAYING, 3 = BUFFERING
            if (state === 1 || state === 3) {
              player.pauseVideo?.();
              wasPlaying = true;
            }
          } catch {}
        } else if (htmlVideoRef.current) {
          if (!htmlVideoRef.current.paused && !htmlVideoRef.current.ended) {
            htmlVideoRef.current.pause();
            wasPlaying = true;
          }
        }
        if (wasPlaying) {
          pausedByVisibilityRef.current = true;
        }
      };

      const notifyReturnedIfPaused = () => {
        clearBlurCheck();
        if (!isPageInactive() && pausedByVisibilityRef.current) {
          pausedByVisibilityRef.current = false;
          onPausedByVisibilityRef.current?.();
        }
      };

      const handleVisibilityChange = () => {
        if (isDocumentHidden()) {
          clearBlurCheck();
          pausePlaybackIfRunning();
        } else {
          notifyReturnedIfPaused();
        }
      };

      const handleWindowBlur = () => {
        clearBlurCheck();
        // Wait 50ms so clicking inside the child YouTube <iframe> keeps document.hasFocus() === true
        // while Alt+Tab or clicking another window/app flips document.hasFocus() to false.
        blurCheckTimer = setTimeout(() => {
          blurCheckTimer = null;
          if (isPageInactive()) {
            pausePlaybackIfRunning();
          }
        }, 50);
      };

      document.addEventListener("visibilitychange", handleVisibilityChange);
      window.addEventListener("blur", handleWindowBlur);
      window.addEventListener("focus", notifyReturnedIfPaused);
      return () => {
        clearBlurCheck();
        document.removeEventListener("visibilitychange", handleVisibilityChange);
        window.removeEventListener("blur", handleWindowBlur);
        window.removeEventListener("focus", notifyReturnedIfPaused);
      };
    }, [pauseOnHidden, isYouTube]);

    const handleYtReportedTime = useCallback(
      (t: number, explicitState?: number) => {
        if (typeof t !== "number" || !Number.isFinite(t)) return;

        const pendingSeek = ytPendingSeekRef.current;
        if (pendingSeek) {
          const hasCaughtUp = Math.abs(t - pendingSeek.target) <= 2.0;
          if (hasCaughtUp || Date.now() > pendingSeek.expiresAt) {
            ytPendingSeekRef.current = null;
          } else {
            return;
          }
        }

        const player = ytPlayerRef.current;
        const resolvedState = explicitState ?? player?.getPlayerState?.();
        const isPausedOrEnded = resolvedState === 2 || resolvedState === 0;
        const isUnstartedOrCued = resolvedState === -1 || resolvedState === 5;

        if (t === 0 && lastKnownTimeRef.current > 2 && !isPausedOrEnded) return;
        if (t === 0 && isUnstartedOrCued && lastKnownTimeRef.current > 0) return;

        const prevT = lastKnownTimeRef.current;
        const now = Date.now();
        const isPlaying = resolvedState === 1;
        const elapsedSec =
          lastYtTimeWallMsRef.current > 0 ? (now - lastYtTimeWallMsRef.current) / 1000 : 0;

        // Only advance the wall-clock anchor when playback actually moves to a distinct timestamp
        // (or on first playing tick), so stale repeated 250ms polls never collapse elapsedSec.
        if (isPlaying) {
          if (lastYtTimeWallMsRef.current === 0 || Math.abs(t - prevT) > 0.05) {
            lastYtTimeWallMsRef.current = now;
          }
        } else {
          lastYtTimeWallMsRef.current = 0;
        }

        let playbackRate = 1;
        try {
          playbackRate = player?.getPlaybackRate?.() || 1;
        } catch {
          playbackRate = 1;
        }
        const expectedDelta = isPlaying ? Math.max(0, elapsedSec) * playbackRate : 0;
        const unexpectedJump = Math.abs(t - prevT - expectedDelta);

        if (!hasYtInitialTimeSettledRef.current && t > 0) {
          // Ignore transient sub-second pre-start ticks before YouTube jumps to startSeconds
          if (initialTimeRef.current >= 5 && t < 1) {
            return;
          }
          hasYtInitialTimeSettledRef.current = true;
          if (Math.abs(t - initialTimeRef.current) <= 5.0) {
            const safeSettled = Math.min(t, initialTimeRef.current);
            maxWatchedTimeRef.current = Math.max(maxWatchedTimeRef.current, safeSettled);
            lastKnownTimeRef.current = t;
            if (isPlaying) {
              lastYtTimeWallMsRef.current = now;
            }
            onTimeUpdateRef.current?.(t);
            return;
          }
        }

        const cappedElapsed = Math.min(MAX_WALL_TICK_SECONDS, Math.max(0, elapsedSec));
        const maxAllowedAdvance = cappedElapsed * playbackRate + PLAYBACK_JITTER_SECONDS;

        if (restrictForwardSeekRef.current && hasYtInitialTimeSettledRef.current) {
          if (t > maxWatchedTimeRef.current + FORWARD_SEEK_TOLERANCE_SECONDS) {
            const isContinuousAdvance =
              isPlaying &&
              t - prevT <= maxAllowedAdvance &&
              t - maxWatchedTimeRef.current <= maxAllowedAdvance;

            if (isContinuousAdvance) {
              maxWatchedTimeRef.current = Math.max(maxWatchedTimeRef.current, t);
            } else {
              const clampTarget = Math.max(0, maxWatchedTimeRef.current);
              ytPendingSeekRef.current = { target: clampTarget, expiresAt: Date.now() + 2000 };
              lastKnownTimeRef.current = clampTarget;
              lastYtTimeWallMsRef.current = 0;
              try {
                player?.seekTo?.(clampTarget, true);
                if (resolvedState === 0) {
                  player?.pauseVideo?.();
                }
              } catch {}
              notifyForwardSeekBlocked(clampTarget);
              return;
            }
          } else if (isPlaying && t > maxWatchedTimeRef.current) {
            maxWatchedTimeRef.current = Math.max(maxWatchedTimeRef.current, t);
          }
        } else if (t > maxWatchedTimeRef.current) {
          maxWatchedTimeRef.current = t;
        }

        if (t > 0 || isPausedOrEnded) {
          lastKnownTimeRef.current = t;
        }
        onTimeUpdateRef.current?.(t);

        if (unexpectedJump > 2.5 && prevT >= 0 && resolvedState !== 0) {
          onSeekedRef.current?.(t);
        }
      },
      [notifyForwardSeekBlocked],
    );

    // ─── Modern Web API: Media Session Integration ───
    const handleMediaSessionPlay = useCallback(() => {
      if (pauseOnHiddenRef.current && isPageInactive()) {
        pausedByVisibilityRef.current = true;
        return;
      }
      if (isYouTube) {
        ytPlayerRef.current?.playVideo?.();
      } else {
        htmlVideoRef.current?.play().catch(() => {});
      }
    }, [isYouTube]);

    const handleMediaSessionPause = useCallback(() => {
      if (isYouTube) {
        ytPlayerRef.current?.pauseVideo?.();
      } else {
        htmlVideoRef.current?.pause();
      }
    }, [isYouTube]);

    const handleMediaSessionSeekBackward = useCallback(() => {
      const t = isYouTube
        ? ytPlayerRef.current?.getCurrentTime?.() || lastKnownTimeRef.current || 0
        : htmlVideoRef.current?.currentTime || 0;
      performSeekRef.current(Math.max(0, t - 10));
    }, [isYouTube]);

    const handleMediaSessionSeekForward = useCallback(() => {
      const t = isYouTube
        ? ytPlayerRef.current?.getCurrentTime?.() || lastKnownTimeRef.current || 0
        : htmlVideoRef.current?.currentTime || 0;
      if (restrictForwardSeekRef.current) {
        const maxAllowed = maxWatchedTimeRef.current;
        if (t >= maxAllowed - 0.5) {
          notifyForwardSeekBlocked(maxAllowed);
          return;
        }
        performSeekRef.current(Math.min(t + 10, maxAllowed));
        return;
      }
      performSeekRef.current(t + 10);
    }, [isYouTube, notifyForwardSeekBlocked]);

    useMediaSession({
      title,
      artist,
      album,
      artworkUrl,
      onPlay: handleMediaSessionPlay,
      onPause: handleMediaSessionPause,
      onSeekBackward: handleMediaSessionSeekBackward,
      onSeekForward: handleMediaSessionSeekForward,
      onNextLesson,
      onPreviousLesson,
    });

    // ─── Modern Web API: Screen Wake Lock Integration ───
    useEffect(() => {
      let wakeLock: any = null;

      const requestWakeLock = async () => {
        if (typeof navigator !== "undefined" && "wakeLock" in navigator) {
          try {
            wakeLock = await (navigator as any).wakeLock.request("screen");
          } catch {}
        }
      };

      const releaseWakeLock = () => {
        if (wakeLock) {
          wakeLock.release().catch(() => {});
          wakeLock = null;
        }
      };

      const video = htmlVideoRef.current;
      if (video) {
        video.addEventListener("play", requestWakeLock);
        video.addEventListener("pause", releaseWakeLock);
        video.addEventListener("ended", releaseWakeLock);
      }

      return () => {
        if (video) {
          video.removeEventListener("play", requestWakeLock);
          video.removeEventListener("pause", releaseWakeLock);
          video.removeEventListener("ended", releaseWakeLock);
        }
        releaseWakeLock();
      };
    }, [isYouTube]);

    // Keep HTML5 native caption track disabled (Off) by default
    useEffect(() => {
      if (
        htmlVideoRef.current &&
        htmlVideoRef.current.textTracks &&
        htmlVideoRef.current.textTracks.length > 0
      ) {
        for (let i = 0; i < htmlVideoRef.current.textTracks.length; i++) {
          htmlVideoRef.current.textTracks[i].mode = "disabled";
        }
      }
    }, [captionUrl]);

    // Cleanup YouTube player on unmount
    useEffect(() => {
      isUnmountedRef.current = false;
      return () => {
        isUnmountedRef.current = true;
        if (ytPlayerRef.current && typeof ytPlayerRef.current.destroy === "function") {
          try {
            ytPlayerRef.current.destroy();
          } catch {}
          ytPlayerRef.current = null;
        }
      };
    }, []);

    // Initialize or update YouTube Iframe Player
    useEffect(() => {
      if (!isYouTube || !videoId) return;

      let intervalId: NodeJS.Timeout | null = null;
      let isCancelled = false;

      // If player already exists and videoId changed, cue the new video dynamically
      if (
        ytPlayerRef.current &&
        typeof ytPlayerRef.current.cueVideoById === "function" &&
        activeVideoIdRef.current !== videoId
      ) {
        try {
          const startSeconds = initialTimeRef.current >= 5 ? Math.floor(initialTimeRef.current) : 0;
          const seedMaxWatched =
            Number.isFinite(initialMaxWatchedTimeRef.current) &&
            initialMaxWatchedTimeRef.current > 0
              ? Math.floor(initialMaxWatchedTimeRef.current)
              : 0;
          activeVideoIdRef.current = videoId;
          appliedInitialSeekTargetRef.current = startSeconds;
          if (
            startSeconds >= 5 &&
            !(pauseOnHiddenRef.current && isPageInactive()) &&
            typeof ytPlayerRef.current.loadVideoById === "function"
          ) {
            ytPendingSeekRef.current = { target: startSeconds, expiresAt: Date.now() + 2500 };
            ytPlayerRef.current.loadVideoById({ videoId, startSeconds });
          } else {
            ytPendingSeekRef.current = null;
            ytPlayerRef.current.cueVideoById({ videoId, startSeconds });
          }
          lastKnownTimeRef.current = startSeconds;
          maxWatchedTimeRef.current = Math.max(startSeconds, seedMaxWatched);
          lastYtTimeWallMsRef.current = 0;
          hasYtInitialTimeSettledRef.current = startSeconds < 5;
        } catch {
          try {
            ytPlayerRef.current?.destroy?.();
          } catch {}
          ytPlayerRef.current = null;
        }
      }

      // If player does not exist, initialize it inside mountPointRef
      if (!ytPlayerRef.current) {
        loadYouTubeIframeApi(() => {
          if (isCancelled || isUnmountedRef.current || !window.YT || !window.YT.Player) return;
          if (!mountPointRef.current) return;

          const startSeconds = initialTimeRef.current >= 5 ? Math.floor(initialTimeRef.current) : 0;
          const seedMaxWatched =
            Number.isFinite(initialMaxWatchedTimeRef.current) &&
            initialMaxWatchedTimeRef.current > 0
              ? Math.floor(initialMaxWatchedTimeRef.current)
              : 0;
          activeVideoIdRef.current = videoId;
          appliedInitialSeekTargetRef.current = startSeconds;
          lastKnownTimeRef.current = startSeconds;
          maxWatchedTimeRef.current = Math.max(startSeconds, seedMaxWatched);
          lastYtTimeWallMsRef.current = 0;
          ytPendingSeekRef.current = null;
          hasYtInitialTimeSettledRef.current = startSeconds < 5;

          try {
            mountPointRef.current.innerHTML = "";
            const dummyDiv = document.createElement("div");
            dummyDiv.id = containerIdRef.current;
            dummyDiv.className = "w-full h-full";
            mountPointRef.current.appendChild(dummyDiv);

            const playerInstance = new window.YT.Player(dummyDiv, {
              host: "https://www.youtube.com",
              videoId: videoId,
              playerVars: {
                autoplay: 0,
                controls: 1,
                rel: 0,
                enablejsapi: 1,
                modestbranding: 1,
                origin: typeof window !== "undefined" ? window.location.origin : undefined,
                ...(startSeconds > 0 ? { start: startSeconds } : {}),
              },
              events: {
                onReady: (event: any) => {
                  if (isUnmountedRef.current) return;
                  ytPlayerRef.current = event.target;
                  setIsYtReady(true);
                  const pendingStart =
                    initialTimeRef.current >= 5 ? Math.floor(initialTimeRef.current) : 0;
                  if (
                    pendingStart >= 5 &&
                    !hasUserInteractedWithPlaybackRef.current &&
                    !(pauseOnHiddenRef.current && isPageInactive())
                  ) {
                    appliedInitialSeekTargetRef.current = pendingStart;
                    lastKnownTimeRef.current = pendingStart;
                    hasYtInitialTimeSettledRef.current = false;
                    ytPendingSeekRef.current = {
                      target: pendingStart,
                      expiresAt: Date.now() + 2500,
                    };
                    try {
                      event.target?.seekTo?.(pendingStart, true);
                    } catch {}
                  }
                },
                onStateChange: (event: { data: number; target?: any }) => {
                  if (isUnmountedRef.current) return;
                  if (event.data === 1) {
                    if (pauseOnHiddenRef.current && isPageInactive()) {
                      pausedByVisibilityRef.current = true;
                      lastYtTimeWallMsRef.current = 0;
                      try {
                        event.target?.pauseVideo?.();
                      } catch {}
                      return;
                    }
                    hasUserInteractedWithPlaybackRef.current = true;
                    pausedByVisibilityRef.current = false;
                    if (lastYtTimeWallMsRef.current === 0) {
                      lastYtTimeWallMsRef.current = Date.now();
                    }
                  }
                  if (event.target && typeof event.target.getCurrentTime === "function") {
                    ytPlayerRef.current = event.target;
                    try {
                      handleYtReportedTime(event.target.getCurrentTime(), event.data);
                    } catch {}
                  }
                  if (event.data === 1) {
                    onPlayRef.current?.();
                  } else if (event.data === 2) {
                    lastYtTimeWallMsRef.current = 0;
                    onPauseRef.current?.();
                  } else if (event.data === 0) {
                    const dur =
                      typeof event.target?.getDuration === "function"
                        ? event.target.getDuration()
                        : 0;
                    if (!hasWatchedEnoughToEnd(dur)) {
                      const clampTarget = Math.max(0, maxWatchedTimeRef.current);
                      ytPendingSeekRef.current = {
                        target: clampTarget,
                        expiresAt: Date.now() + 2000,
                      };
                      lastKnownTimeRef.current = clampTarget;
                      lastYtTimeWallMsRef.current = 0;
                      try {
                        event.target?.seekTo?.(clampTarget, true);
                        event.target?.pauseVideo?.();
                      } catch {}
                      notifyForwardSeekBlocked(clampTarget);
                      return;
                    }
                    onEndedRef.current?.();
                  }
                },
              },
            });
            ytPlayerRef.current = playerInstance;
          } catch (err) {
            console.error("Failed to create YT.Player instance:", err);
          }
        });
      }

      // Poll current time & focus/visibility compliance for YouTube (catches Alt+Tab from/to iframe)
      intervalId = setInterval(() => {
        const player = ytPlayerRef.current;
        if (player && typeof player.getCurrentTime === "function") {
          try {
            if (pauseOnHiddenRef.current) {
              if (isPageInactive()) {
                const st = player.getPlayerState?.();
                if (st === 1 || st === 3) {
                  pausedByVisibilityRef.current = true;
                  lastYtTimeWallMsRef.current = 0;
                  player.pauseVideo?.();
                  return;
                }
              } else if (pausedByVisibilityRef.current) {
                pausedByVisibilityRef.current = false;
                onPausedByVisibilityRef.current?.();
              }
            }
            handleYtReportedTime(player.getCurrentTime());
          } catch {
            // Player may be unmounting or destroyed
          }
        }
      }, 250);

      return () => {
        isCancelled = true;
        if (intervalId) clearInterval(intervalId);
      };
    }, [isYouTube, videoId, handleYtReportedTime, hasWatchedEnoughToEnd, notifyForwardSeekBlocked]);

    // Raw YouTube postMessage listener to ensure fail-safe time tracking
    useEffect(() => {
      if (!isYouTube) return;

      const handleWindowMessage = (event: MessageEvent) => {
        if (!YOUTUBE_ALLOWED_ORIGINS.has(event.origin)) return;
        const iframeWin = ytPlayerRef.current?.getIframe?.()?.contentWindow;
        if (!iframeWin || event.source !== iframeWin) return;
        try {
          let data = event.data;
          if (typeof data === "string") {
            data = JSON.parse(data);
          }
          if (data && data.event === "infoDelivery" && data.info) {
            if (typeof data.info.currentTime === "number") {
              handleYtReportedTime(data.info.currentTime);
            }
          }
        } catch {}
      };

      window.addEventListener("message", handleWindowMessage);
      return () => {
        window.removeEventListener("message", handleWindowMessage);
      };
    }, [isYouTube, handleYtReportedTime]);

    const readCurrentTime = useCallback(() => {
      if (isYouTube) {
        const player = ytPlayerRef.current;
        if (player && typeof player.getCurrentTime === "function") {
          try {
            const t = player.getCurrentTime();
            if (typeof t === "number" && Number.isFinite(t) && t > 0) {
              lastKnownTimeRef.current = t;
              return t;
            }
          } catch {
            // Return cached fallback time
          }
        }
        return lastKnownTimeRef.current || 0;
      }
      const htmlTime = htmlVideoRef.current?.currentTime;
      return typeof htmlTime === "number" && Number.isFinite(htmlTime) ? htmlTime : 0;
    }, [isYouTube]);

    const readDuration = useCallback(() => {
      if (isYouTube) {
        const player = ytPlayerRef.current;
        if (player && typeof player.getDuration === "function") {
          try {
            const d = player.getDuration();
            if (typeof d === "number" && Number.isFinite(d) && d > 0) return d;
          } catch {}
        }
        return 0;
      }
      const d = htmlVideoRef.current?.duration;
      return typeof d === "number" && Number.isFinite(d) && d > 0 ? d : 0;
    }, [isYouTube]);

    const performSeek = useCallback(
      (seconds: number) => {
        const safeSeconds = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
        if (
          restrictForwardSeekRef.current &&
          safeSeconds > maxWatchedTimeRef.current + FORWARD_SEEK_TOLERANCE_SECONDS
        ) {
          notifyForwardSeekBlocked(maxWatchedTimeRef.current);
          return;
        }

        hasUserInteractedWithPlaybackRef.current = true;
        htmlInitialSeekTargetRef.current = null;
        hasYtInitialTimeSettledRef.current = true;
        lastKnownTimeRef.current = safeSeconds;
        lastYtTimeWallMsRef.current = Date.now();
        ytPendingSeekRef.current = { target: safeSeconds, expiresAt: Date.now() + 2000 };

        let willEmitNativeHtmlSeeked = false;
        if (isYouTube) {
          const player = ytPlayerRef.current;
          if (player) {
            try {
              const state = player.getPlayerState?.();
              if (
                (state === -1 || state === 5) &&
                safeSeconds === 0 &&
                typeof player.cueVideoById === "function" &&
                activeVideoIdRef.current
              ) {
                player.cueVideoById({ videoId: activeVideoIdRef.current, startSeconds: 0 });
              } else if (typeof player.seekTo === "function") {
                player.seekTo(safeSeconds, true);
              }
            } catch {
              // Ignore seek error if player not fully ready
            }
          }
        } else if (htmlVideoRef.current) {
          willEmitNativeHtmlSeeked =
            Math.abs(htmlVideoRef.current.currentTime - safeSeconds) > 0.05;
          htmlVideoRef.current.currentTime = safeSeconds;
        }

        onTimeUpdateRef.current?.(safeSeconds);
        if (!willEmitNativeHtmlSeeked) {
          onSeekedRef.current?.(safeSeconds);
        }
      },
      [isYouTube, notifyForwardSeekBlocked],
    );

    useLayoutEffect(() => {
      performSeekRef.current = performSeek;
    }, [performSeek]);

    const getMaxWatchedTime = useCallback(() => maxWatchedTimeRef.current, []);

    const resetMaxWatchedTime = useCallback((seconds = 0) => {
      const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
      maxWatchedTimeRef.current = safe;
      lastKnownTimeRef.current = safe;
    }, []);

    useImperativeHandle(
      ref,
      () => ({
        getCurrentTime: readCurrentTime,
        getDuration: readDuration,
        getMaxWatchedTime,
        resetMaxWatchedTime,
        seekTo: performSeek,
        play: () => {
          if (isYouTube) {
            const player = ytPlayerRef.current;
            if (player && typeof player.playVideo === "function") {
              try {
                player.playVideo();
              } catch {
                // Ignore play error
              }
            }
          } else if (htmlVideoRef.current) {
            htmlVideoRef.current.play().catch(() => {});
          }
        },
        pause: () => {
          if (isYouTube) {
            const player = ytPlayerRef.current;
            if (player && typeof player.pauseVideo === "function") {
              try {
                player.pauseVideo();
              } catch {
                // Ignore pause error
              }
            }
          } else if (htmlVideoRef.current) {
            htmlVideoRef.current.pause();
          }
        },
        get currentTime() {
          return readCurrentTime();
        },
        set currentTime(seconds: number) {
          performSeek(seconds);
        },
        get duration() {
          return readDuration();
        },
        togglePictureInPicture: async () => {
          if (typeof document === "undefined") return;
          if (htmlVideoRef.current && document.pictureInPictureEnabled) {
            try {
              if (document.pictureInPictureElement) {
                await document.exitPictureInPicture();
              } else {
                await htmlVideoRef.current.requestPictureInPicture();
              }
            } catch {}
          }
        },
        setPlaybackRate: (rate: number) => {
          if (isYouTube) {
            ytPlayerRef.current?.setPlaybackRate?.(rate);
          } else if (htmlVideoRef.current) {
            htmlVideoRef.current.playbackRate = rate;
          }
        },
      }),
      [
        isYouTube,
        readCurrentTime,
        readDuration,
        getMaxWatchedTime,
        resetMaxWatchedTime,
        performSeek,
      ],
    );

    if (isYouTube) {
      return (
        <div className="size-full relative rounded-2xl overflow-hidden bg-black [&_iframe]:size-full [&_iframe]:max-w-full">
          <div ref={mountPointRef} className="size-full" />
          {!isYtReady && (
            <div className="absolute inset-0 flex items-center justify-center bg-black/60 text-white text-xs font-semibold">
              Đang tải trình phát YouTube…
            </div>
          )}
        </div>
      );
    }

    const isInternalAsset =
      Boolean(videoUrl) && (videoUrl.startsWith("/") || videoUrl.includes("/coursera-assets/"));

    return (
      /* oxlint-disable-next-line jsx-a11y/media-has-caption */
      <video
        ref={htmlVideoRef}
        src={videoUrl || undefined}
        controls
        crossOrigin={isInternalAsset ? "use-credentials" : "anonymous"}
        onLoadedMetadata={applyHtmlInitialSeek}
        onTimeUpdate={() => {
          const video = htmlVideoRef.current;
          if (!video) return;
          const t = video.currentTime;
          const prevT = lastKnownTimeRef.current;
          const isInitialSeekPending = htmlInitialSeekTargetRef.current !== null;
          const now = Date.now();
          const wallElapsedSec =
            lastHtmlTimeWallMsRef.current > 0
              ? Math.min(
                  MAX_WALL_TICK_SECONDS,
                  Math.max(0, (now - lastHtmlTimeWallMsRef.current) / 1000),
                )
              : 0;
          if (!video.paused && !video.seeking) {
            lastHtmlTimeWallMsRef.current = now;
          }
          const playbackRate = video.playbackRate || 1;
          const maxAllowedAdvance = wallElapsedSec * playbackRate + PLAYBACK_JITTER_SECONDS;

          if (restrictForwardSeekRef.current && !isInitialSeekPending) {
            if (t > maxWatchedTimeRef.current + FORWARD_SEEK_TOLERANCE_SECONDS) {
              const isContinuousAdvance =
                !video.seeking &&
                !video.paused &&
                t - prevT <= maxAllowedAdvance &&
                t - maxWatchedTimeRef.current <= maxAllowedAdvance;

              if (isContinuousAdvance) {
                maxWatchedTimeRef.current = Math.max(maxWatchedTimeRef.current, t);
              } else {
                revertHtmlForwardSeek(video);
                return;
              }
            } else if (!video.seeking && !video.paused && t > maxWatchedTimeRef.current) {
              maxWatchedTimeRef.current = Math.max(maxWatchedTimeRef.current, t);
            }
          } else if (
            !restrictForwardSeekRef.current &&
            !video.seeking &&
            t > maxWatchedTimeRef.current
          ) {
            maxWatchedTimeRef.current = t;
          }

          if (t > 0) {
            lastKnownTimeRef.current = t;
          }
          if (
            htmlInitialSeekTargetRef.current !== null &&
            Math.abs(t - htmlInitialSeekTargetRef.current) > 2.5
          ) {
            htmlInitialSeekTargetRef.current = null;
          }
          onTimeUpdateRef.current?.(t);
        }}
        onSeeking={() => {
          const video = htmlVideoRef.current;
          if (!video) return;
          lastHtmlTimeWallMsRef.current = 0;
          const t = video.currentTime;
          if (
            htmlInitialSeekTargetRef.current !== null &&
            Math.abs(t - htmlInitialSeekTargetRef.current) <= 1.5
          ) {
            return;
          }
          if (
            Date.now() < htmlRevertUntilRef.current &&
            Math.abs(t - maxWatchedTimeRef.current) <= 1.5
          ) {
            return;
          }
          if (
            restrictForwardSeekRef.current &&
            t > maxWatchedTimeRef.current + FORWARD_SEEK_TOLERANCE_SECONDS
          ) {
            revertHtmlForwardSeek(video);
            return;
          }
          onSeekingRef.current?.();
        }}
        onSeeked={() => {
          const video = htmlVideoRef.current;
          if (!video) return;
          lastHtmlTimeWallMsRef.current = video.paused ? 0 : Date.now();
          const t = video.currentTime;
          if (
            Date.now() < htmlRevertUntilRef.current &&
            Math.abs(t - maxWatchedTimeRef.current) <= 1.5
          ) {
            htmlRevertUntilRef.current = 0;
            lastKnownTimeRef.current = t;
            return;
          }
          if (
            htmlInitialSeekTargetRef.current !== null &&
            Math.abs(t - htmlInitialSeekTargetRef.current) <= 1.5
          ) {
            maxWatchedTimeRef.current = Math.max(maxWatchedTimeRef.current, t);
            htmlInitialSeekTargetRef.current = null;
            lastKnownTimeRef.current = t;
            return;
          }
          htmlInitialSeekTargetRef.current = null;
          if (
            restrictForwardSeekRef.current &&
            t > maxWatchedTimeRef.current + FORWARD_SEEK_TOLERANCE_SECONDS
          ) {
            revertHtmlForwardSeek(video);
            return;
          }
          lastKnownTimeRef.current = t;
          onSeekedRef.current?.(t);
        }}
        onPlay={() => {
          const video = htmlVideoRef.current;
          if (pauseOnHiddenRef.current && isPageInactive()) {
            pausedByVisibilityRef.current = true;
            lastHtmlTimeWallMsRef.current = 0;
            video?.pause();
            return;
          }
          hasUserInteractedWithPlaybackRef.current = true;
          pausedByVisibilityRef.current = false;
          lastHtmlTimeWallMsRef.current = Date.now();
          onPlayRef.current?.();
        }}
        onPause={() => {
          lastHtmlTimeWallMsRef.current = 0;
          if (!htmlVideoRef.current?.ended) {
            onPauseRef.current?.();
          }
        }}
        onEnded={() => {
          const video = htmlVideoRef.current;
          lastHtmlTimeWallMsRef.current = 0;
          if (video && !hasWatchedEnoughToEnd(video.duration)) {
            revertHtmlForwardSeek(video);
            video.pause();
            return;
          }
          onEndedRef.current?.();
        }}
        aria-label={title}
        className={className}
      >
        {subtitleTracks && subtitleTracks.length > 0 ? (
          subtitleTracks
            .filter((t) => Boolean(t.vttUrl) && (t.isVisible || t.isDefault))
            .map((t) => {
              const isAiUnverified =
                !t.isDefault && t.verificationStatus !== SubtitleVerificationStatus.VERIFIED;
              const displayLabel = isAiUnverified
                ? `${t.label || t.language} (AI dịch tự động)`
                : t.label || t.language;
              return (
                <track
                  key={t.language}
                  kind="captions"
                  src={t.vttUrl}
                  srcLang={t.language || "vi"}
                  label={displayLabel}
                  default={t.isDefault}
                />
              );
            })
        ) : captionUrl ? (
          <track kind="captions" src={captionUrl} srcLang="vi" label="Tiếng Việt" default />
        ) : null}
      </video>
    );
  },
);
