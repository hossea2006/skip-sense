// Pure helpers for turning page text into data.

import type { ContentKind } from "./types";

/**
 * Parses a player clock like "3:07" or "1:02:45" into seconds.
 * A leading "-" (Spotify's "time remaining" display) gives a negative number.
 * Returns null for anything that isn't a clock.
 */
export function parseClock(text: string | null | undefined): number | null {
  if (!text) return null;
  const match = text.trim().match(/^(-)?(\d+(?::\d{1,2}){1,2})$/);
  if (!match) return null;

  const parts = match[2]!.split(":").map(Number);
  const seconds = parts.reduce((total, part) => total * 60 + part, 0);
  return match[1] ? -seconds : seconds;
}

/**
 * Works out what the now-playing title links to.
 * Songs link to an album or track page, podcasts to an episode or show,
 * and ads to an outside site (or nothing).
 */
export function parseTitleLink(href: string | null | undefined): {
  kind: ContentKind;
  trackId: string | null;
} {
  if (!href) return { kind: "ad", trackId: null };

  let decoded = href;
  try {
    decoded = decodeURIComponent(href);
  } catch {
    // Keep the raw href if it isn't valid URI encoding.
  }

  if (/\/(episode|show)\/|spotify:(episode|show):/.test(decoded)) {
    return { kind: "episode", trackId: null };
  }

  const id = decoded.match(/spotify:track:([A-Za-z0-9]+)|\/track\/([A-Za-z0-9]+)/);
  const trackId = id ? (id[1] ?? id[2] ?? null) : null;

  if (trackId || /\/album\//.test(decoded)) {
    return { kind: "track", trackId };
  }
  return { kind: "ad", trackId: null };
}

/** Collapses whitespace so text read from the page compares reliably. */
export function cleanText(text: string | null | undefined): string {
  return (text ?? "").replace(/\s+/g, " ").trim();
}

/**
 * The key that groups plays of the same song. Title + artist rather than
 * track ID, so the single and the album version count as one song.
 */
export function songKey(title: string, artist: string): string {
  return `${cleanText(artist).toLowerCase()}::${cleanText(title).toLowerCase()}`;
}
