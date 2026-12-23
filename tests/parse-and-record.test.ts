import { describe, expect, it } from "vitest";
import { buildExport } from "../src/core/exportFormat";
import { cleanText, parseClock, parseTitleLink, songKey } from "../src/core/parse";
import { SESSION_GAP_MS, placeInSession, toPlayRecord } from "../src/core/record";
import type { FinishedPlay } from "../src/core/playTracker";

describe("parseClock", () => {
  it.each([
    ["0:00", 0],
    ["3:07", 187],
    ["12:30", 750],
    ["1:02:45", 3765],
    ["-2:22", -142],
    [" 0:09 ", 9],
  ])("parses %s", (text, expected) => {
    expect(parseClock(text)).toBe(expected);
  });

  it.each([null, undefined, "", "abc", "3:", "1:2:3:4"])("rejects %s", (text) => {
    expect(parseClock(text)).toBeNull();
  });
});

describe("parseTitleLink", () => {
  it("reads a track ID from an album link with a track highlight", () => {
    expect(parseTitleLink("/album/4aawyAB9vmqN3uQ7FjRGTy?highlight=spotify:track:3n3Ppam7vgaVa1iaRUc9Lp")).toEqual({
      kind: "track",
      trackId: "3n3Ppam7vgaVa1iaRUc9Lp",
    });
  });

  it("reads URL-encoded track URIs", () => {
    expect(parseTitleLink("/album/x?uri=spotify%3Atrack%3Aabc123").trackId).toBe("abc123");
  });

  it("reads a direct track link", () => {
    expect(parseTitleLink("/track/abc123")).toEqual({ kind: "track", trackId: "abc123" });
  });

  it("treats an album link without a track as a song", () => {
    expect(parseTitleLink("/album/xyz")).toEqual({ kind: "track", trackId: null });
  });

  it("recognizes podcasts", () => {
    expect(parseTitleLink("/episode/xyz").kind).toBe("episode");
  });

  it("treats outside links and missing links as ads", () => {
    expect(parseTitleLink("https://example.com/promo").kind).toBe("ad");
    expect(parseTitleLink(null).kind).toBe("ad");
  });
});

describe("songKey", () => {
  it("ignores case and extra spaces", () => {
    expect(songKey("  Blinding  Lights", "The Weeknd ")).toBe(songKey("blinding lights", "the weeknd"));
    expect(cleanText(" a \n b ")).toBe("a b");
  });
});

describe("sessions", () => {
  const finished = (startedAt: number, skipped: boolean | null): FinishedPlay => ({
    songKey: "artist::song",
    title: "Song",
    artist: "Artist",
    trackId: null,
    durationSec: 200,
    startPositionSec: 0,
    listenedSec: 50,
    fractionListened: 0.25,
    skipped,
    endReason: skipped ? "skipped" : "completed",
    seekCount: 0,
    startedAt,
    endedAt: startedAt + 50_000,
    shuffle: null,
    repeat: null,
  });

  let n = 0;
  const newId = () => `session-${++n}`;

  it("starts a session on the first play", () => {
    const placement = placeInSession(null, finished(0, true), newId);
    expect(placement).toMatchObject({ sessionPosition: 1, previousSkipped: null });
  });

  it("continues the session and remembers the previous skip", () => {
    const first = placeInSession(null, finished(0, true), newId);
    const second = placeInSession(first.next, finished(60_000, false), newId);
    expect(second).toMatchObject({ sessionId: first.sessionId, sessionPosition: 2, previousSkipped: true });
  });

  it("starts a new session after a 30 minute gap", () => {
    const first = placeInSession(null, finished(0, true), newId);
    const later = placeInSession(first.next, finished(50_000 + SESSION_GAP_MS + 1, false), newId);
    expect(later.sessionId).not.toBe(first.sessionId);
    expect(later).toMatchObject({ sessionPosition: 1, previousSkipped: null });
  });

  it("builds a flat record with time-of-day features", () => {
    const startedAt = new Date(2026, 0, 5, 14, 30).getTime(); // Monday 2:30pm local
    const record = toPlayRecord(finished(startedAt, true), placeInSession(null, finished(startedAt, true), newId), "id-1");
    expect(record).toMatchObject({ id: "id-1", hourOfDay: 14, dayOfWeek: 1, sessionPosition: 1, skipped: true });
    expect(Object.values(record).every((v) => v === null || typeof v !== "object")).toBe(true);
  });
});

describe("export", () => {
  it("sorts plays oldest first and includes the settings used", () => {
    const file = buildExport([{ startedAt: 2 } as never, { startedAt: 1 } as never], [], new Date(0));
    expect(file.plays.map((p) => p.startedAt)).toEqual([1, 2]);
    expect(file).toMatchObject({ schemaVersion: 1, settings: { skipThreshold: 0.5, burnoutMinRateIncrease: 0.3 } });
  });
});
