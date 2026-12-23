// EVERY Spotify page selector lives in this file.
//
// If Spotify changes its site and tracking stops working:
//   1. Open open.spotify.com, right-click the part that broke (e.g. the song
//      title in the bottom-left player) and choose Inspect.
//   2. Find its data-testid (or another stable attribute) in DevTools.
//   3. Update the matching selector below, run `npm run build`, and reload
//      the extension and the Spotify tab.
//
// data-testid attributes are used because Spotify's CSS class names are
// generated and change with every release, while test IDs rarely do.

export const SELECTORS = {
  /** The now-playing area in the bottom-left. Other selectors are searched inside it first. */
  nowPlayingWidget: '[data-testid="now-playing-widget"]',

  /** Song title. */
  title: '[data-testid="context-item-info-title"]',
  /** The link inside the title. Songs link to an album/track page, ads elsewhere. */
  titleLink: '[data-testid="context-item-info-title"] a, a[data-testid="context-item-link"]',
  /** Artist line (holds all artists, e.g. "Artist A, Artist B"). */
  artist: '[data-testid="context-item-info-subtitles"], [data-testid="context-item-info-artist"]',

  /** Elapsed time, e.g. "1:23". */
  position: '[data-testid="playback-position"]',
  /** Song length, e.g. "3:45" (or "-2:22" if "show remaining time" is on). */
  duration: '[data-testid="playback-duration"]',

  playPauseButton: '[data-testid="control-button-playpause"]',
  shuffleButton: '[data-testid="control-button-shuffle"]',
  repeatButton: '[data-testid="control-button-repeat"]',

  /** Any of these inside the now-playing widget means an ad is playing. */
  adIndicators: [
    '[data-testid="context-item-info-ad-subtitle"]',
    '[data-testid="ad-link"]',
    'a[href*="/ad/"]',
  ],
} as const;

/**
 * Play/pause button labels. The label says what clicking will do, so
 * "Pause" means music is playing. These are the English labels; in other
 * languages isPlaying is reported as unknown, and tracking still works
 * because it relies on the position moving, not on this label.
 */
export const PLAY_PAUSE_LABELS = {
  playing: /^pause$/i,
  paused: /^play$/i,
} as const;
