// Shared data shapes. Everything in src/core is pure: no DOM, no chrome.* APIs,
// so it can be unit tested with plain inputs.

export type RepeatMode = "off" | "context" | "track";

/** What the player is showing right now. */
export type ContentKind = "track" | "episode" | "ad";

/** One reading of the Spotify player, taken once per second. */
export interface PlayerSnapshot {
  kind: ContentKind;
  title: string;
  artist: string;
  /** Spotify track ID if the page links to it, otherwise null. */
  trackId: string | null;
  positionSec: number;
  durationSec: number;
  /** null when the play/pause button label couldn't be read. */
  isPlaying: boolean | null;
  shuffle: boolean | null;
  repeat: RepeatMode | null;
}

/**
 * How a play ended.
 * - completed: at least half of the song was listened to
 * - skipped: less than half was listened to
 * - interrupted: the tab was closed or reloaded mid-song, so we don't know.
 *   Left out of skip statistics.
 */
export type EndReason = "completed" | "skipped" | "interrupted";

/** One saved play. This is also one row of the exported training data. */
export interface PlayRecord {
  id: string;
  /** Normalized "artist::title", used to group plays of the same song. */
  songKey: string;
  title: string;
  artist: string;
  trackId: string | null;
  durationSec: number;
  /** Seconds actually heard (pauses and seeks don't count). */
  listenedSec: number;
  /** Position where tracking of this play began (0 unless joined mid-song). */
  startPositionSec: number;
  /** listenedSec / (durationSec - startPositionSec), capped at 1. */
  fractionListened: number;
  /** null when endReason is "interrupted". */
  skipped: boolean | null;
  endReason: EndReason;
  seekCount: number;
  /** Epoch milliseconds. */
  startedAt: number;
  endedAt: number;
  /** Local time, for modeling. 0 = Sunday. */
  hourOfDay: number;
  dayOfWeek: number;
  sessionId: string;
  /** 1 for the first play in a listening session. */
  sessionPosition: number;
  /** Whether the previous play in this session was a skip (null if none or unknown). */
  previousSkipped: boolean | null;
  shuffle: boolean | null;
  repeat: RepeatMode | null;
}
