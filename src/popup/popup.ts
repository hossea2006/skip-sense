// The popup. Reads from storage and works out the stats each time it opens
// (and live while it's open). Page text is only ever inserted with
// textContent, never innerHTML, so a song title can't inject HTML.

import {
  daysUntilReminder,
  dismissCooling,
  groupBySong,
  isReminderDue,
  skipRateSeries,
  updateCoolingList,
  type CoolingEntry,
} from "../core/burnout";
import { buildExport, exportFileName } from "../core/exportFormat";
import { mostSkipped, overallStats } from "../core/skip";
import type { PlayRecord } from "../core/types";
import { clearAll, getAll, setItem } from "../storage";
import { skipRateChart } from "./chart";

const $ = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
const pct = (rate: number) => `${Math.round(rate * 100)}%`;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function songCell(title: string, artist: string): HTMLElement {
  const box = el("div", "song");
  box.append(el("div", "title", title), el("div", "artist", artist));
  box.title = `${title} by ${artist}`;
  return box;
}

async function render(): Promise<void> {
  const data = await getAll();

  // Catch anything flagged since the last play was saved (e.g. after an import).
  const cooling = updateCoolingList(data.cooling, data.plays, Date.now());
  if (JSON.stringify(cooling) !== JSON.stringify(data.cooling)) await setItem("cooling", cooling);

  renderSummary(data.plays);
  renderCooling(cooling, data.plays);
  renderMostSkipped(data.plays);
}

function renderSummary(plays: PlayRecord[]): void {
  const stats = overallStats(plays);
  $("#summary").textContent = stats.counted
    ? `${stats.counted} plays tracked · ${stats.skips} skips (${pct(stats.skipRate)})`
    : "No plays yet. Play something on open.spotify.com.";
}

function renderCooling(cooling: CoolingEntry[], plays: PlayRecord[]): void {
  const now = Date.now();
  const active = cooling.filter((c) => c.status === "cooling").sort((a, b) => a.flaggedAt - b.flaggedAt);
  const due = active.filter((c) => isReminderDue(c, now));
  const waiting = active.filter((c) => !isReminderDue(c, now));
  const songs = groupBySong(plays);

  const remindersList = $("#reminders");
  remindersList.replaceChildren(...due.map((entry) => coolingItem(entry, songs.get(entry.songKey) ?? [], true)));
  $("#reminders-section").hidden = due.length === 0;

  const coolingList = $("#cooling");
  coolingList.replaceChildren(...waiting.map((entry) => coolingItem(entry, songs.get(entry.songKey) ?? [], false)));
  if (waiting.length === 0) coolingList.append(el("li", "empty", "Nothing cooling off. No burnout detected."));
}

function coolingItem(entry: CoolingEntry, songPlays: PlayRecord[], due: boolean): HTMLLIElement {
  const item = el("li", "item");
  const chart = skipRateChart(skipRateSeries(songPlays), entry.earlierSkipRate);

  const meta = el("div", "meta");
  const detail = due
    ? `Cooled off for 3 weeks. Skip rate was ${pct(entry.recentSkipRate)}.`
    : `Skip rate ${pct(entry.earlierSkipRate)} → ${pct(entry.recentSkipRate)} · reminder in ${daysUntilReminder(entry, Date.now())}d`;
  meta.append(el("span", undefined, detail));

  const button = el("button", "small", due ? "I'll try it again" : "Remove");
  button.type = "button";
  button.title = due ? "Take it off the list and play it again" : "Take it off the cooling-off list";
  button.addEventListener("click", async () => {
    const data = await getAll();
    await setItem("cooling", dismissCooling(data.cooling, entry.songKey, Date.now()));
  });
  meta.append(button);

  item.append(songCell(entry.title, entry.artist), chart, meta);
  return item;
}

function renderMostSkipped(plays: PlayRecord[]): void {
  const body = $("#most-skipped").querySelector("tbody")!;
  const top = mostSkipped(plays, 10);

  if (top.length === 0) {
    const row = el("tr");
    const cell = el("td", "empty", "No skips yet.");
    cell.colSpan = 3;
    row.append(cell);
    body.replaceChildren(row);
    return;
  }

  body.replaceChildren(
    ...top.map((song) => {
      const row = el("tr");
      const name = el("td", "song");
      name.append(songCell(song.title, song.artist));
      row.append(
        name,
        el("td", "num", `${song.skips} / ${song.plays}`),
        el("td", `num${song.skipRate >= 0.5 ? " rate-high" : ""}`, pct(song.skipRate)),
      );
      return row;
    }),
  );
}

$("#export").addEventListener("click", async () => {
  const data = await getAll();
  const now = new Date();
  const file = buildExport(data.plays, data.cooling, now);
  const url = URL.createObjectURL(new Blob([JSON.stringify(file, null, 2)], { type: "application/json" }));
  const link = el("a");
  link.href = url;
  link.download = exportFileName(now);
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});

$("#clear").addEventListener("click", async () => {
  if (!confirm("Delete all tracked plays and the cooling-off list? Export first if you want to keep them.")) return;
  await clearAll();
});

// Re-render live when the content script saves a play or a button changes data.
// (The in-progress play is saved every 5 seconds; that alone doesn't need a redraw.)
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && ("plays" in changes || "cooling" in changes)) void render();
});

void render();
