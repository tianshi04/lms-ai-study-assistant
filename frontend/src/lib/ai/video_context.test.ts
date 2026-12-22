import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { buildVideoContext, formatTranscriptLines, type TranscriptCue } from "./video_context.ts";

// One cue every 6 seconds: line 1 at 00:00, line 2 at 00:06, ...
const cues: TranscriptCue[] = Array.from({ length: 50 }, (_, i) => ({
  timestampSeconds: i * 6,
  text: `câu ${i + 1}`,
}));
const at = (seconds: number, source: readonly TranscriptCue[] = cues) =>
  buildVideoContext({ title: "Bài 1", seconds, transcriptPath: "/t.vtt", cues: source });
const playing = (nearby: string[] | undefined) => nearby?.filter((l) => l.endsWith("(đang phát)"));

describe("buildVideoContext", () => {
  it("reports the exact second instead of a rounded one", () => {
    assert.equal(at(89.9).position, "01:29");
    assert.equal(at(76).position, "01:16");
    assert.equal(at(88).position, "01:28");
  });

  it("picks the cue being spoken, not the closest upcoming one", () => {
    const context = at(89.9);
    assert.equal(context.currentLine, 15);
    assert.deepEqual(playing(context.nearby), ["15: [01:24] câu 15 (đang phát)"]);
  });

  it("switches cue exactly at its start", () => {
    assert.equal(at(89.99).currentLine, 15);
    assert.equal(at(90).currentLine, 16);
  });

  it("keeps the last spoken cue during a silence", () => {
    const gap = [
      { timestampSeconds: 0, text: "a" },
      { timestampSeconds: 100, text: "b" },
    ];
    const context = at(60, gap);
    assert.equal(context.currentLine, 1);
    assert.deepEqual(context.nearby, ["1: [00:00] a (đang phát)"]);
  });

  it("limits lines to 30 seconds before and 10 seconds after", () => {
    const { nearby } = at(120);
    assert.equal(nearby?.[0], "16: [01:30] câu 16");
    assert.equal(nearby?.at(-1), "22: [02:06] câu 22");
  });

  it("handles the start and the end of the video", () => {
    assert.equal(at(0).currentLine, 1);
    const end = at(9999);
    assert.equal(end.currentLine, 50);
    assert.equal(end.nearby?.length, 2);
  });

  it("has no current line before the first cue", () => {
    const context = at(2, [{ timestampSeconds: 5, text: "mở đầu" }]);
    assert.equal(context.currentLine, undefined);
    assert.deepEqual(context.nearby, ["1: [00:05] mở đầu"]);
  });

  it("sends only the position when there is no transcript", () => {
    assert.deepEqual(at(89, []), { title: "Bài 1", position: "01:29" });
  });

  it("bounds the size and keeps the current cue when cues are very long", () => {
    const long = cues.map((cue) => ({ ...cue, text: "x".repeat(4000) }));
    const { nearby } = at(120, long);
    assert.equal(nearby?.length, 1);
    assert.ok((nearby?.[0].length ?? 0) < 1600);
    assert.ok(nearby?.[0].startsWith("21: "));
  });

  it("uses the same line numbers and text as the transcript file", () => {
    const multiline = [
      { timestampSeconds: 0, text: "dòng một\ndòng hai" },
      { timestampSeconds: 4, text: "tiếp" },
    ];
    const lines = formatTranscriptLines(multiline);
    assert.deepEqual(lines, ["[00:00] dòng một dòng hai", "[00:04] tiếp"]);
    assert.equal(at(1, multiline).nearby?.[0], `1: ${lines[0]} (đang phát)`);
  });
});
