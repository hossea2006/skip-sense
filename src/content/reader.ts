// Reads the Spotify player from the page into a PlayerSnapshot.
// This is the only code that touches Spotify's DOM, and it gets every
// selector from selectors.ts.

import { cleanText, parseClock, parseTitleLink } from "../core/parse";
import type { PlayerSnapshot, RepeatMode } from "../core/types";
import { PLAY_PAUSE_LABELS, SELECTORS } from "./selectors";

/** Returns the current player state, or null if the player can't be read. */
export function readSnapshot(doc: Document = document): PlayerSnapshot | null {
  const widget: ParentNode = doc.querySelector(SELECTORS.nowPlayingWidget) ?? doc;

  const title = cleanText(widget.querySelector(SELECTORS.title)?.textContent);
  const position = parseClock(doc.querySelector(SELECTORS.position)?.textContent);
  const durationRaw = parseClock(doc.querySelector(SELECTORS.duration)?.textContent);
  if (!title || position === null || durationRaw === null) return null;

  // "-2:22" means time remaining, so the length is elapsed + remaining.
  const durationSec = durationRaw < 0 ? position - durationRaw : durationRaw;

  const href = widget.querySelector<HTMLAnchorElement>(SELECTORS.titleLink)?.getAttribute("href");
  const link = parseTitleLink(href);
  const hasAdIndicator = SELECTORS.adIndicators.some((s) => widget.querySelector(s) !== null);

  return {
    kind: hasAdIndicator ? "ad" : link.kind,
    title,
    artist: cleanText(widget.querySelector(SELECTORS.artist)?.textContent),
    trackId: link.trackId,
    positionSec: position,
    durationSec,
    isPlaying: readIsPlaying(doc),
    shuffle: readToggle(doc.querySelector(SELECTORS.shuffleButton)),
    repeat: readRepeat(doc.querySelector(SELECTORS.repeatButton)),
  };
}

function readIsPlaying(doc: Document): boolean | null {
  const label = doc.querySelector(SELECTORS.playPauseButton)?.getAttribute("aria-label")?.trim();
  if (!label) return null;
  if (PLAY_PAUSE_LABELS.playing.test(label)) return true;
  if (PLAY_PAUSE_LABELS.paused.test(label)) return false;
  return null;
}

function readToggle(button: Element | null): boolean | null {
  const checked = button?.getAttribute("aria-checked");
  if (checked === "true") return true;
  if (checked === "false") return false;
  return null;
}

function readRepeat(button: Element | null): RepeatMode | null {
  const checked = button?.getAttribute("aria-checked");
  if (checked === "false") return "off";
  if (checked === "true") return "context";
  if (checked === "mixed") return "track";
  return null;
}

/** Which selectors currently match. Logged at startup to diagnose broken selectors. */
export function checkSelectors(doc: Document = document): Record<string, boolean> {
  const result: Record<string, boolean> = {};
  for (const [name, selector] of Object.entries(SELECTORS)) {
    if (typeof selector === "string") result[name] = doc.querySelector(selector) !== null;
  }
  return result;
}
