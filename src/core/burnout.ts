// Burnout detection and the cooling-off list. Pure functions.
//
// A song is "burning out" when you've started skipping it much more than you
// used to: the skip rate of its last 10 plays is at least 30 percentage
// points higher than the rate of all the plays before them.

import { isCounted, type PlayLike } from "./skip";

const DAY_MS = 24 * 60 * 60 * 1000;

export const BURNOUT = {
  RECENT_PLAYS: 10,
  MIN_EARLIER_PLAYS: 5,
  /** 0.30 = 30 percentage points. */
  MIN_RATE_INCREASE: 0.3,
  COOL_OFF_MS: 21 * DAY_MS,
  /** Plays per point in the per-song skip rate chart. */
  CHART_WINDOW: 5,
} as const;

// Skip rates are fractions like 0.7 - 0.4, which isn't exactly 0.3 in
// floating point. Without this, an exact 30-point increase could be missed.
const EPSILON = 1e-9;

export interface BurnoutResult {
  songKey: string;
  title: string;
  artist: string;
  recentSkipRate: number;
  earlierSkipRate: number;
  recentPlays: number;
  earlierPlays: number;
  flagged: boolean;
}

function skipRate(plays: readonly PlayLike[]): number {
  return plays.length ? plays.filter((p) => p.skipped).length / plays.length : 0;
}

/** Oldest first, counted plays only. */
function countedInOrder(plays: readonly PlayLike[]): PlayLike[] {
  return plays.filter(isCounted).sort((a, b) => a.startedAt - b.startedAt);
}

/**
 * Compares one song's last 10 plays with all earlier plays.
 * Returns null if there isn't enough history yet (10 recent + 5 earlier).
 */
export function analyzeSong(songPlays: readonly PlayLike[]): BurnoutResult | null {
  const counted = countedInOrder(songPlays);
  if (counted.length < BURNOUT.RECENT_PLAYS + BURNOUT.MIN_EARLIER_PLAYS) return null;

  const recent = counted.slice(-BURNOUT.RECENT_PLAYS);
  const earlier = counted.slice(0, -BURNOUT.RECENT_PLAYS);
  const recentSkipRate = skipRate(recent);
  const earlierSkipRate = skipRate(earlier);
  const latest = counted[counted.length - 1]!;

  return {
    songKey: latest.songKey,
    title: latest.title,
    artist: latest.artist,
    recentSkipRate,
    earlierSkipRate,
    recentPlays: recent.length,
    earlierPlays: earlier.length,
    flagged: recentSkipRate - earlierSkipRate >= BURNOUT.MIN_RATE_INCREASE - EPSILON,
  };
}

export function groupBySong<T extends PlayLike>(plays: readonly T[]): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const play of plays) {
    const group = groups.get(play.songKey);
    if (group) group.push(play);
    else groups.set(play.songKey, [play]);
  }
  return groups;
}

/** Every song that is currently burning out. */
export function detectBurnout(plays: readonly PlayLike[]): BurnoutResult[] {
  const flagged: BurnoutResult[] = [];
  for (const songPlays of groupBySong(plays).values()) {
    const result = analyzeSong(songPlays);
    if (result?.flagged) flagged.push(result);
  }
  return flagged;
}

export interface CoolingEntry {
  songKey: string;
  title: string;
  artist: string;
  flaggedAt: number;
  recentSkipRate: number;
  earlierSkipRate: number;
  /** "dismissed" entries are kept so a song isn't flagged again right away. */
  status: "cooling" | "dismissed";
  dismissedAt: number | null;
}

/**
 * Adds newly burnt-out songs to the cooling-off list. Never removes anything:
 * only you can take a song off the list.
 *
 * A song you dismissed is only flagged again once it has 10 new plays since
 * the dismissal, so the decision is based on fresh listening, not the same
 * old skips that flagged it last time.
 */
export function updateCoolingList(
  list: readonly CoolingEntry[],
  plays: readonly PlayLike[],
  now: number,
): CoolingEntry[] {
  const byKey = new Map(list.map((entry) => [entry.songKey, entry]));
  const songs = groupBySong(plays);

  for (const result of detectBurnout(plays)) {
    const existing = byKey.get(result.songKey);
    if (existing?.status === "cooling") continue;

    if (existing?.status === "dismissed") {
      const dismissedAt = existing.dismissedAt ?? 0;
      const playsSince = (songs.get(result.songKey) ?? []).filter(
        (p) => isCounted(p) && p.startedAt > dismissedAt,
      ).length;
      if (playsSince < BURNOUT.RECENT_PLAYS) continue;
    }

    byKey.set(result.songKey, {
      songKey: result.songKey,
      title: result.title,
      artist: result.artist,
      flaggedAt: now,
      recentSkipRate: result.recentSkipRate,
      earlierSkipRate: result.earlierSkipRate,
      status: "cooling",
      dismissedAt: null,
    });
  }

  return [...byKey.values()];
}

/** Takes a song off the cooling-off list (you're giving it another try). */
export function dismissCooling(list: readonly CoolingEntry[], songKey: string, now: number): CoolingEntry[] {
  return list.map((entry) =>
    entry.songKey === songKey ? { ...entry, status: "dismissed", dismissedAt: now } : entry,
  );
}

/** True once a song has been cooling off for 3 weeks. */
export function isReminderDue(entry: CoolingEntry, now: number): boolean {
  return entry.status === "cooling" && now - entry.flaggedAt >= BURNOUT.COOL_OFF_MS;
}

export function daysUntilReminder(entry: CoolingEntry, now: number): number {
  return Math.max(0, Math.ceil((entry.flaggedAt + BURNOUT.COOL_OFF_MS - now) / DAY_MS));
}

/**
 * Skip rate over time for one song, for the popup chart: one point per
 * block of 5 counted plays (oldest first). A last partial block is included
 * if it has at least 2 plays.
 */
export function skipRateSeries(songPlays: readonly PlayLike[], blockSize: number = BURNOUT.CHART_WINDOW): number[] {
  const counted = countedInOrder(songPlays);
  const series: number[] = [];
  for (let i = 0; i < counted.length; i += blockSize) {
    const block = counted.slice(i, i + blockSize);
    if (block.length >= Math.min(2, blockSize)) series.push(skipRate(block));
  }
  return series;
}
