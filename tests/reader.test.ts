// @vitest-environment happy-dom
// Checks the reader against a small fake of the Spotify player markup.
// It can't prove Spotify's real page still matches (only a manual check
// can), but it does test the reading logic: clocks, remaining-time display,
// ads, podcasts and button states.
import { beforeEach, describe, expect, it } from "vitest";
import { readSnapshot } from "../src/content/reader";

function player({
  titleHref = "/album/abc?highlight=spotify:track:track123",
  position = "1:05",
  duration = "3:20",
  playLabel = "Pause",
  extraWidgetHtml = "",
} = {}) {
  document.body.innerHTML = `
    <div data-testid="now-playing-widget">
      <div data-testid="context-item-info-title"><a href="${titleHref}">Blinding  Lights</a></div>
      <div data-testid="context-item-info-subtitles"><a>The Weeknd</a>, <a>Someone</a></div>
      ${extraWidgetHtml}
    </div>
    <button data-testid="control-button-shuffle" aria-checked="true"></button>
    <button data-testid="control-button-playpause" aria-label="${playLabel}"></button>
    <button data-testid="control-button-repeat" aria-checked="mixed"></button>
    <div data-testid="playback-position">${position}</div>
    <div data-testid="playback-duration">${duration}</div>`;
}

describe("readSnapshot", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
  });

  it("reads a playing song", () => {
    player();
    expect(readSnapshot()).toEqual({
      kind: "track",
      title: "Blinding Lights",
      artist: "The Weeknd, Someone",
      trackId: "track123",
      positionSec: 65,
      durationSec: 200,
      isPlaying: true,
      shuffle: true,
      repeat: "track",
    });
  });

  it("works out the length when Spotify shows time remaining", () => {
    player({ position: "1:00", duration: "-2:20" });
    expect(readSnapshot()?.durationSec).toBe(200);
  });

  it("reads paused state", () => {
    player({ playLabel: "Play" });
    expect(readSnapshot()?.isPlaying).toBe(false);
  });

  it("reports unknown play state for other languages", () => {
    player({ playLabel: "Pausar" });
    expect(readSnapshot()?.isPlaying).toBeNull();
  });

  it("detects ads", () => {
    player({ titleHref: "https://example.com/promo" });
    expect(readSnapshot()?.kind).toBe("ad");
    player({ extraWidgetHtml: '<span data-testid="context-item-info-ad-subtitle">Advertisement</span>' });
    expect(readSnapshot()?.kind).toBe("ad");
  });

  it("detects podcasts", () => {
    player({ titleHref: "/episode/xyz" });
    expect(readSnapshot()?.kind).toBe("episode");
  });

  it("returns null when there's no player on the page", () => {
    expect(readSnapshot()).toBeNull();
  });
});
