# Song Burnout Tracker

A Chrome extension (Manifest V3, TypeScript) that tracks which songs you skip on the [Spotify web player](https://open.spotify.com) and notices when you're burning out on a song: when you've started skipping it far more than you used to.

It reads the player from the page, with no Spotify API and no account access. All data stays in your browser.

- **Skip tracking:** saves every play with how long you actually listened. A play under 50% counts as a skip.
- **Burnout detection:** compares each song's last 10 plays with all the earlier ones. If the skip rate jumped by 30 percentage points or more, the song goes on a **cooling-off list**.
- **Reminders:** after 3 weeks of cooling off, the popup suggests trying the song again. Nothing is ever skipped or removed automatically.
- **Export:** one click saves all plays as JSON, ready for pandas, to train a skip prediction model.

## Setup

You need [Node.js](https://nodejs.org) 20+ and Chrome.

```bash
git clone https://github.com/hossea2006/spotify-burnout.git
cd spotify-burnout
npm install
npm run build
```

Then load it into Chrome:

1. Open `chrome://extensions`.
2. Turn on **Developer mode** (top right).
3. Click **Load unpacked** and choose the `dist` folder.
4. Pin the extension from the puzzle-piece menu so the popup is one click away.
5. Open (or reload) https://open.spotify.com and play music.

After changing code: run `npm run build`, click the reload icon on the extension in `chrome://extensions`, then reload the Spotify tab. `npm run watch` rebuilds on every save.

## Testing it

```bash
npm test            # 74 unit tests
npm run typecheck
```

Then by hand, in Chrome:

| What to check | How |
|---|---|
| **It can read the player** | On open.spotify.com, open DevTools (`Cmd+Option+J`). You should see `[Burnout] Tracking in this tab. Selector check: {...}` with `true` for `title`, `position` and `duration`, then `[Burnout] Now tracking: <song>` when music plays. |
| **Skips** | Let a song play past halfway, then press Next: `Saved: ... COMPLETED`. Press Next within a few seconds on the following song: `Saved: ... SKIPPED`. |
| **Pause and seek** | Pause for a minute, or drag the progress bar to the end, then press Next. The `Xs of Ys` in the log only counts time actually heard. |
| **Reload** | Reload the tab mid-song: `Resumed after reload`. Play a different song after reloading instead: the old play is saved as `INTERRUPTED`. |
| **Storage** | In DevTools, go to Application → Extension storage (or run `chrome.storage.local.get(console.log)` in the popup's DevTools). |
| **Popup** | Click the extension icon to see your most-skipped songs. Export JSON downloads a file. Clear data asks first. |
| **Burnout** | Needs 15+ plays of one song, so it's easiest to check with the unit tests (`tests/burnout.test.ts`). |

## How it works

```
open.spotify.com
 └─ content script (src/content)
     ├─ reader.ts       reads the page once a second into a snapshot
     │                  {title, artist, position, duration, isPlaying, isAd}
     ├─ playTracker.ts  PURE: (state, snapshot, time) → new state + finished play?
     └─ recorder.ts     adds session info, saves to chrome.storage.local,
                        updates the cooling-off list
popup (src/popup)
 └─ reads storage, computes stats with the pure functions, draws the lists and charts
```

### Key decisions

**Read the page, not the API.** The content script reads `data-testid` attributes, which Spotify keeps stable for its own tests. Its CSS class names change with every release. All selectors are in [`src/content/selectors.ts`](src/content/selectors.ts), so if Spotify changes its site, that's the only file to fix.

**Keep the logic pure.** The tracker is a function: `step(state, snapshot, now) → { state, finishedPlay }`. It touches no DOM, timers or storage. That makes every hard case unit-testable: the tests feed it fake snapshots like "playing at 0:20, then suddenly at 3:10" and check the result, with no browser or Spotify involved.

**Count real listening time, not the progress bar.** Each second, listening time only grows by how far the position actually moved, and only if that's about the real time that passed:
- **Paused:** the position doesn't move, so nothing is added.
- **Seeking:** the position jumps further than time allows, so it counts as a seek, not listening.
- **Buffering:** only the progress that actually happened counts.

**Where a play starts and ends:**
- **A new play** begins when the title and artist change, or when the position wraps from the last few seconds back to the start (repeat).
- **Restarting mid-song** (the Previous button) is a backward seek, not a new play.
- **When the queue ends,** Spotify resets the song to 0:00, paused. That ends the play without starting a phantom one.

**Debounce what's on screen.** Spotify updates the title and the artist separately, so one reading can mix two songs. A new song or ad must appear on two readings in a row before the tracker switches to it.

**Ads and podcasts are never recorded.** An ad starting ends the previous song normally.

**Reloads aren't skips.** The in-progress play is saved every 5 seconds.
- **Same song, same spot after a reload:** Spotify reopens where it was, so tracking just continues.
- **Anything else:** the play is saved as `interrupted` and left out of skip stats, because closing a tab tells you nothing about whether you liked the song.

**Measure against what was left.** If you open Spotify at 2:00 into a 3:20 song and listen to the end, that's 80 of 80 seconds, not 80 of 200. Otherwise it would be a false skip.

**One tracking tab at a time.** With two Spotify tabs open, both would see the same song and count it twice. A [Web Lock](https://developer.mozilla.org/docs/Web/API/Web_Locks_API) is shared by all tabs of a site, so only one tab tracks at a time. If it closes, another takes over.

**No background service worker.** Manifest V3 shuts service workers down after about 30 seconds idle, which makes them unreliable for tracking every second. The content script saves plays itself, and the popup computes stats when it opens.

**Burnout uses fresh evidence.**
- **Interrupted plays don't count,** and a song needs 10 recent and 5 earlier plays before it's judged at all.
- **Floating point:** the 30-point comparison allows a tiny margin, because `0.7 - 0.4` is `0.2999…` in JavaScript.
- **Dismissed songs:** a song you take off the list is only flagged again after 10 new plays, so it isn't immediately re-flagged on the same old skips.

**No chart library.** The skip rate charts are about 40 lines of SVG. Manifest V3 also forbids loading code from a CDN, and the whole extension stays a few KB.

**Page text is never HTML.** Song titles come from the page, so the popup inserts them with `textContent`, never `innerHTML`.

## Data and export

Everything lives in `chrome.storage.local` (the `unlimitedStorage` permission lifts the 10 MB cap). **Export JSON** in the popup downloads:

```json
{
  "format": "song-burnout-tracker",
  "schemaVersion": 1,
  "exportedAt": "2026-12-22T21:00:00.000Z",
  "settings": { "skipThreshold": 0.5, "burnoutRecentPlays": 10, "burnoutMinEarlierPlays": 5, "burnoutMinRateIncrease": 0.3 },
  "plays": [
    {
      "id": "…", "songKey": "the weeknd::blinding lights", "title": "Blinding Lights", "artist": "The Weeknd",
      "trackId": "0VjIjW4GlUZAMYd2vXMi3b", "durationSec": 200, "listenedSec": 41.0, "startPositionSec": 0,
      "fractionListened": 0.205, "skipped": true, "endReason": "skipped", "seekCount": 0,
      "startedAt": 1766436000000, "endedAt": 1766436041000, "hourOfDay": 21, "dayOfWeek": 1,
      "sessionId": "…", "sessionPosition": 4, "previousSkipped": false, "shuffle": true, "repeat": "off"
    }
  ],
  "coolingOff": []
}
```

Each play is one flat row: the label (`skipped`) next to features a model can learn from (time of day, weekday, position in the listening session, whether the previous song was skipped, shuffle). A session ends after 30 minutes without music.

Loading it in Python:

```python
import json
import pandas as pd

with open("spotify-burnout-export-2026-12-22.json") as f:
    data = json.load(f)

df = pd.DataFrame(data["plays"])
df = df[df["endReason"] != "interrupted"]          # unknown outcome: drop
df["startedAt"] = pd.to_datetime(df["startedAt"], unit="ms")

# Leakage warning: listenedSec, fractionListened, seekCount and endedAt are only
# known after the play ends. Leave them out of the features when predicting skips.
features = ["hourOfDay", "dayOfWeek", "sessionPosition", "previousSkipped", "shuffle", "durationSec"]
X, y = df[features], df["skipped"].astype(int)
```

## When Spotify changes its site

If the log says `Can't read the player` or a selector shows `false`:

1. On open.spotify.com, right-click the broken part (e.g. the song title in the bottom-left player) → **Inspect**.
2. Find its `data-testid` in DevTools.
3. Update the selector in [`src/content/selectors.ts`](src/content/selectors.ts), then `npm run build` and reload the extension and the tab.

## Project structure

```
src/
  core/               pure logic, fully unit tested
    playTracker.ts    snapshots → plays (pause, seek, repeat, ads, reloads)
    skip.ts           skip rule and skip stats
    burnout.ts        burnout detection, cooling-off list, reminders, chart data
    record.ts         listening sessions and saved play records
    exportFormat.ts   the JSON export
    parse.ts          clock and link parsing
    types.ts
  content/            runs on open.spotify.com
    selectors.ts      ← every Spotify selector
    reader.ts         page → snapshot
    recorder.ts       saves plays
    index.ts          the once-a-second loop
  popup/              popup.html, popup.ts, chart.ts, popup.css
  storage.ts          chrome.storage.local wrapper
tests/                vitest unit tests
manifest.json
build.mjs             esbuild bundling into dist/
```

## Limitations

- **Web player only.** The Spotify desktop and mobile apps aren't tracked. If the web player shows music playing on another device (Spotify Connect), it's tracked as long as the tab is open.
- **English labels.** The paused/playing label is read in English. Other languages still work, because tracking relies on the position moving.
- **Local files** have no Spotify link and are treated like ads (not tracked).
- **Selectors aren't guaranteed.** They come from Spotify's markup and may need updating when Spotify ships a redesign.

## License

MIT
