// The play tracker: turns a stream of once-per-second player snapshots into
// finished plays. It is a pure function, step(state, snapshot, now), so every
// tricky case (pause, seek, repeat, ads, reloads) can be unit tested by
// feeding it fake snapshots, without a browser or Spotify.

import { classifyPlay } from "./skip";
import { songKey } from "./parse";
import type { EndReason, PlayerSnapshot, RepeatMode } from "./types";

export const TRACKER = {
  /** Extra forward movement (beyond real time passed) still treated as normal playback. */
  SEEK_TOLERANCE_SEC: 1.5,
  /** A jump back to the start counts as a repeat only from this close to the end... */
  REPEAT_END_WINDOW_SEC: 5,
  /** ...and only if it lands this close to the start. */
  REPEAT_START_WINDOW_SEC: 5,
  /** A play created by a repeat that gets less than this is dropped (it never really started). */
  MIN_REPEAT_PLAY_SEC: 3,
  /** After a reload, resume if the song is within this many seconds of where we left off. */
  RESUME_POSITION_TOLERANCE_SEC: 15,
  /** ...and the reload happened within this long. */
  RESUME_MAX_GAP_MS: 30 * 60 * 1000,
} as const;

/** The play in progress. Saved to storage so it survives a page reload. */
export interface CurrentPlay {
  songKey: string;
  title: string;
  artist: string;
  trackId: string | null;
  durationSec: number;
  startPositionSec: number;
  listenedSec: number;
  seekCount: number;
  startedAt: number;
  lastTickAt: number;
  lastPositionSec: number;
  shuffle: boolean | null;
  repeat: RepeatMode | null;
  /** True if this play began because the song repeated. */
  fromRepeat: boolean;
}

/** A play that has ended. Session fields are added later (see record.ts). */
export interface FinishedPlay {
  songKey: string;
  title: string;
  artist: string;
  trackId: string | null;
  durationSec: number;
  startPositionSec: number;
  listenedSec: number;
  fractionListened: number;
  skipped: boolean | null;
  endReason: EndReason;
  seekCount: number;
  startedAt: number;
  endedAt: number;
  shuffle: boolean | null;
  repeat: RepeatMode | null;
}

/** Something new on screen that must show up twice in a row before we switch to it. */
interface Candidate {
  identity: string;
  snapshot: PlayerSnapshot;
  seenAt: number;
}

export interface TrackerState {
  current: CurrentPlay | null;
  candidate: Candidate | null;
}

export interface StepResult {
  state: TrackerState;
  finished: FinishedPlay | null;
}

export function initialState(): TrackerState {
  return { current: null, candidate: null };
}

/** Songs are identified by title + artist; ads and podcasts by their kind. */
export function identityOf(snapshot: PlayerSnapshot): string {
  return snapshot.kind === "track" ? songKey(snapshot.title, snapshot.artist) : snapshot.kind;
}

/**
 * Advances the tracker by one snapshot.
 * Returns the new state and, if a play just ended, the finished play.
 */
export function step(state: TrackerState, snapshot: PlayerSnapshot | null, now: number): StepResult {
  // Player not on the page (still loading, or a layout we can't read): wait.
  if (!snapshot) return { state, finished: null };

  const identity = identityOf(snapshot);
  const { current } = state;

  // Same song as before: keep counting.
  if (current && identity === current.songKey) {
    const { play, finished } = advance(current, snapshot, now);
    return { state: { current: play, candidate: null }, finished };
  }

  // Nothing playing and an ad or podcast on screen: nothing to track.
  if (!current && snapshot.kind !== "track") {
    return { state: { current: null, candidate: null }, finished: null };
  }

  // Something new on screen. Spotify updates the title and artist separately,
  // so a single reading can mix two songs. Only switch once the new thing
  // has been seen on two ticks in a row.
  if (!state.candidate || state.candidate.identity !== identity) {
    return { state: { current, candidate: { identity, snapshot, seenAt: now } }, finished: null };
  }

  const finished = current ? finish(current, current.lastTickAt) : null;
  let play: CurrentPlay | null = null;
  if (snapshot.kind === "track") {
    // Start from the first sighting so that second isn't lost, then count this tick.
    play = advance(startPlay(state.candidate.snapshot, state.candidate.seenAt), snapshot, now).play;
  }
  return { state: { current: play, candidate: null }, finished };
}

function startPlay(snapshot: PlayerSnapshot, now: number, fromRepeat = false): CurrentPlay {
  return {
    songKey: songKey(snapshot.title, snapshot.artist),
    title: snapshot.title,
    artist: snapshot.artist,
    trackId: snapshot.trackId,
    durationSec: snapshot.durationSec,
    startPositionSec: fromRepeat ? 0 : snapshot.positionSec,
    listenedSec: 0,
    seekCount: 0,
    startedAt: now,
    lastTickAt: now,
    lastPositionSec: snapshot.positionSec,
    shuffle: snapshot.shuffle,
    repeat: snapshot.repeat,
    fromRepeat,
  };
}

/** One tick of the same song. Handles pause, seek and repeat. */
function advance(
  play: CurrentPlay,
  snapshot: PlayerSnapshot,
  now: number,
): { play: CurrentPlay | null; finished: FinishedPlay | null } {
  const wallSec = Math.max(0, (now - play.lastTickAt) / 1000);
  const movedSec = snapshot.positionSec - play.lastPositionSec;
  const durationSec = snapshot.durationSec > 0 ? snapshot.durationSec : play.durationSec;

  // Repeat (or end of queue): the position wrapped from the end back to the start.
  const wrapped =
    movedSec < 0 &&
    durationSec > 0 &&
    play.lastPositionSec >= durationSec - TRACKER.REPEAT_END_WINDOW_SEC &&
    snapshot.positionSec <= TRACKER.REPEAT_START_WINDOW_SEC;

  if (wrapped) {
    // Credit the last bit of the song played since the previous tick.
    const tail = Math.min(Math.max(0, durationSec - play.lastPositionSec), wallSec);
    const finished = finish({ ...play, durationSec, listenedSec: play.listenedSec + tail }, now);

    // Paused at the start = the queue ended and Spotify reset the song. Not a new play.
    if (snapshot.isPlaying === false) return { play: null, finished };

    const next = startPlay(snapshot, now, true);
    next.listenedSec = Math.min(snapshot.positionSec, wallSec);
    return { play: next, finished };
  }

  // Normal playback moves the position forward by about the real time that
  // passed. Paused: it doesn't move, so nothing is added. A bigger jump, or
  // any backward move, is a seek: counted as a seek, not as listening.
  let { listenedSec, seekCount } = play;
  if (movedSec >= 0 && movedSec <= wallSec + TRACKER.SEEK_TOLERANCE_SEC) {
    listenedSec += movedSec;
  } else {
    seekCount += 1;
  }

  return {
    play: {
      ...play,
      durationSec,
      listenedSec,
      seekCount,
      lastPositionSec: snapshot.positionSec,
      lastTickAt: now,
      shuffle: snapshot.shuffle ?? play.shuffle,
      repeat: snapshot.repeat ?? play.repeat,
    },
    finished: null,
  };
}

/** Ends a play and classifies it. Returns null for plays not worth saving. */
export function finish(play: CurrentPlay, endedAt: number, reason?: "interrupted"): FinishedPlay | null {
  // A repeat that was immediately skipped or never got going is noise.
  if (play.fromRepeat && play.listenedSec < TRACKER.MIN_REPEAT_PLAY_SEC) return null;

  const classification = classifyPlay(play.listenedSec, play.durationSec, play.startPositionSec);
  const endReason = reason ?? classification.endReason;

  return {
    songKey: play.songKey,
    title: play.title,
    artist: play.artist,
    trackId: play.trackId,
    durationSec: play.durationSec,
    startPositionSec: play.startPositionSec,
    listenedSec: Math.round(play.listenedSec * 10) / 10,
    fractionListened: Math.round(classification.fractionListened * 1000) / 1000,
    skipped: endReason === "interrupted" ? null : classification.skipped,
    endReason,
    seekCount: play.seekCount,
    startedAt: play.startedAt,
    endedAt,
    shuffle: play.shuffle,
    repeat: play.repeat,
  };
}

/**
 * Called once after the page loads, with the play that was in progress
 * before the reload (from storage) and the first snapshot.
 *
 * Spotify reopens on the same song, paused where it was. If that's what we
 * see, keep counting the same play. Otherwise the old play is saved as
 * "interrupted": closing a tab isn't a skip.
 */
export function resumeOrInterrupt(
  pending: CurrentPlay,
  snapshot: PlayerSnapshot,
  now: number,
): { current: CurrentPlay | null; interrupted: FinishedPlay | null } {
  const sameSong = snapshot.kind === "track" && identityOf(snapshot) === pending.songKey;
  const recent = now - pending.lastTickAt <= TRACKER.RESUME_MAX_GAP_MS;
  const samePlace =
    Math.abs(snapshot.positionSec - pending.lastPositionSec) <= TRACKER.RESUME_POSITION_TOLERANCE_SEC;

  if (sameSong && recent && samePlace) {
    // Don't count the time the page was gone.
    return {
      current: { ...pending, lastTickAt: now, lastPositionSec: snapshot.positionSec },
      interrupted: null,
    };
  }

  // Under a second of listening isn't worth keeping even as an interrupted play.
  const interrupted = pending.listenedSec >= 1 ? finish(pending, pending.lastTickAt, "interrupted") : null;
  return { current: null, interrupted };
}
