/**
 * Describes where the learner is in a lesson video, for the AI tutor.
 *
 * Only a few transcript lines around the playback position are sent. Line numbers match
 * `read_file` on the lesson's `transcript.vtt`, so the tutor can read further from there.
 * Has no dependency on React or generated stubs, so it runs directly under `node --test`.
 */
import { formatTime } from "../format_time.ts";

export interface TranscriptCue {
  timestampSeconds: number;
  text: string;
}

export interface VideoContext {
  title: string;
  position: string;
  transcriptPath?: string;
  currentLine?: number;
  totalLines?: number;
  nearby?: string[];
}

const NEARBY_BEFORE_SECONDS = 30;
const NEARBY_AFTER_SECONDS = 10;
const NEARBY_MAX_CHARS = 1500;
const CURRENT_LINE_MARKER = " (đang phát)";

/** One line per cue; the single format used by both `read_file` and the nearby lines. */
export function formatTranscriptLines(cues: readonly TranscriptCue[]): string[] {
  return cues.map(
    (cue) => `[${formatTime(cue.timestampSeconds)}] ${cue.text.replace(/\s+/g, " ").trim()}`,
  );
}

/** Index of the last cue that has started at `seconds`, or -1 before the first cue. */
export function findCurrentCueIndex(cues: readonly TranscriptCue[], seconds: number): number {
  let current = -1;
  for (let i = 0; i < cues.length; i += 1) {
    const start = cues[i].timestampSeconds;
    if (start <= seconds && (current === -1 || start >= cues[current].timestampSeconds)) {
      current = i;
    }
  }
  return current;
}

function buildNearbyLines(
  cues: readonly TranscriptCue[],
  current: number,
  seconds: number,
): string[] {
  const lines = formatTranscriptLines(cues);
  const nearby: string[] = [];
  let budget = NEARBY_MAX_CHARS;

  const take = (index: number): string | null => {
    const marker = index === current ? CURRENT_LINE_MARKER : "";
    const line = `${index + 1}: ${lines[index]}`;
    if (line.length > budget) {
      // A single oversized cue is clipped; any other line that does not fit is left out.
      if (index !== current) return null;
      budget = 0;
      return `${line.slice(0, NEARBY_MAX_CHARS)}…${marker}`;
    }
    budget -= line.length;
    return line + marker;
  };

  if (current >= 0) {
    const line = take(current);
    if (line) nearby.push(line);
  }
  // The previous cue is always relevant, even when cues are longer than the time window.
  for (let i = current - 1; i >= 0; i -= 1) {
    const inWindow = cues[i].timestampSeconds >= seconds - NEARBY_BEFORE_SECONDS;
    if (!inWindow && i !== current - 1) break;
    const line = take(i);
    if (!line) break;
    nearby.unshift(line);
  }
  for (let i = current + 1; i < cues.length; i += 1) {
    if (cues[i].timestampSeconds > seconds + NEARBY_AFTER_SECONDS) break;
    const line = take(i);
    if (!line) break;
    nearby.push(line);
  }
  return nearby;
}

export function buildVideoContext({
  title,
  seconds,
  transcriptPath,
  cues,
}: {
  title: string;
  seconds: number;
  transcriptPath: string | null;
  cues: readonly TranscriptCue[];
}): VideoContext {
  const position = formatTime(seconds);
  if (!transcriptPath || cues.length === 0) return { title, position };

  const current = findCurrentCueIndex(cues, seconds);
  return {
    title,
    position,
    transcriptPath,
    ...(current >= 0 ? { currentLine: current + 1 } : {}),
    totalLines: cues.length,
    nearby: buildNearbyLines(cues, current, seconds),
  };
}
