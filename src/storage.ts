// Everything stored in chrome.storage.local, used by both the content script
// and the popup. chrome.storage.local survives browser restarts and, with the
// unlimitedStorage permission, has no 10 MB cap. A play is ~500 bytes, so
// even 20,000 plays is about 10 MB.

import type { CoolingEntry } from "./core/burnout";
import type { CurrentPlay } from "./core/playTracker";
import type { SessionInfo } from "./core/record";
import type { PlayRecord } from "./core/types";

export interface StoredData {
  plays: PlayRecord[];
  /** The play in progress, saved every few seconds so a reload can resume it. */
  pending: CurrentPlay | null;
  session: SessionInfo | null;
  cooling: CoolingEntry[];
}

const DEFAULTS: StoredData = { plays: [], pending: null, session: null, cooling: [] };

export async function getItem<K extends keyof StoredData>(key: K): Promise<StoredData[K]> {
  const result = await chrome.storage.local.get(key);
  return (result[key] as StoredData[K] | undefined) ?? DEFAULTS[key];
}

export async function setItem<K extends keyof StoredData>(key: K, value: StoredData[K]): Promise<void> {
  await chrome.storage.local.set({ [key]: value });
}

export async function getAll(): Promise<StoredData> {
  const result = await chrome.storage.local.get(Object.keys(DEFAULTS));
  return { ...DEFAULTS, ...(result as Partial<StoredData>) };
}

export async function appendPlay(play: PlayRecord): Promise<PlayRecord[]> {
  const plays = await getItem("plays");
  plays.push(play);
  await setItem("plays", plays);
  return plays;
}

export async function clearAll(): Promise<void> {
  await chrome.storage.local.clear();
}
