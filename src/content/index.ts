// Content script: runs inside open.spotify.com. Once a second it reads the
// player, feeds the snapshot to the pure play tracker, and saves any play
// that finished. There's no background service worker: Manifest V3 shuts
// those down when idle, so the content script does the work itself.

import { initialState, resumeOrInterrupt, step, type TrackerState } from "../core/playTracker";
import { getItem, setItem } from "../storage";
import { checkSelectors, readSnapshot } from "./reader";
import { recordPlay } from "./recorder";

const TICK_MS = 1000;
const SAVE_PENDING_EVERY_TICKS = 5;
const LOCK_NAME = "song-burnout-tracker";

const log = (...args: unknown[]) => console.info("%c[Burnout]", "color:#e8833a;font-weight:bold", ...args);

async function runTracker(): Promise<void> {
  log("Tracking in this tab. Selector check:", checkSelectors());

  let state: TrackerState = initialState();
  const pending = await getItem("pending");
  let pendingHandled = false;
  let ticks = 0;
  let busy = false;
  let lastShown = "";
  let missingSince: number | null = null;

  const tick = async () => {
    if (busy) return; // A slow storage write must not overlap the next tick.
    busy = true;
    try {
      const now = Date.now();
      const snapshot = readSnapshot();

      if (!snapshot) {
        missingSince ??= now;
        if (now - missingSince > 10_000 && ticks % 30 === 0) {
          log("Can't read the player. Selector check:", checkSelectors(), "(see src/content/selectors.ts)");
        }
      } else {
        missingSince = null;
      }

      // First reading after a page load: resume the play from before the reload, if any.
      if (snapshot && !pendingHandled) {
        pendingHandled = true;
        if (pending) {
          const result = resumeOrInterrupt(pending, snapshot, now);
          state = { current: result.current, candidate: null };
          if (result.current) log("Resumed after reload:", result.current.title);
          if (result.interrupted) {
            await recordPlay(result.interrupted);
            log("Saved interrupted play from before the reload:", result.interrupted.title);
          }
        }
      }

      const result = step(state, snapshot, now);
      state = result.state;

      if (result.finished) {
        const record = await recordPlay(result.finished);
        log(
          `Saved: "${record.title}" by ${record.artist}:`,
          `${record.endReason.toUpperCase()},`,
          `${record.listenedSec}s of ${record.durationSec}s (${Math.round(record.fractionListened * 100)}%)`,
        );
      }

      const showing = state.current ? `${state.current.title} | ${state.current.artist}` : snapshot?.kind ?? "";
      if (showing !== lastShown) {
        lastShown = showing;
        if (state.current) log("Now tracking:", state.current.title, "by", state.current.artist, snapshot);
        else if (snapshot && snapshot.kind !== "track") log(`Not tracked (${snapshot.kind}).`);
      }

      ticks += 1;
      if (ticks % SAVE_PENDING_EVERY_TICKS === 0 || result.finished) {
        await setItem("pending", state.current);
      }
    } catch (error) {
      // Happens when the extension is reloaded or updated while Spotify is open.
      if (String(error).includes("Extension context invalidated")) {
        clearInterval(timer);
        log("Extension was reloaded. Refresh this Spotify tab to keep tracking.");
        return;
      }
      console.error("[Burnout]", error);
    } finally {
      busy = false;
    }
  };

  const timer = setInterval(tick, TICK_MS);
}

// With two Spotify tabs open, both would see the same song and count it
// twice. A Web Lock is shared by all tabs of the site, so only one tab
// tracks at a time. If that tab closes, the next one takes over.
if ("locks" in navigator) {
  void navigator.locks.request(LOCK_NAME, async () => {
    await runTracker();
    await new Promise<never>(() => {}); // Hold the lock while this tab is open.
  });
} else {
  void runTracker();
}
