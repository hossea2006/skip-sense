import { describe, expect, it } from "vitest";
import {
  initialState,
  resumeOrInterrupt,
  step,
  type CurrentPlay,
  type FinishedPlay,
  type TrackerState,
} from "../src/core/playTracker";
import type { PlayerSnapshot } from "../src/core/types";

const T0 = 1_700_000_000_000;

function snap(overrides: Partial<PlayerSnapshot> = {}): PlayerSnapshot {
  return {
    kind: "track",
    title: "Song A",
    artist: "Artist",
    trackId: "a1",
    positionSec: 0,
    durationSec: 200,
    isPlaying: true,
    shuffle: false,
    repeat: "off",
    ...overrides,
  };
}

/**
 * Drives the tracker like the real content script: one snapshot per second.
 * Each entry is [seconds since start, snapshot].
 */
function run(ticks: Array<[number, PlayerSnapshot | null]>, start: TrackerState = initialState()) {
  let state = start;
  const finished: FinishedPlay[] = [];
  for (const [sec, snapshot] of ticks) {
    const result = step(state, snapshot, T0 + sec * 1000);
    state = result.state;
    if (result.finished) finished.push(result.finished);
  }
  return { state, finished };
}

/** Normal playback of a song from `from` to `to` seconds, starting at wall-clock second `at`. */
function playing(song: Partial<PlayerSnapshot>, from: number, to: number, at = from) {
  const ticks: Array<[number, PlayerSnapshot]> = [];
  for (let pos = from; pos <= to; pos++) ticks.push([at + (pos - from), snap({ ...song, positionSec: pos })]);
  return ticks;
}

const A = { title: "Song A", trackId: "a1" };
const B = { title: "Song B", trackId: "b1" };

describe("play tracker", () => {
  it("records a full listen as completed", () => {
    const { finished } = run([...playing(A, 0, 199), ...playing(B, 0, 2, 200)]);

    expect(finished).toHaveLength(1);
    expect(finished[0]).toMatchObject({ title: "Song A", endReason: "completed", skipped: false });
    expect(finished[0]!.listenedSec).toBeGreaterThanOrEqual(198);
  });

  it("records a song changed after 30 seconds as skipped", () => {
    const { finished } = run([...playing(A, 0, 30), ...playing(B, 0, 2, 31)]);

    expect(finished[0]).toMatchObject({ title: "Song A", endReason: "skipped", skipped: true });
    expect(finished[0]!.listenedSec).toBe(30);
  });

  it("doesn't count paused time as listening", () => {
    const paused = Array.from({ length: 300 }, (_, i): [number, PlayerSnapshot] => [41 + i, snap({ ...A, positionSec: 40, isPlaying: false })]);
    const { finished } = run([
      ...playing(A, 0, 40),
      ...paused,
      ...playing(A, 40, 90, 341),
      ...playing(B, 0, 2, 392),
    ]);

    expect(finished[0]!.listenedSec).toBe(90);
    expect(finished[0]!.endReason).toBe("skipped"); // 90 of 200 seconds
  });

  it("doesn't count a forward seek as listening", () => {
    // Listen 20s, seek to 3:10, play to the end of the song.
    const { finished } = run([...playing(A, 0, 20), ...playing(A, 190, 199, 21), ...playing(B, 0, 2, 31)]);

    expect(finished[0]).toMatchObject({ endReason: "skipped", seekCount: 1 });
    expect(finished[0]!.listenedSec).toBe(29); // 20s + 9s after the seek
  });

  it("counts re-listening after seeking back", () => {
    // Play 0-100, seek back to 0, play 0-100 again: 200s heard of a 200s song.
    const { finished } = run([...playing(A, 0, 100), ...playing(A, 0, 100, 101), ...playing(B, 0, 2, 202)]);

    expect(finished[0]).toMatchObject({ endReason: "completed", seekCount: 1 });
    expect(finished[0]!.listenedSec).toBe(200);
  });

  it("treats restarting mid-song (Previous button) as a seek, not a new play", () => {
    const { finished } = run([...playing(A, 0, 60), ...playing(A, 0, 10, 61), ...playing(B, 0, 2, 72)]);

    expect(finished).toHaveLength(1);
    expect(finished[0]!.seekCount).toBe(1);
  });

  it("splits repeat-one into separate plays", () => {
    const { finished, state } = run([...playing(A, 0, 199), ...playing(A, 0, 199, 200), ...playing(A, 0, 5, 400)]);

    expect(finished).toHaveLength(2);
    expect(finished.every((p) => p.endReason === "completed")).toBe(true);
    expect(state.current?.title).toBe("Song A"); // third time round, in progress
  });

  it("doesn't create a play when the queue ends and the song resets paused", () => {
    const { finished, state } = run([
      ...playing(A, 0, 199),
      [200, snap({ ...A, positionSec: 0, isPlaying: false })],
      [201, snap({ ...A, positionSec: 0, isPlaying: false })],
    ]);

    expect(finished).toHaveLength(1);
    expect(finished[0]!.endReason).toBe("completed");
    expect(state.current).toBeNull();
  });

  it("drops a repeat play that was skipped straight away", () => {
    const { finished } = run([...playing(A, 0, 199), ...playing(A, 0, 1, 200), ...playing(B, 0, 2, 202)]);

    expect(finished).toHaveLength(1); // only the full play of A
  });

  it("never records ads, and ends the song before them normally", () => {
    const ad = (sec: number): [number, PlayerSnapshot] => [sec, snap({ kind: "ad", title: "Buy stuff", artist: "Advertiser", trackId: null, positionSec: sec - 200, durationSec: 30 })];
    const { finished } = run([
      ...playing(A, 0, 199),
      ...Array.from({ length: 30 }, (_, i) => ad(200 + i)),
      ...playing(B, 0, 2, 230),
    ]);

    expect(finished).toHaveLength(1);
    expect(finished[0]).toMatchObject({ title: "Song A", endReason: "completed" });
  });

  it("ignores a one-tick glitch where the title and artist don't match", () => {
    const { finished, state } = run([
      ...playing(A, 0, 50),
      [51, snap({ title: "Song B", artist: "Artist", positionSec: 51 })], // half-updated page
      ...playing(A, 52, 60, 52),
    ]);

    expect(finished).toHaveLength(0);
    expect(state.current?.title).toBe("Song A");
    expect(state.current!.listenedSec).toBe(60);
  });

  it("judges a song joined mid-way against the part that was left", () => {
    // Page opened at 2:00 of a 3:20 song, listened to the end: 80 of 80 seconds.
    const { finished } = run([...playing(A, 120, 199), ...playing(B, 0, 2, 80)]);

    expect(finished[0]).toMatchObject({ endReason: "completed", startPositionSec: 120 });
  });

  it("waits while the player can't be read", () => {
    const { state, finished } = run([[0, null], [1, null]]);
    expect(state.current).toBeNull();
    expect(finished).toHaveLength(0);
  });
});

describe("resume after reload", () => {
  const pending: CurrentPlay = {
    songKey: "artist::song a",
    title: "Song A",
    artist: "Artist",
    trackId: "a1",
    durationSec: 200,
    startPositionSec: 0,
    listenedSec: 60,
    seekCount: 0,
    startedAt: T0,
    lastTickAt: T0 + 60_000,
    lastPositionSec: 60,
    shuffle: false,
    repeat: "off",
    fromRepeat: false,
  };

  it("keeps counting the same play if the song is back where it was", () => {
    const now = T0 + 70_000;
    const { current, interrupted } = resumeOrInterrupt(pending, snap({ ...A, positionSec: 61, isPlaying: false }), now);

    expect(interrupted).toBeNull();
    expect(current).toMatchObject({ listenedSec: 60, lastTickAt: now, lastPositionSec: 61 });
  });

  it("saves the old play as interrupted if a different song is showing", () => {
    const { current, interrupted } = resumeOrInterrupt(pending, snap(B), T0 + 70_000);

    expect(current).toBeNull();
    expect(interrupted).toMatchObject({ title: "Song A", endReason: "interrupted", skipped: null });
  });

  it("saves the old play as interrupted if the tab was closed for a long time", () => {
    const { interrupted } = resumeOrInterrupt(pending, snap({ ...A, positionSec: 60 }), T0 + 3 * 60 * 60_000);
    expect(interrupted?.endReason).toBe("interrupted");
  });
});
