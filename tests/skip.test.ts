import { describe, expect, it } from "vitest";
import { classifyPlay, mostSkipped, overallStats, songStats, type PlayLike } from "../src/core/skip";

function play(song: string, skipped: boolean | null, startedAt = 0): PlayLike {
  return {
    songKey: `artist::${song}`,
    title: song,
    artist: "Artist",
    startedAt,
    skipped,
    endReason: skipped === null ? "interrupted" : skipped ? "skipped" : "completed",
  };
}

describe("classifyPlay", () => {
  it("is a skip below 50%", () => {
    expect(classifyPlay(99, 200)).toMatchObject({ skipped: true, endReason: "skipped" });
  });

  it("is not a skip at exactly 50%", () => {
    expect(classifyPlay(100, 200)).toMatchObject({ skipped: false, endReason: "completed", fractionListened: 0.5 });
  });

  it("caps the fraction at 1 when parts were heard twice", () => {
    expect(classifyPlay(300, 200).fractionListened).toBe(1);
  });

  it("measures against the part of the song left when tracking started", () => {
    expect(classifyPlay(80, 200, 120)).toMatchObject({ skipped: false, fractionListened: 1 });
  });

  it("can't judge a play with no known duration", () => {
    expect(classifyPlay(30, 0)).toMatchObject({ skipped: null, endReason: "interrupted" });
  });
});

describe("skip stats", () => {
  const plays = [
    play("a", true, 1), play("a", true, 2), play("a", false, 3),
    play("b", true, 4), play("b", true, 5), play("b", true, 6), play("b", false, 7),
    play("c", false, 8),
    play("a", null, 9), // interrupted: ignored
  ];

  it("counts plays and skips per song, ignoring interrupted plays", () => {
    const a = songStats(plays).find((s) => s.title === "a")!;
    expect(a).toMatchObject({ plays: 3, skips: 2 });
    expect(a.skipRate).toBeCloseTo(2 / 3);
  });

  it("lists most skipped songs first and leaves out songs never skipped", () => {
    expect(mostSkipped(plays).map((s) => s.title)).toEqual(["b", "a"]);
  });

  it("breaks ties on skip count by skip rate", () => {
    const tied = [play("x", true, 1), play("x", true, 2), play("y", true, 3), play("y", true, 4), play("y", false, 5)];
    expect(mostSkipped(tied).map((s) => s.title)).toEqual(["x", "y"]);
  });

  it("summarizes everything", () => {
    expect(overallStats(plays)).toMatchObject({ counted: 8, skips: 5, interrupted: 1 });
  });
});
