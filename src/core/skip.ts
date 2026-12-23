// Skip classification and skip statistics. Pure functions.

import type { EndReason, PlayRecord } from "./types";

/** A play is a skip if less than this fraction of the song was heard. */
export const SKIP_THRESHOLD = 0.5;

export interface Classification {
  fractionListened: number;
  skipped: boolean | null;
  endReason: EndReason;
}

/**
 * Decides whether a finished play was a skip.
 *
 * The fraction is measured against the part of the song that was available
 * to hear: if tracking started at 2:00 of a 3:20 song (e.g. the page was just
 * opened), listening to the end is 80/80 seconds, not 80/200.
 */
export function classifyPlay(
  listenedSec: number,
  durationSec: number,
  startPositionSec = 0,
): Classification {
  if (durationSec <= 0) {
    // Never got a duration from the page: can't judge.
    return { fractionListened: 0, skipped: null, endReason: "interrupted" };
  }
  const available = Math.max(1, durationSec - startPositionSec);
  const fractionListened = Math.min(1, Math.max(0, listenedSec / available));
  const skipped = fractionListened < SKIP_THRESHOLD;
  return { fractionListened, skipped, endReason: skipped ? "skipped" : "completed" };
}

/** The fields the statistics need, so tests can pass small objects. */
export type PlayLike = Pick<
  PlayRecord,
  "songKey" | "title" | "artist" | "startedAt" | "endReason" | "skipped"
>;

/** Interrupted plays have no known outcome, so stats ignore them. */
export function isCounted(play: PlayLike): boolean {
  return play.endReason !== "interrupted" && play.skipped !== null;
}

export interface SongSkipStats {
  songKey: string;
  title: string;
  artist: string;
  plays: number;
  skips: number;
  skipRate: number;
  lastPlayedAt: number;
}

/** Skip counts and rates per song (counted plays only). */
export function songStats(plays: readonly PlayLike[]): SongSkipStats[] {
  const bySong = new Map<string, SongSkipStats>();

  for (const play of plays) {
    if (!isCounted(play)) continue;
    let stats = bySong.get(play.songKey);
    if (!stats) {
      stats = { songKey: play.songKey, title: play.title, artist: play.artist, plays: 0, skips: 0, skipRate: 0, lastPlayedAt: 0 };
      bySong.set(play.songKey, stats);
    }
    stats.plays += 1;
    if (play.skipped) stats.skips += 1;
    if (play.startedAt >= stats.lastPlayedAt) {
      // Show the most recent spelling of the title and artist.
      stats.lastPlayedAt = play.startedAt;
      stats.title = play.title;
      stats.artist = play.artist;
    }
  }

  for (const stats of bySong.values()) stats.skipRate = stats.skips / stats.plays;
  return [...bySong.values()];
}

/** Songs with at least one skip, most skips first, then highest rate. */
export function mostSkipped(plays: readonly PlayLike[], limit = 10): SongSkipStats[] {
  return songStats(plays)
    .filter((s) => s.skips > 0)
    .sort((a, b) => b.skips - a.skips || b.skipRate - a.skipRate || b.lastPlayedAt - a.lastPlayedAt)
    .slice(0, limit);
}

export interface OverallStats {
  counted: number;
  skips: number;
  skipRate: number;
  interrupted: number;
}

export function overallStats(plays: readonly PlayLike[]): OverallStats {
  let counted = 0;
  let skips = 0;
  let interrupted = 0;
  for (const play of plays) {
    if (!isCounted(play)) {
      interrupted += 1;
      continue;
    }
    counted += 1;
    if (play.skipped) skips += 1;
  }
  return { counted, skips, skipRate: counted ? skips / counted : 0, interrupted };
}
