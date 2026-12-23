// Turns a finished play into a saved record with listening-session context.
// Pure functions.

import type { FinishedPlay } from "./playTracker";
import type { PlayRecord } from "./types";

/** A gap longer than this between plays starts a new listening session. */
export const SESSION_GAP_MS = 30 * 60 * 1000;

/** What we remember about the current session between plays. */
export interface SessionInfo {
  sessionId: string;
  lastEndedAt: number;
  count: number;
  lastSkipped: boolean | null;
}

export interface SessionPlacement {
  sessionId: string;
  sessionPosition: number;
  previousSkipped: boolean | null;
  /** The session info to save for the next play. */
  next: SessionInfo;
}

export function placeInSession(
  previous: SessionInfo | null,
  play: Pick<FinishedPlay, "startedAt" | "endedAt" | "skipped">,
  newId: () => string,
): SessionPlacement {
  const continues = previous !== null && play.startedAt - previous.lastEndedAt <= SESSION_GAP_MS;

  const sessionId = continues ? previous.sessionId : newId();
  const sessionPosition = continues ? previous.count + 1 : 1;
  const previousSkipped = continues ? previous.lastSkipped : null;

  return {
    sessionId,
    sessionPosition,
    previousSkipped,
    next: { sessionId, lastEndedAt: play.endedAt, count: sessionPosition, lastSkipped: play.skipped },
  };
}

export function toPlayRecord(play: FinishedPlay, placement: SessionPlacement, id: string): PlayRecord {
  const started = new Date(play.startedAt);
  return {
    id,
    songKey: play.songKey,
    title: play.title,
    artist: play.artist,
    trackId: play.trackId,
    durationSec: play.durationSec,
    listenedSec: play.listenedSec,
    startPositionSec: play.startPositionSec,
    fractionListened: play.fractionListened,
    skipped: play.skipped,
    endReason: play.endReason,
    seekCount: play.seekCount,
    startedAt: play.startedAt,
    endedAt: play.endedAt,
    hourOfDay: started.getHours(),
    dayOfWeek: started.getDay(),
    sessionId: placement.sessionId,
    sessionPosition: placement.sessionPosition,
    previousSkipped: placement.previousSkipped,
    shuffle: play.shuffle,
    repeat: play.repeat,
  };
}
