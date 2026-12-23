import { describe, expect, it } from "vitest";
import {
  BURNOUT,
  analyzeSong,
  daysUntilReminder,
  detectBurnout,
  dismissCooling,
  isReminderDue,
  skipRateSeries,
  updateCoolingList,
  type CoolingEntry,
} from "../src/core/burnout";
import type { PlayLike } from "../src/core/skip";

const DAY = 24 * 60 * 60 * 1000;
const NOW = 1_700_000_000_000;

/** Plays of one song from a string like "..SS.S", oldest first: S = skip, . = completed. */
function history(pattern: string, song = "song", startAt = 0): PlayLike[] {
  return [...pattern].map((c, i) => ({
    songKey: `artist::${song}`,
    title: song,
    artist: "Artist",
    startedAt: startAt + i * 1000,
    skipped: c === "S",
    endReason: c === "S" ? "skipped" : "completed",
  }));
}

describe("analyzeSong", () => {
  it("needs 10 recent and 5 earlier plays", () => {
    expect(analyzeSong(history("....SSSSSSSSSS"))).toBeNull(); // 14 plays
    expect(analyzeSong(history(".....SSSSSSSSSS"))).not.toBeNull(); // 15 plays
  });

  it("ignores interrupted plays when counting", () => {
    const plays = history(".....SSSSSSSSS"); // 14 counted
    plays.push({ ...plays[0]!, startedAt: 99_000, skipped: null, endReason: "interrupted" });
    expect(analyzeSong(plays)).toBeNull();
  });

  it("flags a 30-point jump exactly", () => {
    // Earlier: 0/10 skipped. Recent: 3/10 skipped.
    const result = analyzeSong(history("..........SSS......."))!;
    expect(result.earlierSkipRate).toBe(0);
    expect(result.recentSkipRate).toBeCloseTo(0.3);
    expect(result.flagged).toBe(true);
  });

  it("flags 30 points even when floating point math is inexact", () => {
    // Earlier 4/10 = 0.4, recent 7/10 = 0.7; 0.7 - 0.4 is 0.29999999999999993 in JS.
    const result = analyzeSong(history("SSSS......" + "SSSSSSS..."))!;
    expect(result.flagged).toBe(true);
  });

  it("doesn't flag a smaller jump", () => {
    // Earlier: 1/5 = 20%. Recent: 4/10 = 40%. Only 20 points.
    expect(analyzeSong(history("S...." + "SSSS......"))!.flagged).toBe(false);
  });

  it("doesn't flag a song you always skipped", () => {
    expect(analyzeSong(history("SSSSSSSSSSSSSSS"))!.flagged).toBe(false);
  });

  it("compares the last 10 plays with all earlier plays", () => {
    const result = analyzeSong(history("." .repeat(20) + "S".repeat(10)))!;
    expect(result).toMatchObject({ recentPlays: 10, earlierPlays: 20, recentSkipRate: 1, earlierSkipRate: 0 });
  });

  it("uses play order by time, not storage order", () => {
    const plays = history(".....SSSSSSSSSS").reverse();
    expect(analyzeSong(plays)!.flagged).toBe(true);
  });
});

describe("detectBurnout", () => {
  it("returns only flagged songs", () => {
    const plays = [...history(".....SSSSSSSSSS", "burnt"), ...history("...............", "fine")];
    expect(detectBurnout(plays).map((r) => r.title)).toEqual(["burnt"]);
  });
});

describe("cooling-off list", () => {
  const burnt = history(".....SSSSSSSSSS", "burnt");

  it("adds a flagged song", () => {
    const list = updateCoolingList([], burnt, NOW);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ title: "burnt", status: "cooling", flaggedAt: NOW });
  });

  it("keeps the original flag date when checked again", () => {
    const list = updateCoolingList(updateCoolingList([], burnt, NOW), burnt, NOW + DAY);
    expect(list).toHaveLength(1);
    expect(list[0]!.flaggedAt).toBe(NOW);
  });

  it("never removes a song on its own, even if it recovers", () => {
    const list = updateCoolingList([], burnt, NOW);
    const recovered = [...burnt, ...history("..........", "burnt", 100_000)];
    expect(updateCoolingList(list, recovered, NOW + DAY)[0]!.status).toBe("cooling");
  });

  it("doesn't flag a dismissed song again until it has 10 new plays", () => {
    const dismissedAt = 50_000;
    const list = dismissCooling(updateCoolingList([], burnt, NOW), "artist::burnt", dismissedAt);

    const nineMore = [...burnt, ...history("SSSSSSSSS", "burnt", 60_000)];
    expect(updateCoolingList(list, nineMore, NOW)[0]!.status).toBe("dismissed");

    const tenMore = [...burnt, ...history("SSSSSSSSSS", "burnt", 60_000)];
    expect(updateCoolingList(list, tenMore, NOW)[0]!.status).toBe("cooling");
  });
});

describe("reminders", () => {
  const entry: CoolingEntry = {
    songKey: "artist::burnt",
    title: "burnt",
    artist: "Artist",
    flaggedAt: NOW,
    recentSkipRate: 0.9,
    earlierSkipRate: 0.1,
    status: "cooling",
    dismissedAt: null,
  };

  it("is due after 3 weeks", () => {
    expect(isReminderDue(entry, NOW + 20 * DAY)).toBe(false);
    expect(isReminderDue(entry, NOW + BURNOUT.COOL_OFF_MS)).toBe(true);
  });

  it("is never due for a dismissed song", () => {
    expect(isReminderDue({ ...entry, status: "dismissed" }, NOW + 30 * DAY)).toBe(false);
  });

  it("counts down the days", () => {
    expect(daysUntilReminder(entry, NOW)).toBe(21);
    expect(daysUntilReminder(entry, NOW + 20.5 * DAY)).toBe(1);
    expect(daysUntilReminder(entry, NOW + 30 * DAY)).toBe(0);
  });
});

describe("skipRateSeries", () => {
  it("gives one point per 5 plays", () => {
    expect(skipRateSeries(history("....." + "SS..." + "SSSSS"))).toEqual([0, 0.4, 1]);
  });

  it("includes a final partial block of 2 or more", () => {
    expect(skipRateSeries(history("....." + "SS"))).toEqual([0, 1]);
    expect(skipRateSeries(history("....." + "S"))).toEqual([0]);
  });
});
